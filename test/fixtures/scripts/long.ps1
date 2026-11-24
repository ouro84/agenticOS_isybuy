# Fixture des tests : action `long` (timeout 10 s du registre). Lance un enfant PowerShell, ecrit les deux pids, puis
# attend ; seul le timeout du worker doit les arreter. Duree d'attente FIXTURE_MAX_WAIT_MS (30 s par defaut, issue #32),
# pour l'enfant comme pour le script : elle doit rester au-dela du timeout. Fichier en ASCII (lu en ANSI sans BOM).
$attente = 30000
if ($env:FIXTURE_MAX_WAIT_MS -match '^\d{1,9}\z') { $attente = [int]$env:FIXTURE_MAX_WAIT_MS }
# L'enfant lit sa duree dans l'environnement herite : aucune donnee variable dans sa ligne de commande.
$env:FIXTURE_LONG_MS = "$attente"
$enfant = Start-Process -FilePath powershell.exe -ArgumentList "-NoProfile","-Command",'Start-Sleep -Milliseconds ([int]$env:FIXTURE_LONG_MS)' -WindowStyle Hidden -PassThru
Write-Output "ENFANT:$($enfant.Id)"
Write-Output "SCRIPT:$PID"
Start-Sleep -Milliseconds $attente
