// Écriture du Planificateur de tâches Windows (#75, ADR-0051) : le seul code qui crée, active, désactive ou supprime
// une tâche. Même principe que la lecture (ADR-0018, ADR-0015) : un script PowerShell CONSTANT passé par
// -EncodedCommand, les données validées en JSON sur l'entrée standard (ASCII, les accents en \uXXXX), jamais de
// donnée dans la ligne de commande ni dans le texte du script. Jamais `detached` (CLAUDE.md).
//
// La fonction d'écriture est injectable (`TaskWriter`) : les tests de la logique n'appellent jamais ce module.

import { execFile } from 'node:child_process';
import { assertSchedulerAllowed, powershellPath, sanitizeStderr } from '../server/schedule.ts';
import type { NativeTrigger } from './models.ts';

export type WriteRequest =
  | {
    op: 'create'; folder: string; name: string; execute: string; arguments: string; workingDirectory: string;
    trigger: NativeTrigger; /** Durée limite ISO 8601. */ timeLimit: string; enabled: boolean; description: string;
  }
  | { op: 'enable' | 'disable' | 'delete'; folder: string; name: string };

/** Écrit une demande ; rejette avec un message court quand le Planificateur refuse. */
export type TaskWriter = (request: WriteRequest) => Promise<void>;

export const WRITE_TIMEOUT_MS = 30_000;

/**
 * Script constant. `Register-ScheduledTask -Force` remplace la tâche existante (modification) ; les réglages sont ceux
 * des tâches du poste : session interactive de l'utilisateur courant, privilèges limités, rattrapage d'un passage
 * manqué, départ permis sur batterie, une seule instance.
 */
export const WRITE_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  "$ProgressPreference = 'SilentlyContinue'",
  '$in = ConvertFrom-Json ([Console]::In.ReadToEnd())',
  '$folder = [string]$in.folder',
  '$name = [string]$in.name',
  'switch ([string]$in.op) {',
  "  'create' {",
  '    $t = $in.trigger',
  "    $at = [datetime]::ParseExact([string]$t.startBoundary, 'yyyy-MM-ddTHH:mm:ss', [System.Globalization.CultureInfo]::InvariantCulture)",
  "    if ([string]$t.kind -eq 'daily') {",
  '      $trigger = New-ScheduledTaskTrigger -Daily -DaysInterval ([int]$t.daysInterval) -At $at',
  '    } else {',
  '      $mask = [int]$t.daysOfWeek',
  '      $days = @(0..6 | Where-Object { ($mask -band (1 -shl $_)) -ne 0 } | ForEach-Object { [System.DayOfWeek]$_ })',
  '      $trigger = New-ScheduledTaskTrigger -Weekly -WeeksInterval ([int]$t.weeksInterval) -DaysOfWeek $days -At $at',
  '    }',
  '    if ($t.repetition) {',
  '      $every = [System.Xml.XmlConvert]::ToTimeSpan([string]$t.repetition.interval)',
  '      $span = [System.Xml.XmlConvert]::ToTimeSpan([string]$t.repetition.duration)',
  '      $repeat = New-ScheduledTaskTrigger -Once -At $at -RepetitionInterval $every -RepetitionDuration $span',
  '      $trigger.Repetition = $repeat.Repetition',
  '    }',
  '    $action = New-ScheduledTaskAction -Execute ([string]$in.execute) -Argument ([string]$in.arguments) -WorkingDirectory ([string]$in.workingDirectory)',
  '    $limit = [System.Xml.XmlConvert]::ToTimeSpan([string]$in.timeLimit)',
  '    $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit $limit',
  '    if (-not [bool]$in.enabled) { $settings.Enabled = $false }',
  '    $who = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name',
  '    $principal = New-ScheduledTaskPrincipal -UserId $who -LogonType Interactive -RunLevel Limited',
  '    [void](Register-ScheduledTask -TaskPath $folder -TaskName $name -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Description ([string]$in.description) -Force)',
  '  }',
  "  'enable' { [void](Enable-ScheduledTask -TaskPath $folder -TaskName $name) }",
  "  'disable' { [void](Disable-ScheduledTask -TaskPath $folder -TaskName $name) }",
  "  'delete' { Unregister-ScheduledTask -TaskPath $folder -TaskName $name -Confirm:$false }",
  "  default { throw 'operation inconnue' }",
  '}',
].join('\n');

const ENCODED = Buffer.from(WRITE_SCRIPT, 'utf16le').toString('base64');

/** JSON en ASCII pur : un accent devient `\uXXXX` (la console de PowerShell lit l'entrée standard en page de code OEM). */
export function asciiJson(value: unknown): string {
  return JSON.stringify(value).replace(/[\u0080-￿]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

/** Écriture réelle. Refuse de s'exécuter sous `node --test` (`assertSchedulerAllowed`) : elle écrirait dans le Planificateur du poste. */
export function powerShellWriter(): TaskWriter {
  return (request) => new Promise<void>((resolve, reject) => {
    try {
      assertSchedulerAllowed('Écriture');
    } catch (error) {
      reject(error);
      return;
    }
    const child = execFile(
      powershellPath(),
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', ENCODED],
      { timeout: WRITE_TIMEOUT_MS, windowsHide: true, maxBuffer: 256 * 1024, encoding: 'utf8' },
      (error, _stdout, stderr) => {
        if (!error) return resolve();
        const detail = sanitizeStderr(String(stderr ?? ''));
        // Jamais le message complet de Node : il cite la ligne de commande.
        reject(new Error(detail ?? ((error as { killed?: boolean }).killed ? `Planificateur sans réponse après ${WRITE_TIMEOUT_MS / 1000} s` : 'écriture refusée par le Planificateur')));
      },
    );
    child.stdin?.on('error', () => undefined);
    child.stdin?.end(asciiJson(request));
  });
}
