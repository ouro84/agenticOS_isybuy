# Faux script de preparation des tests (ADR-0019). -Mode choisit le scenario, -Sortie est le dossier prepare.
param([string] $Mode = 'ok', [string] $Sortie)
switch ($Mode) {
    'ok' {
        Set-Content -Path (Join-Path $Sortie '_manifeste.json') -Value '{"etat":"OK"}' -Encoding ascii
        Write-Output "extrait dans $Sortie (env $env:AGENTICOS_PREPARE_DIR)"
        exit 0
    }
    'partiel' {
        Set-Content -Path (Join-Path $Sortie '_manifeste.json') -Value '{"etat":"PARTIEL"}' -Encoding ascii
        exit 2
    }
    'echec' {
        Write-Output 'lecture du jeton'
        [Console]::Error.WriteLine('jeton refuse par Jira')
        exit 1
    }
    'sans-manifeste' {
        Set-Content -Path (Join-Path $Sortie 'autre.json') -Value '{}' -Encoding ascii
        exit 0
    }
    'fuite' {
        Write-Output 'Authorization: Bearer jeton-de-sortie-123'
        [Console]::Error.WriteLine('api_key=cle-erreur-456')
        exit 1
    }
    'vide' { exit 0 }
    'lent' {
        Start-Sleep -Seconds 30
        exit 0
    }
}
exit 9
