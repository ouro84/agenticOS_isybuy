<#
.SYNOPSIS
Cree, met a jour ou retire une tache planifiee quotidienne <scheduleFolder><TaskName> qui lance "agenticos run <Action>".
Le dossier du Planificateur est scheduleFolder de la configuration du poste (\AgenticOS\ par defaut, #224).

.DESCRIPTION
Script generique et idempotent (sante-connecteurs, prune...). Relancer le script met la definition a jour sans doublon
(Register-ScheduledTask -Force). La tache a la meme forme que les taches \AgentPO\ : action
conhost.exe --headless "<node>" "<racine>\src\cli.ts" run <Action>, utilisateur courant, session interactive,
sans elevation, -AllowStartIfOnBatteries, StartWhenAvailable (un passage manque, ex. PC eteint a l'heure dite,
part au demarrage suivant). Une instance a la fois, duree maximale 1 h.

Le script ne touche qu'a la tache nommee sous <scheduleFolder> : jamais de joker, jamais les taches \AgentPO\ ni
<scheduleFolder>serveur sauf si -TaskName le dit. Aucune elevation : un acces refuse arrete le script.
Il ne lance pas la tache et ne lance aucun run.

Codes de sortie : 0 si tout va bien (ou tache deja absente avec -Uninstall, ou essai a blanc), 1 pour toute erreur.

.PARAMETER TaskName
Nom de la tache sous <scheduleFolder>. Commence par une lettre ou un chiffre ; lettres, chiffres, point, tiret, tiret bas seulement. Obligatoire.

.PARAMETER Action
Id de l'action du registre a lancer (agenticos run <Action>). Meme alphabet que -TaskName. Obligatoire sauf -Uninstall.

.PARAMETER At
Heure quotidienne HH:mm, 24 h (ex. 07:30). Obligatoire sauf -Uninstall.

.PARAMETER Weekdays
Du lundi au vendredi seulement, a l'heure -At (au lieu de tous les jours).

.PARAMETER AtLogOn
Ajoute un declencheur a l'ouverture de session de l'utilisateur courant, en plus de l'heure -At (rapatriement cloud,
ADR-0056 : le poste rattrape au reveil ce que les routines claude.ai ont fait pendant qu'il etait eteint).

.PARAMETER Uninstall
Arrete puis retire la tache. Tache absente : message et code 0.

.PARAMETER WhatIf
Essai a blanc : valide les parametres, affiche ce qui serait enregistre, ne change rien.

.EXAMPLE
scripts\Install-RoutineTask.ps1 -TaskName sante-connecteurs -Action sante-connecteurs -At 07:30

.EXAMPLE
scripts\Install-RoutineTask.ps1 -TaskName sante-connecteurs -Action sante-connecteurs -At 07:30 -WhatIf

.EXAMPLE
scripts\Install-RoutineTask.ps1 -TaskName sante-connecteurs -Uninstall
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$TaskName,
    [string]$Action,
    [string]$At,
    [switch]$Weekdays,
    [switch]$AtLogOn,
    [switch]$Uninstall,
    [switch]$WhatIf
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$ACCESS_DENIED = '(?i)acc.s (est )?refus|access is denied|0x80070005|UnauthorizedAccess'

function Fail {
    param([string]$Message)
    Write-Host "ERREUR : $Message" -ForegroundColor Red
    exit 1
}

# \z et non $ : $ accepte un saut de ligne final.
if ($TaskName -notmatch '^[A-Za-z0-9][A-Za-z0-9._-]*\z') { Fail "-TaskName invalide (commence par une lettre ou un chiffre ; lettres, chiffres, point, tiret, tiret bas ; ni joker ni separateur)." }
if (-not $Uninstall) {
    if ([string]::IsNullOrEmpty($Action) -or $Action -notmatch '^[A-Za-z0-9][A-Za-z0-9._-]*\z') { Fail "-Action invalide ou absente (commence par une lettre ou un chiffre ; lettres, chiffres, point, tiret, tiret bas)." }
    if ([string]::IsNullOrEmpty($At) -or $At -notmatch '^([01][0-9]|2[0-3]):[0-5][0-9]\z') { Fail "-At invalide ou absent (HH:mm, 24 h, ex. 07:30)." }
}

$command = Get-Command node -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
if ($null -eq $command) { Fail 'node introuvable dans le PATH de cette session.' }
$node = $command.Source
if ($node -notmatch '\.exe\z') { Fail "node doit etre un .exe (recu : $node)." }
$version = ''
try { $version = (& $node -v | Select-Object -First 1).ToString().Trim() } catch { Fail "node -v a echoue : $($_.Exception.Message)" }
if ($version -notmatch '^v(\d+)\.' -or [int]$Matches[1] -lt 24) { Fail "node 24 ou plus requis (recu : $version)." }

# Dossier du Planificateur : scheduleFolder de la configuration du poste, lu par src\config.ts (rien en dur, #224).
. (Join-Path $PSScriptRoot 'Get-ScheduleFolder.ps1')
try { $TaskPath = Get-ScheduleFolder -Node $node -Root $root } catch { Fail $_.Exception.Message }

function Get-RoutineTask {
    $found = @(Get-ScheduledTask -TaskPath $TaskPath -TaskName $TaskName -ErrorAction SilentlyContinue)
    if ($found.Count -eq 0) { return $null }
    return $found[0]
}

if ($Uninstall) {
    if ($WhatIf) { Write-Host "Essai a blanc : la tache $TaskPath$TaskName serait retiree."; exit 0 }
    if ($null -eq (Get-RoutineTask)) { Write-Host "La tache $TaskPath$TaskName n'existe pas : rien a retirer."; exit 0 }
    try { Stop-ScheduledTask -TaskPath $TaskPath -TaskName $TaskName -ErrorAction Stop } catch {
        Write-Warning "Arret impossible (peut-etre deja arretee) : $($_.Exception.Message)"
    }
    try { Unregister-ScheduledTask -TaskPath $TaskPath -TaskName $TaskName -Confirm:$false -ErrorAction Stop } catch {
        if ($_.Exception -is [System.UnauthorizedAccessException] -or $_.Exception.Message -match $ACCESS_DENIED) {
            Fail "acces refuse au retrait de $TaskPath$TaskName (le script ne demande jamais d'elevation) : $($_.Exception.Message)"
        }
        Fail "retrait de $TaskPath$TaskName echoue : $($_.Exception.Message)"
    }
    Write-Host "Tache $TaskPath$TaskName retiree."
    exit 0
}

$cli = Join-Path $root 'src\cli.ts'
if (-not (Test-Path -LiteralPath $cli -PathType Leaf)) { Fail "racine AgenticOS invalide (src\cli.ts absent) : $root" }
$conhost = Join-Path $env:SystemRoot 'System32\conhost.exe'
if (-not (Test-Path -LiteralPath $conhost -PathType Leaf)) { Fail "conhost.exe introuvable : $conhost" }

$user = [Security.Principal.WindowsIdentity]::GetCurrent().Name
$arguments = '--headless "' + $node + '" "' + $cli + '" run ' + $Action
$when = if ($Weekdays) { "du lundi au vendredi a $At" } else { "tous les jours a $At" }
if ($AtLogOn) { $when = "$when et a l'ouverture de session" }

if ($WhatIf) {
    Write-Host "Essai a blanc : rien n'est enregistre."
    Write-Host "Tache      : $TaskPath$TaskName (utilisateur $user, interactive, sans elevation)"
    Write-Host "Declencheur: $when (StartWhenAvailable, batterie autorisee, une instance, 1 h maximum)"
    Write-Host "Commande   : $conhost $arguments"
    Write-Host "Dossier    : $root"
    exit 0
}

$time = [datetime]::ParseExact($At, 'HH:mm', [Globalization.CultureInfo]::InvariantCulture)
$taskAction = New-ScheduledTaskAction -Execute $conhost -Argument $arguments -WorkingDirectory $root
if ($Weekdays) {
    $trigger = @(New-ScheduledTaskTrigger -Weekly -DaysOfWeek Monday, Tuesday, Wednesday, Thursday, Friday -At $time)
} else {
    $trigger = @(New-ScheduledTaskTrigger -Daily -At $time)
}
if ($AtLogOn) { $trigger += New-ScheduledTaskTrigger -AtLogOn -User $user }
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit (New-TimeSpan -Hours 1) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -StartWhenAvailable -MultipleInstances IgnoreNew
try {
    Register-ScheduledTask -TaskPath $TaskPath -TaskName $TaskName -Action $taskAction -Trigger $trigger -Principal $principal `
        -Settings $settings -Description "AgenticOS : agenticos run $Action $when." -Force -ErrorAction Stop | Out-Null
} catch {
    if ($_.Exception -is [System.UnauthorizedAccessException] -or $_.Exception.Message -match $ACCESS_DENIED) {
        Fail "acces refuse a l'enregistrement de $TaskPath$TaskName (le script ne demande jamais d'elevation) : $($_.Exception.Message)"
    }
    Fail "enregistrement de $TaskPath$TaskName echoue : $($_.Exception.Message)"
}

$task = Get-RoutineTask
if ($null -eq $task) { Fail "$TaskPath$TaskName absente apres l'enregistrement." }
if ("$(@($task.Actions)[0].Arguments)" -ine $arguments) { Fail "ecart sur les arguments : attendu < $arguments >, trouve < $(@($task.Actions)[0].Arguments) >." }
if (-not $task.Settings.StartWhenAvailable -or $task.Settings.DisallowStartIfOnBatteries) { Fail 'reglages StartWhenAvailable ou batterie non conformes.' }
Write-Host "Tache $TaskPath$TaskName enregistree : agenticos run $Action $when (utilisateur $user)."
exit 0
