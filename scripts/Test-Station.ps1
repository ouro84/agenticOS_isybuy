<#
.SYNOPSIS
Diagnostic du poste iZy OS (#223, ADR-0063) : controle chaque prerequis et rend un objet JSON sur la sortie standard.

.DESCRIPTION
Lecture seule : le script ne modifie rien (ni fichier, ni tache, ni configuration). Chaque ecart porte un code de
correction stable et, s'il y a lieu, la commande PowerShell exacte, que la session Claude Code lance apres accord,
avant de relancer le diagnostic. La table des codes est dans docs/guide (chapitre "Installer et mettre a jour").

Deux etages (D460). Cet etage, en Windows PowerShell 5.1 sans module, fait les controles qui n'exigent pas Node :
app desktop, node, npm, git, dossier, clone, node-modules, npm-link, tache-serveur. Des que Node 24 et node_modules
existent, il appelle "node src\cli.ts diagnostic --json" (configuration, build, fournisseurs, valeurs de poste,
registre, taches, serveur, claude, login) et fusionne. Puis il appelle le diagnostic de chaque fournisseur charge,
<fournisseur>\.izy-os\Test-Station.ps1 (D464), et prefixe ses ids par le nom du fournisseur.

Aucun secret n'est lu (D470). Le fichier reste en ASCII : un .ps1 sans BOM est lu en ANSI par PowerShell 5.1, et
la sortie JSON est en ASCII pur (accents en \uXXXX), lisible quelle que soit la page de code de la console.

Format (1) : { format, outil, contexte { racine, commit, appDesktop, port, scheduleFolder }, controles [ { id,
etat (ok|ecart|avertissement|ignore), gravite (bloquant|facultatif), constat, correction { code, mode
(commande|terminal|info), commande, dossier } } ], resume }.

Codes de sortie : 0 sans ecart bloquant, 1 avec au moins un ecart bloquant, 2 si le diagnostic n'a pas pu se faire.

Variable reservee aux tests : IZY_OS_DIAG_APP force le contexte de l'app desktop ("non", ou un nom de paquet
de la forme Claude_<version>_<archi>__<editeur>).

.PARAMETER Root
Racine du clone iZy OS (defaut : le dossier parent de scripts\).

