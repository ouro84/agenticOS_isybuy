<#
.SYNOPSIS
Lance le serveur AgenticOS (agenticos serve) au premier plan, pour la tâche planifiée de démarrage.

.DESCRIPTION
Ce script est l'action de la tâche <scheduleFolder>serveur (\AgenticOS\ par défaut), créée par Install-StartupTask.ps1. Il ne résout rien :
node est reçu par -Node, en chemin absolu, parce qu'une tâche planifiée n'a pas le PATH d'une session interactive.

Il remet à zéro state\serveur.out.log et state\serveur.err.log (première ligne : date, chemin et version de node),
lance "node src\cli.ts serve" depuis la racine du dépôt, attend sa fin et sort avec son code de sortie.
La tâche porte donc le process serveur : l'arrêter par Stop-ScheduledTask arrête le serveur.

Il ne construit jamais dist\ : c'est Install-StartupTask.ps1 qui le fait, en session interactive. Si dist\ est
périmé, le serveur le signale lui-même au démarrage.

Codes de sortie : 2 si -Node est absent ou introuvable (message daté dans state\serveur.err.log), 3 si node
ne se lance pas ; sinon le code de node.

Le serveur occupe le port 4680 et ne charge le code et le registre qu'une fois. Après une modification :
Stop-ScheduledTask -TaskPath '<scheduleFolder>' -TaskName serveur, puis Start-ScheduledTask avec les mêmes arguments.

.PARAMETER Node
Chemin absolu de node.exe.

.EXAMPLE
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\Start-Server.ps1 -Node "C:\Program Files\nodejs\node.exe"
#>
[CmdletBinding()]
param(
    [string]$Node
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$stateDir = Join-Path $root 'state'
$outLog = Join-Path $stateDir 'serveur.out.log'
$errLog = Join-Path $stateDir 'serveur.err.log'
$cli = Join-Path $root 'src\cli.ts'
$utf8 = New-Object System.Text.UTF8Encoding($false)

New-Item -ItemType Directory -Force -Path $stateDir | Out-Null

function Get-Stamp { Get-Date -Format 'yyyy-MM-dd HH:mm:ss' }

# Refus : node absent ou introuvable. Le message va dans le journal d'erreurs, là où on regarde en premier.
if ([string]::IsNullOrWhiteSpace($Node) -or -not (Test-Path -LiteralPath $Node -PathType Leaf)) {
    $shown = if ([string]::IsNullOrWhiteSpace($Node)) { '(absent)' } else { $Node }
    $line = "[$(Get-Stamp)] Démarrage refusé : -Node est absent ou introuvable : $shown`r`n"
    [System.IO.File]::AppendAllText($errLog, $line, $utf8)
    exit 2
}

$version = 'version inconnue'
try { $version = (& $Node -v | Select-Object -First 1).ToString().Trim() } catch { }

# Start-Process ouvre les fichiers de redirection en les tronquant : un en-tête écrit avant serait perdu.
# L'en-tête est donc imprimé par node lui-même, par un module préchargé (--import) passé en URL data:
# percent-encodée (aucun caractère à échapper dans la ligne de commande).
$header = "[$(Get-Stamp)] Démarrage du serveur AgenticOS | node $Node | $version"
$preload = 'console.log(' + (ConvertTo-Json -Compress -InputObject $header) + ');console.error(' + (ConvertTo-Json -Compress -InputObject $header) + ');'
$dataUrl = 'data:text/javascript,' + [System.Uri]::EscapeDataString($preload)

$arguments = '--import "' + $dataUrl + '" "' + $cli + '" serve'

# Arrêter la tâche (Stop-ScheduledTask) tue le process de la tâche mais pas ses enfants : le serveur surveille donc
# ce pid et s'arrête quand il disparaît. Les workers des runs, eux, restent détachés (ADR-0002).
# La tâche lance ce script par "conhost.exe --headless" (Install-StartupTask.ps1) : c'est alors conhost que
# Stop-ScheduledTask tue, et ce powershell lui survit. Le pid surveillé est donc celui de conhost s'il est le parent.
$watchedPid = $PID
try {
    $parentId = (Get-CimInstance Win32_Process -Filter "ProcessId=$PID").ParentProcessId
    $parent = Get-CimInstance Win32_Process -Filter "ProcessId=$parentId"
    if ($null -ne $parent -and $parent.Name -ieq 'conhost.exe') { $watchedPid = $parentId }
} catch { }
$env:AGENTICOS_PARENT_PID = "$watchedPid"

try {
    $p = Start-Process -FilePath $Node -ArgumentList $arguments -WorkingDirectory $root -NoNewWindow -PassThru `
        -RedirectStandardOutput $outLog -RedirectStandardError $errLog
} catch {
    $line = "[$(Get-Stamp)] Échec du lancement de node : $($_.Exception.Message)`r`n"
    [System.IO.File]::AppendAllText($errLog, $line, $utf8)
    exit 3
}

# Sous Windows PowerShell 5.1, ExitCode reste vide si le handle du process n'a pas été lu pendant qu'il tournait.
$null = $p.Handle
[System.IO.File]::WriteAllText((Join-Path $stateDir 'serveur.pid'), "$($p.Id)", $utf8)
$p.WaitForExit()
exit $p.ExitCode
