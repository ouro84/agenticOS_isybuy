<#
.SYNOPSIS
Lance "agenticos prune" (retention des runs, ADR-0028) pour l'action prune-runs du registre racine.

.DESCRIPTION
Lance par le runner script d'AgenticOS (agenticos run prune-runs), donc par le meme chemin que tout run (ADR-0002) :
le compte rendu du run est la sortie de "agenticos prune" (ligne STATUT, octets gagnes, echecs).
node vient de AGENTICOS_NODE, pose par le worker (le node qui fait tourner AgenticOS) : une tache planifiee n'a pas
le PATH d'une session interactive. A defaut, node est cherche dans le PATH.
Aucun argument : la configuration (%USERPROFILE%\.agenticos\config.yaml) donne les seuils.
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
& $node $cli prune
exit $LASTEXITCODE
