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

Codes de sortie : 0 affiche, 2 chemin ou extension refuse, 3 fichier introuvable, 4 echec d'affichage.

Ce fichier reste en ASCII : sans BOM, PowerShell 5.1 le lit en ANSI.
#>
[CmdletBinding()]
param()

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$path = $env:AGENTICOS_REVEAL_PATH
if ([string]::IsNullOrEmpty($path) -or $path.Length -gt 1000) {
    [Console]::Error.WriteLine('AGENTICOS_REVEAL_PATH absent ou trop long')
    exit 2
}
if ($path -notmatch '\A[A-Za-z]:\\[^\x00-\x1f<>"|?*]+\z') {
    [Console]::Error.WriteLine('chemin refuse : absolu local attendu')
    exit 2
}
if ($path.IndexOf(':', 2) -ne -1) {
    [Console]::Error.WriteLine('chemin refuse : flux de donnees alterne')
    exit 2
}
# Mode dossier (#76, ADR-0044) : seul un dossier nomme exactement pj, vrai dossier (ni lien ni jonction), est affiche.
if ($path -match '(?i)\\pj\z') {
    if (-not (Test-Path -LiteralPath $path -PathType Container)) {
        [Console]::Error.WriteLine('dossier introuvable')
        exit 3
    }
    if (((Get-Item -LiteralPath $path -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) {
        [Console]::Error.WriteLine('dossier refuse : lien ou jonction')
        exit 2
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
