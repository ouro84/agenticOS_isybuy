# Fixture des tests : actions `cinq` (run-cli) et `lent` (launcher). Sans FIXTURE_GO_DIR : dort 5 s puis ecrit "fini".
# Avec FIXTURE_GO_DIR (issue #32) : attend le fichier go-<AGENTICOS_RUN_ID> de ce dossier, ecrit par le test quand il
# veut que le run finisse, puis ecrit "fini". Plafond anti-blocage FIXTURE_MAX_WAIT_MS (60 s par defaut) : sans go a
# temps, sort en 1. Donnees par l'environnement seulement ; fichier en ASCII (lu en ANSI sans BOM).
$dossier = $env:FIXTURE_GO_DIR
if ([string]::IsNullOrEmpty($dossier)) {
    Start-Sleep 5
    Write-Output "fini"
    exit 0
}
$id = $env:AGENTICOS_RUN_ID
if ($id -notmatch '^[0-9A-Za-z._-]{1,200}\z') {
    [Console]::Error.WriteLine('AGENTICOS_RUN_ID absent ou invalide')
    exit 2
}
$plafond = 60000
if ($env:FIXTURE_MAX_WAIT_MS -match '^\d{1,9}\z') { $plafond = [int]$env:FIXTURE_MAX_WAIT_MS }
$go = Join-Path $dossier "go-$id"
$montre = [Diagnostics.Stopwatch]::StartNew()
while (-not (Test-Path -LiteralPath $go)) {
    if ($montre.ElapsedMilliseconds -gt $plafond) {
        [Console]::Error.WriteLine("go-$id absent apres $plafond ms")
        exit 1
    }
    Start-Sleep -Milliseconds 50
}
Write-Output "fini"
exit 0
