<#
.SYNOPSIS
Ouvre un document avec l'application par defaut de Windows (#29, lien source d'une question).

.DESCRIPTION
Script fixe et versionne, lance par src/server/open.ts en process detache. Il ne recoit rien en argument : le chemin
vient de la variable d'environnement AGENTICOS_OPEN_PATH, parce que le lien source d'une question est un texte non
fiable (ADR-0015). Le serveur a deja borne le chemin aux dossiers de l'action ; le script revalide quand meme :
chemin absolu, extension de la liste blanche, fichier ordinaire. Fins de motif en \z (un dollar laisserait passer
un saut de ligne final). Une extension executable (.ps1, .exe) s'executerait a l'ouverture : elle est refusee.

Codes de sortie : 0 ouvert, 2 chemin ou extension refuse, 3 fichier introuvable, 4 echec d'ouverture.

Ce fichier reste en ASCII : sans BOM, PowerShell 5.1 le lit en ANSI.
#>
[CmdletBinding()]
param()

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$path = $env:AGENTICOS_OPEN_PATH
if ([string]::IsNullOrEmpty($path) -or $path.Length -gt 1000) {
    [Console]::Error.WriteLine('AGENTICOS_OPEN_PATH absent ou trop long')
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
if ($path -notmatch '(?i)\.(md|txt|json|yaml|yml|csv|html|pdf|docx|xlsx|pptx|png|jpg|jpeg)\z') {
    [Console]::Error.WriteLine('extension refusee')
    exit 2
}
if (-not (Test-Path -LiteralPath $path -PathType Leaf)) {
    [Console]::Error.WriteLine('fichier introuvable')
    exit 3
}
try {
    Invoke-Item -LiteralPath $path
} catch {
    [Console]::Error.WriteLine("ouverture impossible : $($_.Exception.Message)")
    exit 4
}
exit 0
