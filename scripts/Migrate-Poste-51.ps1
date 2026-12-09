<#
.SYNOPSIS
Migration du poste d'Arnaud au renommage technique d'iZy OS (#51, ADR-0066, D489, D492). Lancee une fois, sur ce poste
seul (D422), puis retiree du depot avec #49.

.DESCRIPTION
Ordre (D492), chaque etape idempotente : une passe interrompue se relance telle quelle.
 0. controles bloquants, avant tout geste : racine, run EN_COURS, dossiers de configuration, lignes .agenticos
    reconnues, runs presents des deux cotes, ancien lien npm ;
 1. sauvegarde XML puis desactivation des taches de \AgenticOS\ et \AgentPO\, arret du serveur, puis nouveau controle
    EN_COURS (un run lance juste avant l'arret doit finir) ;
 2. git pull --ff-only de la copie d'iZy OS et de celle d'AgentPO, puis npm run build (jamais npm install : piege OneDrive) ;
 3. dossier de configuration %USERPROFILE%\.agenticos vers %USERPROFILE%\.izy-os, cles reecrites (taskFolders,
    scheduleFolder, chemins .agenticos des fournisseurs, valeur de poste agenticos retiree, runsDir et subjectsDir) ;
 4. dossier .agenticos d'un autre fournisseur (AgentQA) renomme par git mv, sans commit (D490) ;
 5. runs du depot vers RunsTarget, hors OneDrive (D487) ;
 6. shim npm agenticos remplace par izy-os (le lien seul est retire, jamais le depot) (D493) ;
 7. verrous %LOCALAPPDATA%\AgenticOS retires ;
 8. taches recreees dans \izy-os\ depuis leur sauvegarde, avec leur etat d'origine (le doublon de \AgentPO\ est
    supprime), anciens dossiers retires (D484) ;
 9. serveur relance par sa tache.
-WhatIf montre chaque geste, et les lignes de config.yaml qui changeraient, sans rien faire. Les -Skip* servent aux
tests : taches, serveur, pull et build se prouvent sur le poste. Code de sortie : 0 fait ; 2 refus avant tout geste ;
1 erreur apres le debut (taches desactivees, serveur arrete : corriger puis relancer le script).
#>
[CmdletBinding(SupportsShouldProcess = $true)]
param(
    [string]$Root = (Split-Path -Parent $PSScriptRoot),
    [string]$LegacyConfigDir = (Join-Path $env:USERPROFILE '.agenticos'),
    [string]$ConfigDir = (Join-Path $env:USERPROFILE '.izy-os'),
    [string]$RunsTarget = (Join-Path $env:USERPROFILE 'izy\runs'),
    [string]$NpmDir = (Join-Path $env:APPDATA 'npm'),
    [string]$LegacyLockDir = (Join-Path $env:LOCALAPPDATA 'AgenticOS'),
    [switch]$SkipTasks,
    [switch]$SkipServer,
    [switch]$SkipPull,
    [switch]$SkipBuild
)

$ErrorActionPreference = 'Stop'
$NewFolder = '\izy-os\'
$OldFolders = @('\AgenticOS\', '\AgentPO\')
$DryRun = [bool]$WhatIfPreference

function Say([string]$what, [string]$text) { Write-Output ("{0,-6}| {1}" -f $what, $text) }
function Done([string]$text) { if (-not $DryRun) { Say 'FAIT' $text } }
function Refuse([string]$text) { Say 'REFUS' "$text (rien n'a ete touche)"; exit 2 }
function Fail([string]$text) { Say 'ERREUR' "$text ; taches desactivees et serveur arrete : corriger puis relancer le script"; exit 1 }

# Run EN_COURS dans un dossier de runs, ou null.
function Find-Running([string[]]$dirs) {
    foreach ($dir in $dirs) {
        if (-not (Test-Path -LiteralPath $dir -PathType Container)) { continue }
        foreach ($run in Get-ChildItem -LiteralPath $dir -Directory) {
            $meta = Join-Path $run.FullName 'meta.json'
            if (-not (Test-Path -LiteralPath $meta -PathType Leaf)) { continue }
            if ([System.IO.File]::ReadAllText($meta) -match '"status"\s*:\s*"EN_COURS"') { return $run.Name }
        }
    }
    return $null
}

# Texte de config.yaml une fois migre (sans effet si deja migre).
function Convert-Config([string]$text) {
    $next = $text
    $next = [regex]::Replace($next, '(?m)^taskFolders:.*?(?=\r?$)', "taskFolders: ['\izy-os\']")
    $next = [regex]::Replace($next, '(?m)^scheduleFolder:.*?(?=\r?$)', "scheduleFolder: '\izy-os\'")
    $next = $next.Replace('\.agenticos\', '\.izy-os\')
    $next = [regex]::Replace($next, '(?m)^[ \t]+agenticos:[^\r\n]*\r?\n', '')
    $eol = if ($next -match "`r`n") { "`r`n" } else { "`n" }
    if ($next -notmatch '(?m)^runsDir:') {
        if ($next.Length -gt 0 -and -not $next.EndsWith("`n")) { $next += $eol }
        $next += "# Runs propres au poste, hors OneDrive (#51, D487)$eol" + "runsDir: '" + $RunsTarget.Replace("'", "''") + "'$eol"
    }
    if ($next -notmatch '(?m)^subjectsDir:') {
        # Les sujets restent dans le depot, synchronises (D487) ; ecrits en clair pour AgentPO, qui ne suppose plus le
        # nom du dossier d'iZy OS (D488, D491).
        if ($next.Length -gt 0 -and -not $next.EndsWith("`n")) { $next += $eol }
        $next += "subjectsDir: '" + (Join-Path $Root 'sujets').Replace("'", "''") + "'$eol"
    }
    return $next
}

# Etat d'origine d'une tache : celui de sa sauvegarde XML (ecrite avant toute desactivation), sinon l'etat courant.
function Test-SavedEnabled([string]$file, [bool]$current) {
    if (-not (Test-Path -LiteralPath $file)) { return $current }
    $xml = [System.IO.File]::ReadAllText($file)
    $settings = [regex]::Match($xml, '<Settings>[\s\S]*?</Settings>').Value
    return -not ($settings -match '<Enabled>\s*false\s*</Enabled>')
}

# --- 0. Controles bloquants, avant tout geste ------------------------------------------------------------------------
$Root = [System.IO.Path]::GetFullPath($Root)
if (-not (Test-Path -LiteralPath (Join-Path $Root 'src\cli.ts') -PathType Leaf)) { Refuse "racine d'iZy OS invalide (src\cli.ts absent) : $Root" }
$sourceRuns = Join-Path $Root 'runs'
$running = Find-Running @($sourceRuns, $RunsTarget)
if ($running) { Refuse "run EN_COURS : $running ; attendre sa fin ou l'arreter" }

$legacyFile = Join-Path $LegacyConfigDir 'config.yaml'
$newFile = Join-Path $ConfigDir 'config.yaml'
if ((Test-Path -LiteralPath $LegacyConfigDir) -and (Test-Path -LiteralPath $ConfigDir)) {
    Refuse "les deux dossiers de configuration existent ($LegacyConfigDir et $ConfigDir) : fusionner a la main"
}
$configFile = if (Test-Path -LiteralPath $legacyFile) { $legacyFile } elseif (Test-Path -LiteralPath $newFile) { $newFile } else { $null }
$configText = if ($configFile) { [System.IO.File]::ReadAllText($configFile) } else { '' }

# Fournisseurs listes : sous l'ancien nom ou le nouveau (une passe interrompue a pu reecrire la config).
$providerPattern = "^\s*-\s*'([^']+)\\\.(?:agenticos|izy-os)\\actions\.yaml'\s*$"
$providerDirs = @()
foreach ($line in ($configText -split "\r?\n")) {
    if ($line -match '^\s*#') { continue }
    $match = [regex]::Match($line, $providerPattern)
    if ($match.Success) { $providerDirs += $match.Groups[1].Value; continue }
    # Un chemin .agenticos hors d'une ligne de liste reconnue serait reecrit sans que son dossier soit renomme.
    if ($line -match '(?i)\.agenticos' -and $line -notmatch '(?i)\\\.agenticos\\fournisseurs\\') {
        Refuse "ligne de config.yaml non reconnue (ancien nom) : $($line.Trim()) ; l'ecrire en liste '- '<chemin>\.agenticos\actions.yaml'' ou la migrer a la main"
    }
}

if ((Test-Path -LiteralPath $sourceRuns -PathType Container) -and (Test-Path -LiteralPath $RunsTarget -PathType Container)) {
    foreach ($run in Get-ChildItem -LiteralPath $sourceRuns -Force) {
        if (Test-Path -LiteralPath (Join-Path $RunsTarget $run.Name)) { Refuse "run present des deux cotes : $($run.Name)" }
    }
}
$oldLink = Join-Path $NpmDir 'node_modules\agenticos'
$newLink = Join-Path $NpmDir 'node_modules\izy-os'
if ((Test-Path -LiteralPath $oldLink) -and -not (Get-Item -LiteralPath $oldLink -Force).LinkType) {
    Refuse "$oldLink n'est pas un lien : retrait a la main"
}

# --- 1. Taches sauvegardees, desactivees ; serveur arrete -------------------------------------------------------------
$backupDir = Join-Path (Split-Path -Parent $RunsTarget) 'migration-51\taches'
$saved = @()
if (-not $SkipTasks) {
    foreach ($folder in $OldFolders) {
        foreach ($task in @(Get-ScheduledTask -TaskPath $folder -ErrorAction SilentlyContinue)) {
            $file = Join-Path $backupDir ("{0}-{1}.xml" -f $folder.Trim('\'), $task.TaskName)
            if (-not (Test-Path -LiteralPath $file) -and $PSCmdlet.ShouldProcess("$folder$($task.TaskName)", 'sauvegarder la definition XML')) {
                New-Item -ItemType Directory -Force -Path $backupDir | Out-Null
                [System.IO.File]::WriteAllText($file, (Export-ScheduledTask -TaskPath $folder -TaskName $task.TaskName), [System.Text.Encoding]::Unicode)
            }
            $enabled = Test-SavedEnabled $file ($task.State -ne 'Disabled')
            $saved += [pscustomobject]@{ Folder = $folder; Name = $task.TaskName; File = $file; Enabled = $enabled }
            if ($task.State -ne 'Disabled' -and $PSCmdlet.ShouldProcess("$folder$($task.TaskName)", 'desactiver')) {
                Disable-ScheduledTask -TaskPath $folder -TaskName $task.TaskName | Out-Null
            }
        }
    }
    Done ("{0} taches sauvegardees dans {1} et desactivees" -f $saved.Count, $backupDir)
}
if (-not $SkipServer) {
    $port = 4680
    if ($configText -match '(?m)^port:\s*(\d+)') { $port = [int]$Matches[1] }
    foreach ($folder in $OldFolders + @($NewFolder)) {
        $server = Get-ScheduledTask -TaskPath $folder -TaskName 'serveur' -ErrorAction SilentlyContinue
        if ($server -and $server.State -eq 'Running' -and $PSCmdlet.ShouldProcess("$folder" + 'serveur', 'arreter la tache')) {
            Stop-ScheduledTask -TaskPath $folder -TaskName 'serveur'
        }
    }
    foreach ($connection in @(Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue)) {
        if ($PSCmdlet.ShouldProcess("process $($connection.OwningProcess) (port $port)", 'arreter le serveur')) {
            Stop-Process -Id $connection.OwningProcess -Force -ErrorAction SilentlyContinue
        }
    }
    Done "serveur arrete (port $port)"
}
# Un run parti entre le premier controle et l'arret (routine, sonde du serveur) finit dans l'ancien dossier.
$running = Find-Running @($sourceRuns, $RunsTarget)
if ($running) { Fail "run EN_COURS apparu avant l'arret : $running ; attendre sa fin" }

# --- 2. Pull et build ------------------------------------------------------------------------------------------------
if (-not $SkipPull) {
    $repos = @($Root) + @($providerDirs | Where-Object { (Split-Path -Leaf $_) -eq 'AgentPO' })
    foreach ($repo in $repos) {
        if ($PSCmdlet.ShouldProcess($repo, 'git pull --ff-only')) {
            & git -C $repo pull --ff-only
            if ($LASTEXITCODE -ne 0) { Fail "git pull a echoue dans $repo" }
        }
    }
    Done ("pull de {0} depot(s)" -f $repos.Count)
}
if (-not $SkipBuild) {
    $modules = Get-Item -LiteralPath (Join-Path $Root 'node_modules') -ErrorAction SilentlyContinue
    if ($modules -and $modules.LinkType -ne 'Junction') { Say 'AVERT' 'node_modules n''est plus une jonction (piege OneDrive) : a verifier' }
    if ($PSCmdlet.ShouldProcess($Root, 'npm run build')) {
        Push-Location $Root
        try { & cmd.exe /c 'npm run build'; if ($LASTEXITCODE -ne 0) { Fail 'npm run build a echoue' } } finally { Pop-Location }
    }
    Done 'build'
}

# --- 3. Configuration -------------------------------------------------------------------------------------------------
if ($configFile) {
    $next = Convert-Config $configText
    if ($DryRun) {
        $before = $configText -split "\r?\n"
        $after = $next -split "\r?\n"
        foreach ($line in $before) { if ($after -notcontains $line) { Say 'VOIR' "config.yaml - $line" } }
        foreach ($line in $after) { if ($before -notcontains $line) { Say 'VOIR' "config.yaml + $line" } }
    }
}
if (Test-Path -LiteralPath $LegacyConfigDir) {
    if ($PSCmdlet.ShouldProcess($LegacyConfigDir, "deplacer vers $ConfigDir")) {
        New-Item -ItemType Directory -Force -Path (Split-Path -Parent $ConfigDir) | Out-Null
        Move-Item -LiteralPath $LegacyConfigDir -Destination $ConfigDir
        Done "configuration deplacee vers $ConfigDir"
    }
}
if (Test-Path -LiteralPath $newFile) {
    $text = [System.IO.File]::ReadAllText($newFile)
    $next = Convert-Config $text
    if ($next -ne $text) {
        $backup = Join-Path $ConfigDir 'config.yaml.avant-51'
        if ($PSCmdlet.ShouldProcess($newFile, 'reecrire les cles du renommage')) {
            if (-not (Test-Path -LiteralPath $backup)) { [System.IO.File]::WriteAllText($backup, $text) }
            [System.IO.File]::WriteAllText($newFile, $next, (New-Object System.Text.UTF8Encoding($false)))
            Done 'config.yaml reecrit (copie : config.yaml.avant-51)'
        }
    } else { Say 'SAUTE' 'config.yaml deja migre' }
} elseif (-not $configFile) { Say 'SAUTE' 'aucune configuration du poste' }

# --- 4. Autres fournisseurs : .agenticos vers .izy-os ---------------------------------------------------------------
foreach ($dir in $providerDirs) {
    $old = Join-Path $dir '.agenticos'
    if (-not (Test-Path -LiteralPath $old) -or (Test-Path -LiteralPath (Join-Path $dir '.izy-os'))) { continue }
    if ($PSCmdlet.ShouldProcess($old, 'renommer en .izy-os')) {
        if (Test-Path -LiteralPath (Join-Path $dir '.git')) {
            & git -C $dir mv .agenticos .izy-os
            if ($LASTEXITCODE -ne 0) { Fail "git mv a echoue dans $dir" }
            Done "$dir : git mv .agenticos .izy-os (commit a faire)"
        } else {
            Rename-Item -LiteralPath $old -NewName '.izy-os'
            Done "$dir : .agenticos renomme"
        }
    }
}

# --- 5. Runs hors du depot -------------------------------------------------------------------------------------------
if (Test-Path -LiteralPath $sourceRuns -PathType Container) {
    if (-not (Test-Path -LiteralPath $RunsTarget)) {
        if ($PSCmdlet.ShouldProcess($sourceRuns, "deplacer vers $RunsTarget")) {
            New-Item -ItemType Directory -Force -Path (Split-Path -Parent $RunsTarget) | Out-Null
            Move-Item -LiteralPath $sourceRuns -Destination $RunsTarget
            Done "runs deplaces vers $RunsTarget"
        }
    } else {
        $moved = 0
        foreach ($run in Get-ChildItem -LiteralPath $sourceRuns -Force) {
            $target = Join-Path $RunsTarget $run.Name
            if (Test-Path -LiteralPath $target) { Fail "run present des deux cotes : $($run.Name)" }
            if ($PSCmdlet.ShouldProcess($run.FullName, "deplacer vers $RunsTarget")) { Move-Item -LiteralPath $run.FullName -Destination $target; $moved++ }
        }
        # Dossier vide seulement : rien n'est efface qui n'ait ete deplace.
        if (@(Get-ChildItem -LiteralPath $sourceRuns -Force).Count -eq 0 -and $PSCmdlet.ShouldProcess($sourceRuns, 'retirer le dossier vide')) {
            Remove-Item -LiteralPath $sourceRuns -Force
        }
        Done "$moved run(s) rejoint(s) $RunsTarget"
    }
} else { Say 'SAUTE' 'runs deja hors du depot' }

# --- 6. Shim npm ------------------------------------------------------------------------------------------------------
foreach ($name in @('agenticos', 'agenticos.cmd', 'agenticos.ps1')) {
    $old = Join-Path $NpmDir $name
    if (-not (Test-Path -LiteralPath $old -PathType Leaf)) { continue }
    $new = Join-Path $NpmDir ($name -replace '^agenticos', 'izy-os')
    if ($PSCmdlet.ShouldProcess($old, "remplacer par $new")) {
        $content = [System.IO.File]::ReadAllText($old).Replace('agenticos', 'izy-os')
        [System.IO.File]::WriteAllText($new, $content, (New-Object System.Text.UTF8Encoding($false)))
        Remove-Item -LiteralPath $old -Force
    }
}
if (Test-Path -LiteralPath $oldLink) {
    # Le lien seul (verifie au controle 0) : Directory.Delete sans recursion retire la jonction et laisse le depot intact.
    if ($PSCmdlet.ShouldProcess($oldLink, 'retirer le lien')) { [System.IO.Directory]::Delete($oldLink, $false) }
}
if (-not (Test-Path -LiteralPath $newLink) -and (Test-Path -LiteralPath (Join-Path $NpmDir 'izy-os.cmd'))) {
    if ($PSCmdlet.ShouldProcess($newLink, "jonction vers $Root")) {
        New-Item -ItemType Junction -Path $newLink -Target $Root | Out-Null
        Done 'shim npm izy-os pose'
    }
}

# --- 7. Verrous de l'ancien nom --------------------------------------------------------------------------------------
if (Test-Path -LiteralPath $LegacyLockDir) {
    if ($PSCmdlet.ShouldProcess($LegacyLockDir, 'retirer')) { Remove-Item -LiteralPath $LegacyLockDir -Recurse -Force; Done 'anciens verrous retires' }
}

# --- 8. Taches recreees dans \izy-os\ --------------------------------------------------------------------------------
if (-not $SkipTasks) {
    $kept = @{}
    foreach ($task in $saved) {
        if ($kept.ContainsKey($task.Name)) {
            # Meme nom dans les deux anciens dossiers : celui de \AgenticOS\ (lu d'abord) reste, l'autre est un doublon (D484).
            Done "doublon $($task.Folder)$($task.Name) supprime"
            continue
        }
        $kept[$task.Name] = $true
        if (-not (Test-Path -LiteralPath $task.File)) { continue }
        $xml = [System.IO.File]::ReadAllText($task.File).Replace('AgenticOS : agenticos run', 'iZy OS : izy-os run').Replace('AgenticOS :', 'iZy OS :')
        if ($PSCmdlet.ShouldProcess("$NewFolder$($task.Name)", 'recreer')) {
            Register-ScheduledTask -Xml $xml -TaskPath $NewFolder -TaskName $task.Name -Force | Out-Null
            if ($task.Enabled) { Enable-ScheduledTask -TaskPath $NewFolder -TaskName $task.Name | Out-Null }
            else { Disable-ScheduledTask -TaskPath $NewFolder -TaskName $task.Name | Out-Null }
        }
    }
    foreach ($task in $saved) {
        if ($PSCmdlet.ShouldProcess("$($task.Folder)$($task.Name)", 'retirer l''ancienne tache')) {
            Unregister-ScheduledTask -TaskPath $task.Folder -TaskName $task.Name -Confirm:$false -ErrorAction SilentlyContinue
        }
    }
    $service = New-Object -ComObject 'Schedule.Service'
    $service.Connect()
    foreach ($folder in $OldFolders) {
        try {
            $current = $service.GetFolder($folder)
            if ($current.GetTasks(1).Count -eq 0 -and $PSCmdlet.ShouldProcess($folder, 'retirer le dossier vide')) { $service.GetFolder('\').DeleteFolder($folder.Trim('\'), 0) }
        } catch { }
    }
    Done ("{0} taches dans {1}" -f $kept.Count, $NewFolder)
}

# --- 9. Serveur ------------------------------------------------------------------------------------------------------
if (-not $SkipServer) {
    if ($PSCmdlet.ShouldProcess("$NewFolder" + 'serveur', 'demarrer')) {
        Start-ScheduledTask -TaskPath $NewFolder -TaskName 'serveur'
        Done 'serveur relance par sa tache'
    }
}
Say 'FIN' $(if ($DryRun) { 'apercu termine, rien n''a ete touche' } else { 'migration terminee' })
exit 0
