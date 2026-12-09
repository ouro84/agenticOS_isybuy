<#
.SYNOPSIS
Installe, contrôle ou retire la tâche planifiée <scheduleFolder>serveur qui démarre le serveur AgenticOS à l'ouverture de session.
Le dossier du Planificateur est scheduleFolder de la configuration du poste (\AgenticOS\ par défaut, #224).

.DESCRIPTION
Sans option : contrôle node et l'utilisateur, construit dist\ (npm run build), épingle le dossier AgenticOS
dans OneDrive (attrib +P), enregistre la tâche, puis la contrôle (-Verify). Relancer le script met la définition
à jour sans doublon (Register-ScheduledTask -Force).

La tâche tourne avec l'utilisateur courant, en session interactive, sans élévation (RunLevel Limited).
Elle lance powershell.exe sur scripts\Start-Server.ps1, qui lance "node src\cli.ts serve". Aucune durée maximale,
batterie autorisée, une seule instance, trois relances à une minute d'intervalle.

powershell.exe passe par "conhost.exe --headless" : sans cela, Windows 11 ouvre la console dans Windows Terminal,
qui ignore -WindowStyle Hidden. La fenêtre apparaît à l'ouverture de session, et la fermer envoie CTRL_CLOSE_EVENT
au serveur (LastTaskResult 0xC000013A, constaté les 15 et 16 octobre 2026). conhost en mode headless n'affiche rien.

Attention, deux points qui surprennent en développement :
- Le serveur de la tâche occupe le port configuré (4680 par défaut). Un autre serveur (pane, dev) ne peut pas écouter en même temps.
- Il ne charge le code et le registre qu'une fois. Après une modification (code, actions.yaml, manifeste) :
  Stop-ScheduledTask -TaskPath '<scheduleFolder>' -TaskName serveur, puis Start-ScheduledTask -TaskPath '<scheduleFolder>' -TaskName serveur.
  Réinstaller n'arrête pas l'instance en cours : le script le signale.

Pour retirer la tâche : scripts\Install-StartupTask.ps1 -Uninstall. Le dossier épinglé n'est pas désépinglé
(attrib -P "<racine>\*" /S /D le ferait), et le dossier de tâches <scheduleFolder> reste.

Le script ne touche qu'à la tâche nommée par -TaskName sous <scheduleFolder> : jamais de joker, jamais les tâches
\AgentPO\. Il ne demande aucune élévation : un accès refusé arrête le script avec un message.

Codes de sortie : 0 si tout va bien (ou tâche déjà absente avec -Uninstall), 1 pour toute erreur ou tout écart de -Verify.

.PARAMETER Uninstall
Arrête puis retire la tâche. Tâche absente : message et code 0.

.PARAMETER Verify
Relit la tâche enregistrée et contrôle chaque réglage ; sort en 1 au premier écart. Seul, n'enregistre rien.

.PARAMETER TaskName
Nom de la tâche sous <scheduleFolder> (défaut : serveur). Lettres, chiffres, point, tiret et tiret bas seulement.

.PARAMETER Script
Script lancé par la tâche (défaut : scripts\Start-Server.ps1 à côté de ce script). Il reçoit -Node.

.EXAMPLE
scripts\Install-StartupTask.ps1

.EXAMPLE
scripts\Install-StartupTask.ps1 -Verify

.EXAMPLE
scripts\Install-StartupTask.ps1 -Uninstall
#>
[CmdletBinding()]
param(
    [switch]$Uninstall,
    [switch]$Verify,
    [string]$TaskName = 'serveur',
    [string]$Script
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
if ([string]::IsNullOrWhiteSpace($Script)) { $Script = Join-Path $PSScriptRoot 'Start-Server.ps1' }
$ACCESS_DENIED = '(?i)acc[eè]s (est )?refus|access is denied|0x80070005|UnauthorizedAccess'

function Fail {
    param([string]$Message, [int]$Code = 1)
    Write-Host "ERREUR : $Message" -ForegroundColor Red
    exit $Code
}

function Fail-OnAccessDenied {
    param($ErrorRecord, [string]$Action)
    $text = $ErrorRecord.Exception.Message
    if ($ErrorRecord.Exception -is [System.UnauthorizedAccessException] -or $text -match $ACCESS_DENIED) {
        Fail "accès refusé pendant : $Action. Le script ne demande jamais d'élévation. Détail : $text"
    }
    Fail "$Action a échoué : $text"
}

# Une tâche nommée sans joker ni séparateur : ce script ne peut viser que <scheduleFolder><nom>.
if ($TaskName -notmatch '^[A-Za-z0-9._-]+$') {
    Fail "-TaskName « $TaskName » invalide (lettres, chiffres, point, tiret, tiret bas ; ni joker ni séparateur)."
}
if ($Uninstall -and $Verify) { Fail '-Uninstall et -Verify s''excluent.' }

$user = [Security.Principal.WindowsIdentity]::GetCurrent().Name

function Get-ServerTask {
    $found = @(Get-ScheduledTask -TaskPath $TaskPath -TaskName $TaskName -ErrorAction SilentlyContinue)
    if ($found.Count -eq 0) { return $null }
    return $found[0]
}

function Resolve-Node {
    $command = Get-Command node -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($null -eq $command) { Fail 'node introuvable dans le PATH de cette session.' }
    $path = $command.Source
    if ($path -notmatch '\.exe$') { Fail "node doit être un .exe (reçu : $path)." }
    $text = ''
    try { $text = (& $path -v | Select-Object -First 1).ToString().Trim() } catch { Fail "« $path -v » a échoué : $($_.Exception.Message)" }
    if ($text -notmatch '^v(\d+)\.') { Fail "version de node illisible : « $text »." }
    if ([int]$Matches[1] -lt 24) { Fail "node 24 ou plus requis (reçu : $text)." }
    return $path
}

$node = Resolve-Node
# Dossier du Planificateur : scheduleFolder de la configuration du poste, lu par src\config.ts (rien en dur, #224).
. (Join-Path $PSScriptRoot 'Get-ScheduleFolder.ps1')
try { $TaskPath = Get-ScheduleFolder -Node $node -Root $root } catch { Fail $_.Exception.Message }

$conhost = Join-Path $env:SystemRoot 'System32\conhost.exe'

function Get-ExpectedArguments {
    param([string]$NodePath, [string]$ScriptPath)
    return '--headless powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $ScriptPath + '" -Node "' + $NodePath + '"'
}

# Contrôle de la tâche enregistrée : premier écart = message explicite et code 1.
function Test-ServerTask {
    param([string]$NodePath, [string]$ScriptPath)
    $task = Get-ServerTask
    if ($null -eq $task) { Fail "la tâche $TaskPath$TaskName n'existe pas." }

    $script:checked = 0
    function Check {
        param([string]$Label, $Actual, $Expected)
        $script:checked++
        if ("$Actual" -ine "$Expected") {
            Fail "écart sur « $Label » : attendu « $Expected », trouvé « $Actual »."
        }
    }

    $actions = @($task.Actions)
    Check 'nombre d''actions' $actions.Count 1
    $action = $actions[0]
    Check 'programme' $action.Execute $conhost
    $expectedArguments = Get-ExpectedArguments $NodePath $ScriptPath
    if ("$($action.Arguments)" -ine $expectedArguments) {
        $hint = ''
        if ("$($action.Arguments)" -notmatch '-File "[^"]+"' -or "$($action.Arguments)" -notmatch '-Node "[^"]+"') {
            $hint = ' Les chemins doivent être entre guillemets.'
        }
        Fail "écart sur « arguments de l'action » : attendu « $expectedArguments », trouvé « $($action.Arguments) ».$hint"
    }
    $script:checked++
    Check 'dossier de travail' $action.WorkingDirectory $root

    $triggers = @($task.Triggers)
    Check 'nombre de déclencheurs' $triggers.Count 1
    Check 'type de déclencheur' $triggers[0].CimClass.CimClassName 'MSFT_TaskLogonTrigger'
    Check 'utilisateur du déclencheur' $triggers[0].UserId $user
    Check 'déclencheur activé' $triggers[0].Enabled $true

    # Le Planificateur rend le principal sans le domaine (« Arnaud » pour « LAPTOP\Arnaud ») : les deux formes sont acceptées.
    $shortUser = ($user -split '\\')[-1]
    $principalUser = "$($task.Principal.UserId)"
    $script:checked++
    if ($principalUser -ine $user -and $principalUser -ine $shortUser) {
        Fail "écart sur « utilisateur de la tâche » : attendu « $user » (ou « $shortUser »), trouvé « $principalUser »."
    }
    Check 'type d''ouverture de session' $task.Principal.LogonType 'Interactive'
    Check 'niveau d''exécution' $task.Principal.RunLevel 'Limited'

    $s = $task.Settings
    Check 'ExecutionTimeLimit' $s.ExecutionTimeLimit 'PT0S'
    Check 'DisallowStartIfOnBatteries' $s.DisallowStartIfOnBatteries $false
    Check 'StopIfGoingOnBatteries' $s.StopIfGoingOnBatteries $false
    Check 'MultipleInstances' $s.MultipleInstances 'IgnoreNew'
    Check 'RestartCount' $s.RestartCount 3
    Check 'RestartInterval' $s.RestartInterval 'PT1M'
    Check 'tâche activée' $s.Enabled $true

    Write-Host "Vérification : $($script:checked) contrôles conformes pour $TaskPath$TaskName (utilisateur $user)." -ForegroundColor Green
}

# --- Désinstallation -------------------------------------------------------------------------------

if ($Uninstall) {
    $task = Get-ServerTask
    if ($null -eq $task) {
        Write-Host "La tâche $TaskPath$TaskName n'existe pas : rien à retirer."
        exit 0
    }
    try { Stop-ScheduledTask -TaskPath $TaskPath -TaskName $TaskName -ErrorAction Stop } catch {
        Write-Warning "Arrêt de la tâche impossible (peut-être déjà arrêtée) : $($_.Exception.Message)"
    }
    try {
        Unregister-ScheduledTask -TaskPath $TaskPath -TaskName $TaskName -Confirm:$false -ErrorAction Stop
    } catch {
        Fail-OnAccessDenied $_ "le retrait de la tâche $TaskPath$TaskName"
    }
    Write-Host "Tâche $TaskPath$TaskName retirée. Le dossier de tâches $TaskPath reste."
    Write-Host "Le dossier AgenticOS reste épinglé OneDrive (attrib +P) : désépingler avec  attrib -P `"$root\*`" /S /D  puis  attrib -P `"$root`"  si besoin."
    exit 0
}

# --- Contrôles communs -----------------------------------------------------------------------------

$scriptPath = [System.IO.Path]::GetFullPath($Script)

if ($Verify) {
    Test-ServerTask -NodePath $node -ScriptPath $scriptPath
    exit 0
}

if (-not (Test-Path -LiteralPath $scriptPath -PathType Leaf)) { Fail "script de la tâche introuvable : $scriptPath" }
if (-not (Test-Path -LiteralPath (Join-Path $root 'src\cli.ts') -PathType Leaf)) { Fail "racine AgenticOS invalide (src\cli.ts absent) : $root" }

# --- Installation : build, épinglage, enregistrement, vérification ----------------------------------

$npm = Get-Command npm.cmd -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
if ($null -eq $npm) { Fail 'npm.cmd introuvable dans le PATH de cette session.' }
Write-Host "Construction de dist\ (npm run build)..."
Push-Location -LiteralPath $root
try {
    & $npm.Source run build
    $buildCode = $LASTEXITCODE
} finally {
    Pop-Location
}
if ($buildCode -ne 0) { Fail "npm run build a échoué (code $buildCode) : la tâche n'est pas enregistrée." }

# Épinglage OneDrive (fichiers toujours présents sur le disque) : un échec avertit sans arrêter.
Write-Host 'Épinglage du dossier AgenticOS (attrib +P)...'
& attrib.exe +P "$root"
$pinRoot = $LASTEXITCODE
& attrib.exe +P "$root\*" /S /D
$pinTree = $LASTEXITCODE
if ($pinRoot -ne 0 -or $pinTree -ne 0) {
    Write-Warning "attrib +P a échoué (codes $pinRoot, $pinTree) : le dossier n'est peut-être pas épinglé, OneDrive pourrait le libérer."
} else {
    $probe = Join-Path $root 'node_modules\hono\package.json'
    if (-not (Test-Path -LiteralPath $probe -PathType Leaf)) {
        Write-Warning "Fichier témoin absent ($probe) : épinglage non contrôlé."
    } else {
        $pinned = ([int][System.IO.File]::GetAttributes($probe)) -band 0x80000   # FILE_ATTRIBUTE_PINNED
        if ($pinned -eq 0) { Write-Warning "Le fichier témoin $probe n'est pas épinglé (attribut P absent)." }
        else { Write-Host 'Épinglage contrôlé sur node_modules\hono\package.json.' }
    }
}

$previous = Get-ServerTask
$wasRunning = ($null -ne $previous) -and ("$($previous.State)" -eq 'Running')

$arguments = Get-ExpectedArguments $node $scriptPath
if (-not (Test-Path -LiteralPath $conhost -PathType Leaf)) { Fail "conhost.exe introuvable : $conhost" }
$action = New-ScheduledTaskAction -Execute $conhost -Argument $arguments -WorkingDirectory $root
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $user
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -MultipleInstances IgnoreNew -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)

try {
    Register-ScheduledTask -TaskPath $TaskPath -TaskName $TaskName -Action $action -Trigger $trigger -Principal $principal `
        -Settings $settings -Description 'AgenticOS : démarre le serveur du cockpit (127.0.0.1, port configuré, 4680 par défaut) à l''ouverture de session.' `
        -Force -ErrorAction Stop | Out-Null
} catch {
    Fail-OnAccessDenied $_ "l'enregistrement de la tâche $TaskPath$TaskName"
}
Write-Host "Tâche $TaskPath$TaskName enregistrée pour $user."

Test-ServerTask -NodePath $node -ScriptPath $scriptPath

if ($wasRunning) {
    Write-Warning "Une instance de la tâche tournait déjà : -Force n'arrête pas le serveur, il garde l'ancienne définition."
    Write-Host "Pour appliquer la nouvelle : Stop-ScheduledTask -TaskPath '$TaskPath' -TaskName $TaskName ; Start-ScheduledTask -TaskPath '$TaskPath' -TaskName $TaskName"
}
exit 0
