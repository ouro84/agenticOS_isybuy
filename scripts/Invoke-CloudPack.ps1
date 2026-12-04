<#
.SYNOPSIS
Lance "agenticos cloud paquet" (paquets des actions cloud: true, ADR-0056) pour l'action cloud-paquet du registre racine.

.DESCRIPTION
Lance par le runner script d'AgenticOS (agenticos run cloud-paquet), donc par le meme chemin que tout run (ADR-0002) :
le compte rendu du run est une ligne STATUT puis la sortie de "agenticos cloud paquet" (une ligne par action).
node vient de AGENTICOS_NODE, pose par le worker ; a defaut, node est cherche dans le PATH.
Aucun argument : la configuration (cloudDropPage) dit si le deport cloud est actif.
Fichier en ASCII : un .ps1 sans BOM est lu en ANSI par PowerShell 5.1.
#>
[CmdletBinding()]
param()

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$cli = Join-Path $root 'src\cli.ts'
if (-not (Test-Path -LiteralPath $cli -PathType Leaf)) {
    Write-Output "STATUT: PANNE - src\cli.ts introuvable sous la racine d'AgenticOS"
    exit 1
}

$node = $env:AGENTICOS_NODE
# \z et non $ : $ accepte un saut de ligne final.
if ([string]::IsNullOrEmpty($node) -or $node -notmatch '(?i)\\node\.exe\z' -or -not (Test-Path -LiteralPath $node -PathType Leaf)) {
    $command = Get-Command node -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($null -eq $command) {
        Write-Output 'STATUT: PANNE - node introuvable (ni AGENTICOS_NODE ni PATH)'
        exit 1
    }
    $node = $command.Source
}

# Une ligne de node sur l'erreur standard ne doit pas devenir une exception de PowerShell 5.1.
$ErrorActionPreference = 'Continue'
$lines = @(& $node $cli cloud paquet 2>&1 | ForEach-Object { "$_" })
$code = $LASTEXITCODE
if ($code -eq 0) {
    Write-Output 'STATUT: OK - paquets cloud a jour'
} else {
    Write-Output "STATUT: PANNE - paquet cloud non ecrit (code $code)"
}
Write-Output ''
foreach ($line in $lines) { Write-Output $line }
exit $code
