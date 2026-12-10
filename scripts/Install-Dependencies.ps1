<#
.SYNOPSIS
Installe les dependances d'iZy OS (npm ci), en gardant une jonction node_modules intacte (#50, D508).

.DESCRIPTION
Sans jonction : npm ci dans la racine. Si node_modules est une jonction (copie OneDrive dont les dependances vivent
hors OneDrive, pour ne pas bloquer la synchro), un npm ci dans la racine remplacerait la jonction par un vrai dossier.
Le script copie alors package.json et package-lock.json a cote de la cible (le dossier parent du node_modules vise) et
lance npm ci la : la jonction reste et designe les dependances neuves. Une cible qui ne s'appelle pas node_modules est
refusee : le script ne reinstalle jamais dans un dossier qu'il ne reconnait pas.

Sert la correction lancer-npm-ci du diagnostic et "izy-os mise-a-jour appliquer". Le fichier reste en ASCII : un .ps1
sans BOM est lu en ANSI par PowerShell 5.1.

Codes de sortie : 0 fait ; code de npm s'il echoue ; 2 refus (racine sans package-lock.json, cible inattendue).

.PARAMETER Root
Racine du clone iZy OS (defaut : le dossier parent de scripts\).

.PARAMETER Npm
Commande npm (defaut : npm.cmd, trouve dans le PATH). Les tests passent un faux npm.
#>
[CmdletBinding()]
param(
    [string]$Root,
    [string]$Npm = 'npm.cmd'
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

if (-not $Root) { $Root = Split-Path -Parent $PSScriptRoot }
$Root = [System.IO.Path]::GetFullPath($Root)

$package = Join-Path $Root 'package.json'
$lock = Join-Path $Root 'package-lock.json'
if (-not (Test-Path -LiteralPath $package -PathType Leaf) -or -not (Test-Path -LiteralPath $lock -PathType Leaf)) {
    Write-Output "Refus : $Root n'a pas de package.json ni de package-lock.json."
    exit 2
}

$workDir = $Root
$modules = Join-Path $Root 'node_modules'
$item = Get-Item -LiteralPath $modules -Force -ErrorAction SilentlyContinue
if ($null -ne $item -and $item.LinkType -eq 'Junction') {
    $target = @($item.Target)[0]
    if (-not $target) {
        Write-Output "Refus : la jonction $modules n'a pas de cible lisible."
        exit 2
    }
    $target = [System.IO.Path]::GetFullPath($target)
    if ((Split-Path -Leaf $target) -ne 'node_modules') {
        Write-Output "Refus : la jonction $modules vise $target, qui ne s'appelle pas node_modules. Rien n'est installe."
        exit 2
    }
    $workDir = Split-Path -Parent $target
    if (-not (Test-Path -LiteralPath $workDir -PathType Container)) {
        Write-Output "Refus : le dossier de la cible de la jonction, $workDir, n'existe pas."
        exit 2
    }
    Copy-Item -LiteralPath $package -Destination (Join-Path $workDir 'package.json') -Force
    Copy-Item -LiteralPath $lock -Destination (Join-Path $workDir 'package-lock.json') -Force
    Write-Output "node_modules est une jonction vers $target : npm ci dans $workDir, la jonction reste."
}

Push-Location -LiteralPath $workDir
try {
    & $Npm ci
    $code = $LASTEXITCODE
} finally {
    Pop-Location
}
if ($code -ne 0) {
    Write-Output "npm ci a echoue (code $code) dans $workDir."
    exit $code
}
Write-Output "Dependances installees dans $workDir."
exit 0
