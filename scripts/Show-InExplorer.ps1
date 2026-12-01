<#
.SYNOPSIS
Affiche un fichier dans l'explorateur Windows, fichier selectionne (#40, panneau Documents d'un sujet), ou le dossier pj d'un sujet (#76).

.DESCRIPTION
Script fixe et versionne, lance par src/server/open.ts en process detache. Il ne recoit rien en argument : le chemin
vient de la variable d'environnement AGENTICOS_REVEAL_PATH, parce que le nom d'un fichier produit vient d'un meta.json
relu, donnee non fiable (ADR-0015). Le serveur a deja borne le chemin au dossier de l'action du registre ; le script
revalide quand meme comme Open-File.ps1 : chemin absolu local, pas de flux de donnees alterne, extension de la meme
liste blanche, fichier ordinaire. Fins de motif en \z (un dollar laisserait passer un saut de ligne final). Rien
d'executable ne se selectionne : une extension executable (.ps1, .exe) est refusee.

Mode dossier (#76, ADR-0044) : un chemin qui finit par \pj n'est affiche que s'il a exactement la forme
<racine>\<id>\pj, la racine des sujets venant de AGENTICOS_REVEAL_ROOT (posee par le serveur depuis sa configuration),
l'id respectant le motif des sujets, sans '..'. Le dossier pj et le dossier du sujet ne doivent etre ni une jonction ni un
lien symbolique : le test porte sur LinkType, pas sur l'attribut de point d'analyse que portent aussi les dossiers OneDrive
Files On-Demand.

Codes de sortie : 0 affiche, 2 chemin ou extension refuse, 3 fichier ou dossier introuvable, 4 echec d'affichage.

Ce fichier reste en ASCII : sans BOM, PowerShell 5.1 le lit en ANSI.
#>
[CmdletBinding()]
param()

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$localPath = '\A[A-Za-z]:\\[^\x00-\x1f<>"|?*]+\z'

$path = $env:AGENTICOS_REVEAL_PATH
if ([string]::IsNullOrEmpty($path) -or $path.Length -gt 1000) {
    [Console]::Error.WriteLine('AGENTICOS_REVEAL_PATH absent ou trop long')
    exit 2
}
if ($path -notmatch $localPath) {
    [Console]::Error.WriteLine('chemin refuse : absolu local attendu')
    exit 2
}
if ($path.IndexOf(':', 2) -ne -1) {
    [Console]::Error.WriteLine('chemin refuse : flux de donnees alterne')
    exit 2
}
# Mode dossier (#76, ADR-0044) : seul <racine des sujets>\<id>\pj, vrai dossier (ni lien ni jonction), est affiche.
if ($path -match '(?i)\\pj\z') {
    $root = $env:AGENTICOS_REVEAL_ROOT
    if ([string]::IsNullOrEmpty($root) -or $root.Length -gt 1000 -or $root -notmatch $localPath -or $root.IndexOf(':', 2) -ne -1) {
        [Console]::Error.WriteLine('dossier refuse : racine des sujets absente ou illisible')
        exit 2
    }
    $root = $root.TrimEnd('\')
    $prefix = $root + '\'
    if ($path.IndexOf('..') -ne -1 -or $root.IndexOf('..') -ne -1 -or -not $path.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase)) {
        [Console]::Error.WriteLine('dossier refuse : hors de la racine des sujets')
        exit 2
    }
    $parts = $path.Substring($prefix.Length).Split('\')
    if ($parts.Count -ne 2 -or $parts[1] -ne 'pj' -or $parts[0] -cnotmatch '\A[a-z0-9][a-z0-9-]{0,63}\z') {
        [Console]::Error.WriteLine('dossier refuse : forme <racine>\<id>\pj attendue')
        exit 2
    }
    if (-not (Test-Path -LiteralPath $path -PathType Container)) {
        [Console]::Error.WriteLine('dossier introuvable')
        exit 3
    }
    foreach ($candidate in @($path, ($prefix + $parts[0]))) {
        $linkType = (Get-Item -Force -LiteralPath $candidate).LinkType
        if ($linkType -in 'Junction', 'SymbolicLink') {
            [Console]::Error.WriteLine('dossier refuse : lien ou jonction')
            exit 2
        }
    }
    try {
        $explorer = Join-Path $env:SystemRoot 'explorer.exe'
        Start-Process -FilePath $explorer -ArgumentList "`"$path`""
    } catch {
        [Console]::Error.WriteLine("affichage impossible : $($_.Exception.Message)")
        exit 4
    }
    exit 0
}
if ($path -notmatch '(?i)\.(md|txt|json|yaml|yml|csv|html|pdf|docx|xlsx|pptx|png|jpg|jpeg)\z') {
    [Console]::Error.WriteLine('extension refusee')
    exit 2
}
if (-not (Test-Path -LiteralPath $path -PathType Leaf)) {
    [Console]::Error.WriteLine('fichier introuvable')
    exit 3
}
try {
    $explorer = Join-Path $env:SystemRoot 'explorer.exe'
    Start-Process -FilePath $explorer -ArgumentList "/select,`"$path`""
} catch {
    [Console]::Error.WriteLine("affichage impossible : $($_.Exception.Message)")
    exit 4
}
exit 0