.EXAMPLE
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\Test-Station.ps1
#>
[CmdletBinding()]
param(
    [string]$Root
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$FORMAT = 1
$CONSTAT_MAX = 1200
$NODE_STAGE_TIMEOUT_S = 180
$PROVIDER_TIMEOUT_S = 300
$WINGET_ACCEPT = '--accept-package-agreements --accept-source-agreements'

$controls = New-Object System.Collections.ArrayList
$context = [ordered]@{ racine = $null; commit = $null; appDesktop = $false; port = $null; scheduleFolder = $null }

function Limit-Text {
    param([string]$Text)
    if ($null -eq $Text) { return '' }
    $clean = ($Text -replace '[\x00-\x08\x0b\x0c\x0e-\x1f]', ' ').Trim()
    if ($clean.Length -gt $CONSTAT_MAX) { return $clean.Substring(0, $CONSTAT_MAX - 3) + '...' }
    return $clean
}

function Add-Control {
    param(
        [string]$Id, [string]$Etat, [string]$Gravite, [string]$Constat,
        [string]$Code, [string]$Mode, [string]$Commande, [string]$Dossier
    )
    $entry = [ordered]@{ id = $Id; etat = $Etat; gravite = $Gravite; constat = (Limit-Text $Constat) }
    if ($Code) {
        $fix = [ordered]@{ code = $Code; mode = $Mode }
        if ($Commande) { $fix.commande = $Commande }
        if ($Dossier) { $fix.dossier = $Dossier }
        $entry.correction = $fix
    }
    [void]$controls.Add($entry)
}

# Chaine PowerShell entre apostrophes : rien n'y est developpe. PowerShell lit aussi U+2018 a U+201B comme des
# apostrophes : elles sont doublees comme l'apostrophe ASCII, sinon un nom de dossier fermerait la chaine.
$QUOTES = "['" + [char]0x2018 + [char]0x2019 + [char]0x201A + [char]0x201B + "]"
function Format-PsQuote {
    param([string]$Text)
    return "'" + ($Text -replace $QUOTES, '$0$0') + "'"
}

# JSON en ASCII pur : tout caractere hors ASCII devient \uXXXX.
function ConvertTo-AsciiJson {
    param($Value)
    $json = ConvertTo-Json -InputObject $Value -Depth 10 -Compress
    $builder = New-Object System.Text.StringBuilder
    foreach ($char in $json.ToCharArray()) {
        $code = [int]$char
        if ($code -gt 126) { [void]$builder.AppendFormat('\u{0:x4}', $code) } else { [void]$builder.Append($char) }
    }
    return $builder.ToString()
}

function Get-Prop {
    param($Object, [string]$Name)
    if ($null -eq $Object) { return $null }
    $property = $Object.PSObject.Properties[$Name]
    if ($null -eq $property) { return $null }
    return $property.Value
}

# Argument de ligne de commande Windows : guillemets si besoin (un chemin ne contient jamais de guillemet).
function Format-Arg {
    param([string]$Text)
    if ($Text -eq '') { return '""' }
    if ($Text -match '[\s"]') { return '"' + ($Text -replace '"', '\"') + '"' }
    return $Text
}

$taskkill = Join-Path $env:SystemRoot 'System32\taskkill.exe'
function Stop-Tree {
    param($Process)
    try {
        $kill = New-Object System.Diagnostics.ProcessStartInfo
        $kill.FileName = $taskkill
        $kill.Arguments = '/T /F /PID ' + $Process.Id
        $kill.UseShellExecute = $false
        $kill.CreateNoWindow = $true
        $killer = [System.Diagnostics.Process]::Start($kill)
        [void]$killer.WaitForExit(15000)
    } catch { }
    try { if (-not $Process.HasExited) { $Process.Kill() } } catch { }
}

# Lance un programme, capture ses sorties, le tue au-dela du delai. Ne leve jamais.
function Invoke-Captured {
    param([string]$File, [string[]]$Arguments, [int]$TimeoutSeconds = 60, [string]$WorkingDirectory)
    $result = @{ code = $null; out = ''; err = ''; timedOut = $false; failed = $null }
    try {
        $info = New-Object System.Diagnostics.ProcessStartInfo
        $info.FileName = $File
        $info.Arguments = (@($Arguments) | ForEach-Object { Format-Arg $_ }) -join ' '
        $info.UseShellExecute = $false
        $info.RedirectStandardOutput = $true
        $info.RedirectStandardError = $true
        $info.RedirectStandardInput = $true
        $info.CreateNoWindow = $true
        if ($WorkingDirectory) { $info.WorkingDirectory = $WorkingDirectory }
        $process = [System.Diagnostics.Process]::Start($info)
        $process.StandardInput.Close()
        $outTask = $process.StandardOutput.ReadToEndAsync()
        $errTask = $process.StandardError.ReadToEndAsync()
        if (-not $process.WaitForExit($TimeoutSeconds * 1000)) {
            # Toute l'arborescence : un petit-enfant (python, claude) survivrait sinon au delai.
            Stop-Tree $process
            $result.timedOut = $true
            return $result
        }
        $process.WaitForExit()
        $result.code = $process.ExitCode
        # Un petit-enfant qui garde la sortie ouverte ne bloque pas le diagnostic : lecture bornee a 10 s.
        if (-not $outTask.Wait(10000) -or -not $errTask.Wait(10000)) {
            Stop-Tree $process
            $result.timedOut = $true
            return $result
        }
        $result.out = $outTask.Result
        $result.err = $errTask.Result
    } catch {
        $result.failed = $_.Exception.Message
    }
    return $result
}

function Get-FirstLine {
    param([string]$Text)
    if ($null -eq $Text) { return '' }
    foreach ($line in ($Text -split "`r?`n")) { if ($line.Trim() -ne '') { return $line.Trim() } }
    return ''
}

function Get-LastLine {
    param([string]$Text)
    if ($null -eq $Text) { return '' }
    $lines = @($Text -split "`r?`n" | Where-Object { $_.Trim() -ne '' })
    if ($lines.Count -eq 0) { return '' }
    return $lines[$lines.Count - 1].Trim()
}

function Test-Under {
    param([string]$Path, [string]$Parent)
    if ([string]::IsNullOrWhiteSpace($Parent)) { return $false }
    $p = $Parent.TrimEnd('\')
    return ($Path.TrimEnd('\') -ieq $p) -or $Path.StartsWith($p + '\', [System.StringComparison]::OrdinalIgnoreCase)
}

$hasWinget = $null -ne (Get-Command winget -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1)

# Correction par winget ; sans winget, la session explique comment l'obtenir.
function Add-WingetControl {
    param([string]$Id, [string]$Constat, [string]$Code, [string]$Verb, [string]$Package)
    if ($hasWinget) {
        Add-Control $Id 'ecart' 'bloquant' $Constat $Code 'commande' "winget $Verb --id $Package -e --source winget $WINGET_ACCEPT"
    } else {
        Add-Control $Id 'ecart' 'bloquant' ($Constat + ' ; winget est absent (App Installer du Microsoft Store)') $Code 'info'
    }
}

# --- Racine ------------------------------------------------------------------------------------------

try {
    if ([string]::IsNullOrWhiteSpace($Root)) { $Root = Split-Path -Parent $PSScriptRoot }
    if (-not (Test-Path -LiteralPath $Root -PathType Container)) { throw "racine introuvable : $Root" }
    $Root = (Resolve-Path -LiteralPath $Root).ProviderPath.TrimEnd('\')
} catch {
    [Console]::Out.WriteLine((ConvertTo-AsciiJson ([ordered]@{ format = $FORMAT; outil = 'izy-os'; erreur = (Limit-Text $_.Exception.Message) })))
    exit 2
}
$context.racine = $Root

# Toute erreur imprevue : JSON avec ce qui a ete controle, code 2 (jamais 1, qui veut dire ecart bloquant).
trap {
    $partial = [ordered]@{ format = $FORMAT; outil = 'izy-os'; erreur = (Limit-Text ('diagnostic interrompu : ' + $_.Exception.Message)); contexte = $context; controles = $controls }
    [Console]::Out.WriteLine((ConvertTo-AsciiJson $partial))
    exit 2
}

# --- app-desktop : lance depuis l'onglet Code de l'app (paquet MSIX, ADR-0020, D463) -----------------------

function Get-AppPackage {
    $forced = $env:IZY_OS_DIAG_APP
    if ($forced) {
        if ($forced -ieq 'non') { return $null }
        if ($forced -match '^Claude_[A-Za-z0-9._]+__[a-z0-9]+$') { return $forced }
        return $null
    }
    # GetCurrentPackageFullName rend "pas de paquet" dans ce shell : seule la chaine des parents dit la verite.
    $id = $PID
    for ($i = 0; $i -lt 16; $i++) {
        $process = Get-CimInstance Win32_Process -Filter "ProcessId=$id" -Property ExecutablePath, ParentProcessId -ErrorAction SilentlyContinue
        if ($null -eq $process) { break }
        $exe = "$($process.ExecutablePath)"
        if ($exe -match '\\WindowsApps\\(Claude_[^\\]+__[a-z0-9]+)\\') { return $Matches[1] }
        $parent = [int]$process.ParentProcessId
        if ($parent -eq 0 -or $parent -eq $id) { break }
        $id = $parent
    }
    return $null
}

$appPackage = $null
try { $appPackage = Get-AppPackage } catch { $appPackage = $null }
$virtualRoaming = $null
$virtualClaude = $false
$virtualLink = $false
if ($null -ne $appPackage) {
    $context.appDesktop = $true
    $family = 'Claude_' + ($appPackage -split '__')[-1]
    $virtualRoaming = Join-Path $env:LOCALAPPDATA "Packages\$family\LocalCache\Roaming"
    $virtualClaude = Test-Path -LiteralPath (Join-Path $virtualRoaming 'npm\node_modules\@anthropic-ai\claude-code\bin\claude.exe') -PathType Leaf
    $virtualLink = Test-Path -LiteralPath (Join-Path $virtualRoaming 'npm\izy-os.cmd') -PathType Leaf
    $copies = @()
    if ($virtualClaude) { $copies += 'claude.exe (npm global)' }
    if ($virtualLink) { $copies += 'izy-os.cmd (npm link)' }
    $listed = if ($copies.Count -gt 0) { ' ; copies virtuelles presentes : ' + ($copies -join ', ') } else { '' }
    Add-Control 'app-desktop' 'avertissement' 'facultatif' ("lance depuis l'app desktop Claude (paquet MSIX) : ce qui s'ecrit ici sous AppData va dans un dossier virtuel que le serveur ne voit pas" + $listed) 'app-desktop' 'info'
} else {
    Add-Control 'app-desktop' 'ok' 'facultatif' "hors de l'app desktop"
}

# --- node, npm ---------------------------------------------------------------------------------------

$node = $null
$command = Get-Command node -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
$defaultNode = Join-Path $env:ProgramFiles 'nodejs\node.exe'
if ($null -eq $command) {
    if (Test-Path -LiteralPath $defaultNode -PathType Leaf) {
        Add-Control 'node' 'ecart' 'bloquant' "node est installe ($defaultNode) mais absent du PATH de cette session" 'relancer-session' 'info'
    } else {
        Add-WingetControl 'node' 'node introuvable' 'installer-node' 'install' 'OpenJS.NodeJS.LTS'
    }
} elseif ($command.Source -notmatch '\.exe$') {
    Add-Control 'node' 'ecart' 'bloquant' "node doit etre un .exe (trouve : $($command.Source))" 'installer-node' 'info'
} else {
    $version = Invoke-Captured $command.Source @('-v') 30
    $text = Get-FirstLine $version.out
    if ($text -notmatch '^v(\d+)\.') {
        Add-Control 'node' 'ecart' 'bloquant' "version de node illisible ($($command.Source))" 'installer-node' 'info'
    } elseif ([int]$Matches[1] -lt 24) {
        Add-WingetControl 'node' "node 24 ou plus requis (trouve : $text)" 'mettre-a-jour-node' 'upgrade' 'OpenJS.NodeJS.LTS'
    } else {
        $node = $command.Source
        Add-Control 'node' 'ok' 'bloquant' "node $text ($node)"
    }
}

if ($null -eq $node) {
    Add-Control 'npm' 'ignore' 'bloquant' 'node absent ou trop ancien'
} elseif (Test-Path -LiteralPath (Join-Path (Split-Path -Parent $node) 'npm.cmd') -PathType Leaf) {
    Add-Control 'npm' 'ok' 'bloquant' 'npm.cmd a cote de node.exe'
} else {
    Add-Control 'npm' 'ecart' 'bloquant' 'npm.cmd absent a cote de node.exe' 'reinstaller-node' 'info'
}

# --- git -----------------------------------------------------------------------------------------------

$git = $null
$command = Get-Command git -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
if ($null -eq $command) {
    if (Test-Path -LiteralPath (Join-Path $env:ProgramFiles 'Git\cmd\git.exe') -PathType Leaf) {
        Add-Control 'git' 'ecart' 'bloquant' 'git est installe mais absent du PATH de cette session' 'relancer-session' 'info'
    } else {
        Add-WingetControl 'git' 'git introuvable' 'installer-git' 'install' 'Git.Git'
    }
} else {
    $git = $command.Source
    Add-Control 'git' 'ok' 'bloquant' ("git " + ((Get-FirstLine (Invoke-Captured $git @('--version') 30).out) -replace '^git version ', ''))
}

# --- dossier : hors OneDrive (D415, piege OneDrive) ----------------------------------------------------

$nodeModules = Join-Path $Root 'node_modules'
$oneDrive = $null
foreach ($name in @('OneDrive', 'OneDriveCommercial', 'OneDriveConsumer')) {
    $value = [Environment]::GetEnvironmentVariable($name)
    if ($value -and (Test-Under $Root $value)) { $oneDrive = $value; break }
}
if ($null -eq $oneDrive) {
    Add-Control 'dossier' 'ok' 'bloquant' 'installation hors OneDrive'
} else {
    $link = $null
    if (Test-Path -LiteralPath $nodeModules) { $link = (Get-Item -LiteralPath $nodeModules -Force).LinkType }
    if ($link -eq 'Junction' -or $link -eq 'SymbolicLink') {
        Add-Control 'dossier' 'avertissement' 'facultatif' 'installation dans OneDrive, node_modules en jonction hors OneDrive' 'deplacer-hors-onedrive' 'info'
    } else {
        Add-Control 'dossier' 'ecart' 'bloquant' "installation dans OneDrive ($oneDrive) : un npm ci y bloque la synchro" 'deplacer-hors-onedrive' 'info'
    }
}

# --- clone ---------------------------------------------------------------------------------------------

$isClone = Test-Path -LiteralPath (Join-Path $Root '.git')
$hasPackage = Test-Path -LiteralPath (Join-Path $Root 'package.json') -PathType Leaf
if (-not $isClone -or -not $hasPackage) {
    Add-Control 'clone' 'ecart' 'bloquant' 'la racine n''est pas un clone d''iZy OS (.git ou package.json absent)' 'cloner-izy-os' 'info'
} elseif ($null -eq $git) {
    Add-Control 'clone' 'ignore' 'bloquant' 'git absent : clone non verifie'
} else {
    $head = Invoke-Captured $git @('-C', $Root, 'rev-parse', 'HEAD') 30
    $sha = Get-FirstLine $head.out
    if ($sha -match '^[0-9a-f]{40}$') { $context.commit = $sha }
    $status = Invoke-Captured $git @('--no-optional-locks', '-C', $Root, 'status', '--porcelain') 60
    if ($status.code -ne 0) {
        Add-Control 'clone' 'avertissement' 'facultatif' ('git status en echec : ' + (Get-FirstLine $status.err)) 'relancer-diagnostic' 'info'
    } else {
        $changed = @($status.out -split "`r?`n" | Where-Object { $_.Trim() -ne '' }).Count
        if ($changed -gt 0) {
            Add-Control 'clone' 'avertissement' 'facultatif' "$changed fichier(s) modifie(s) ou ajoute(s) localement : une mise a jour s'arrete pour demander" 'modifications-locales' 'info'
        } else {
            Add-Control 'clone' 'ok' 'bloquant' 'clone propre'
        }
    }
}

# --- node-modules : npm ci fait apres le dernier package-lock.json ------------------------------------

$hiddenLock = Join-Path $nodeModules '.package-lock.json'
$lock = Join-Path $Root 'package-lock.json'
$modulesReady = $false
# npm ci par le script qui garde une jonction node_modules intacte (#50, D508).
$npmCi = 'powershell -NoProfile -ExecutionPolicy Bypass -File ' + (Format-PsQuote (Join-Path $Root 'scripts\Install-Dependencies.ps1'))
if (-not $hasPackage) {
    Add-Control 'node-modules' 'ignore' 'bloquant' 'package.json absent'
} elseif (-not (Test-Path -LiteralPath $hiddenLock -PathType Leaf)) {
    Add-Control 'node-modules' 'ecart' 'bloquant' 'dependances non installees (node_modules\.package-lock.json absent)' 'lancer-npm-ci' 'commande' $npmCi $Root
} elseif ((Test-Path -LiteralPath $lock -PathType Leaf) -and ((Get-Item -LiteralPath $lock).LastWriteTimeUtc -gt (Get-Item -LiteralPath $hiddenLock).LastWriteTimeUtc)) {
    Add-Control 'node-modules' 'ecart' 'bloquant' 'package-lock.json plus recent que la derniere installation des dependances' 'lancer-npm-ci' 'commande' $npmCi $Root
} else {
    $modulesReady = $true
    Add-Control 'node-modules' 'ok' 'bloquant' 'dependances installees'
}

# --- npm-link : commande izy-os dans le PATH (facultatif : la procedure appelle src\cli.ts) ----------

$linkMode = if ($null -ne $appPackage) { 'terminal' } else { 'commande' }
if ($null -eq $node) {
    Add-Control 'npm-link' 'ignore' 'facultatif' 'node absent ou trop ancien'
} else {
    $linkDir = Join-Path $env:APPDATA 'npm\node_modules\izy-os'
    $target = $null
    if (Test-Path -LiteralPath $linkDir) {
        $item = Get-Item -LiteralPath $linkDir -Force
        if ($item.LinkType) { $target = (@($item.Target) | Select-Object -First 1) }
    }
    if (-not (Test-Path -LiteralPath (Join-Path $env:APPDATA 'npm\izy-os.cmd') -PathType Leaf) -or $null -eq $target) {
        Add-Control 'npm-link' 'avertissement' 'facultatif' 'commande izy-os absente du PATH (npm link non fait)' 'lancer-npm-link' $linkMode 'npm.cmd link' $Root
    } elseif (-not ("$target".TrimEnd('\') -ieq $Root)) {
        Add-Control 'npm-link' 'avertissement' 'facultatif' "la commande izy-os pointe vers une autre copie : $target" 'lancer-npm-link' $linkMode 'npm.cmd link' $Root
    } elseif ($virtualLink) {
        Add-Control 'npm-link' 'avertissement' 'facultatif' "npm link vu depuis l'app desktop : peut-etre la seule copie virtuelle" 'lancer-npm-link' 'terminal' 'npm.cmd link' $Root
    } else {
        Add-Control 'npm-link' 'ok' 'facultatif' 'commande izy-os liee a ce clone'
    }
}

# --- tache-serveur : Install-StartupTask.ps1 -Verify ----------------------------------------------------

$installer = Join-Path $Root 'scripts\Install-StartupTask.ps1'
$powershell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
if ($null -eq $node -or -not (Test-Path -LiteralPath $installer -PathType Leaf)) {
    Add-Control 'tache-serveur' 'ignore' 'bloquant' 'node ou scripts\Install-StartupTask.ps1 manquant'
} else {
    $verify = Invoke-Captured $powershell @('-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', $installer, '-Verify') 120 $Root
    $install = 'powershell -NoProfile -ExecutionPolicy Bypass -File ' + (Format-PsQuote $installer)
    if ($verify.code -eq 0) {
        Add-Control 'tache-serveur' 'ok' 'bloquant' (Get-LastLine $verify.out)
    } else {
        $why = if ($verify.timedOut) { 'pas de reponse en 120 s' } else { Get-LastLine ($verify.out + "`n" + $verify.err) }
        Add-Control 'tache-serveur' 'ecart' 'bloquant' "tache serveur absente ou non conforme : $why" 'installer-tache-serveur' 'commande' $install $Root
    }
}

# --- etage Node : node src\cli.ts diagnostic --json ----------------------------------------------------

$providers = @()
$cli = Join-Path $Root 'src\cli.ts'
if ($null -eq $node -or -not $modulesReady -or -not (Test-Path -LiteralPath $cli -PathType Leaf)) {
    Add-Control 'etage-node' 'ignore' 'bloquant' 'node 24, node_modules ou src\cli.ts manquant : configuration, build, fournisseurs, serveur, claude et login non verifies'
} else {
    $arguments = @($cli, 'diagnostic', '--json')
    if ($null -ne $appPackage) { $arguments += '--app-desktop' }
    if ($virtualClaude) { $arguments += '--copie-virtuelle-claude' }
    $stage = Invoke-Captured $node $arguments $NODE_STAGE_TIMEOUT_S $Root
    $parsed = $null
    if (-not $stage.timedOut -and $null -eq $stage.failed -and ($stage.code -eq 0 -or $stage.code -eq 1)) {
        try { $parsed = ConvertFrom-Json $stage.out } catch { $parsed = $null }
    }
    if ($null -eq $parsed -or (Get-Prop $parsed 'format') -ne $FORMAT) {
        $why = if ($stage.timedOut) { "pas de reponse en $NODE_STAGE_TIMEOUT_S s" } elseif ($stage.failed) { $stage.failed } else { 'code ' + $stage.code + ' : ' + (Get-LastLine $stage.err) }
        Add-Control 'etage-node' 'ecart' 'bloquant' "diagnostic Node illisible ($why)" 'relancer-diagnostic' 'info'
    } else {
        $nodeContext = Get-Prop $parsed 'contexte'
        $context.port = Get-Prop $nodeContext 'port'
        $context.scheduleFolder = Get-Prop $nodeContext 'scheduleFolder'
        $providers = @(Get-Prop $nodeContext 'fournisseurs' | Where-Object { $null -ne $_ })
        foreach ($entry in @(Get-Prop $parsed 'controles')) {
            if ($null -eq $entry) { continue }
            $fix = Get-Prop $entry 'correction'
            Add-Control (Get-Prop $entry 'id') (Get-Prop $entry 'etat') (Get-Prop $entry 'gravite') (Get-Prop $entry 'constat') `
                (Get-Prop $fix 'code') (Get-Prop $fix 'mode') (Get-Prop $fix 'commande') (Get-Prop $fix 'dossier')
        }
    }
}

# --- fournisseurs : <dossier>\.izy-os\Test-Station.ps1 (D464) ----------------------------------------

$ID_PATTERN = '^[A-Za-z0-9][A-Za-z0-9:._#-]{0,63}$'
$CODE_PATTERN = '^[a-z0-9][a-z0-9-]{0,63}$'
$STATES = @('ok', 'ecart', 'avertissement', 'ignore')
$GRAVITIES = @('bloquant', 'facultatif')
$MODES = @('commande', 'terminal', 'info')

foreach ($provider in $providers) {
    $name = "$(Get-Prop $provider 'nom')"
    $dir = "$(Get-Prop $provider 'dossier')"
    if ($name -cnotmatch '^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$' -or -not (Test-Path -LiteralPath $dir -PathType Container)) {
        # Un nom hors de cette forme ne peut pas prefixer des ids : ses controles ne sont pas lances, et le diagnostic le dit.
        Add-Control 'fournisseur-non-diagnostique' 'avertissement' 'facultatif' "fournisseur non diagnostique (nom hors forme ou dossier introuvable) : $name" 'procedure-fournisseur-absente' 'info'
        continue
    }
    $diagScript = Join-Path $dir '.izy-os\Test-Station.ps1'
    $procedure = Join-Path $dir '.izy-os\INSTALL.md'
    if (-not (Test-Path -LiteralPath $diagScript -PathType Leaf)) {
        Add-Control "${name}:procedure" 'avertissement' 'facultatif' "$name ne livre pas de diagnostic (.izy-os\Test-Station.ps1)" 'procedure-fournisseur-absente' 'info'
        continue
    }
    if (-not (Test-Path -LiteralPath $procedure -PathType Leaf)) {
        Add-Control "${name}:procedure" 'avertissement' 'facultatif' "$name ne livre pas de procedure (.izy-os\INSTALL.md)" 'procedure-fournisseur-absente' 'info'
    } else {
        Add-Control "${name}:procedure" 'ok' 'facultatif' "$name livre .izy-os\INSTALL.md et .izy-os\Test-Station.ps1"
    }
    $arguments = @('-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', $diagScript, '-IzyOs', $Root)
    if ($null -ne $appPackage) { $arguments += '-AppDesktop' }
    $run = Invoke-Captured $powershell $arguments $PROVIDER_TIMEOUT_S $dir
    $parsed = $null
    if (-not $run.timedOut -and $null -eq $run.failed -and ($run.code -eq 0 -or $run.code -eq 1)) {
        try { $parsed = ConvertFrom-Json $run.out } catch { $parsed = $null }
    }
    if ($null -eq $parsed -or (Get-Prop $parsed 'format') -ne $FORMAT) {
        $why = if ($run.timedOut) { "pas de reponse en $PROVIDER_TIMEOUT_S s" } elseif ($run.failed) { $run.failed } else { 'code ' + $run.code + ' : ' + (Get-LastLine $run.err) }
        Add-Control "${name}:diagnostic" 'ecart' 'bloquant' "diagnostic de $name illisible ($why)" 'diagnostic-fournisseur-illisible' 'info'
        continue
    }
    $rejected = 0
    foreach ($entry in @(Get-Prop $parsed 'controles')) {
        if ($null -eq $entry) { continue }
        $id = "$(Get-Prop $entry 'id')"; $etat = "$(Get-Prop $entry 'etat')"; $gravite = "$(Get-Prop $entry 'gravite')"
        $fix = Get-Prop $entry 'correction'
        $code = "$(Get-Prop $fix 'code')"; $mode = "$(Get-Prop $fix 'mode')"
        $valid = ($id -cmatch $ID_PATTERN) -and ($STATES -ccontains $etat) -and ($GRAVITIES -ccontains $gravite) -and
            ($null -eq $fix -or (($code -cmatch $CODE_PATTERN) -and ($MODES -ccontains $mode)))
        if (-not $valid) { $rejected++; continue }
        $commande = "$(Get-Prop $fix 'commande')"; $dossier = "$(Get-Prop $fix 'dossier')"
        if ($commande.Length -gt 2000 -or $dossier.Length -gt 1024) { $rejected++; continue }
        Add-Control "${name}:$id" $etat $gravite "$(Get-Prop $entry 'constat')" $code $mode $commande $dossier
    }
    if ($rejected -gt 0) {
        Add-Control "${name}:diagnostic" 'ecart' 'facultatif' "$rejected controle(s) de $name hors format ignore(s)" 'diagnostic-fournisseur-illisible' 'info'
    }
}

# --- jeton-oauth : variable utilisateur CLAUDE_CODE_OAUTH_TOKEN, vue par son seul nom (ADR-0020, D470) ---------

$userVariables = @()
try { $userVariables = @((Get-Item -LiteralPath 'HKCU:\Environment').GetValueNames()) } catch { $userVariables = @() }
if ($userVariables -contains 'CLAUDE_CODE_OAUTH_TOKEN') {
    Add-Control 'jeton-oauth' 'avertissement' 'facultatif' 'la variable utilisateur CLAUDE_CODE_OAUTH_TOKEN est posee : elle ne porte ni connecteurs ni plugins' 'retirer-jeton-oauth' 'info'
} else {
    Add-Control 'jeton-oauth' 'ok' 'facultatif' 'variable utilisateur CLAUDE_CODE_OAUTH_TOKEN absente'
}

# --- resultat ------------------------------------------------------------------------------------------

# Ids uniques dans la liste fusionnee : un id deja vu recoit #2, #3...
$seen = @{}
foreach ($entry in $controls) {
    $key = $entry.id
    if ($seen.ContainsKey($key)) { $seen[$key]++; $entry.id = $key + '#' + $seen[$key] } else { $seen[$key] = 1 }
}

$summary = [ordered]@{ ok = 0; ecart = 0; avertissement = 0; ignore = 0; bloquants = 0 }
foreach ($entry in $controls) {
    if ($summary.Contains($entry.etat)) { $summary[$entry.etat]++ }
    if ($entry.etat -eq 'ecart' -and $entry.gravite -eq 'bloquant') { $summary.bloquants++ }
}
$result = [ordered]@{ format = $FORMAT; outil = 'izy-os'; contexte = $context; controles = $controls; resume = $summary }
[Console]::Out.WriteLine((ConvertTo-AsciiJson $result))
if ($summary.bloquants -gt 0) { exit 1 }
exit 0
