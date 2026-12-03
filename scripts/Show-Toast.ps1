<#
.SYNOPSIS
Affiche le toast Windows de fin de run d'AgenticOS (R25, ADR-0017) : un run hors OK, ou un OK qui porte un resume
(ADR-0048), cliquable vers son detail.

.DESCRIPTION
Script fixe et versionne, lance par src/runs/toast.ts en process detache. Il ne recoit rien en argument : les donnees
viennent de l'environnement du process, parce que le libelle d'une action et la cause d'un run sont des textes non
fiables (ADR-0015).

Variables lues :
  AGENTICOS_TOAST_RUN_ID  identifiant du run, forme stricte AAAAMMJJ-HHmmss-action-4hex
  AGENTICOS_TOAST_STATUS  OK, PARTIEL, PANNE, A_VALIDER, A_REPONDRE, INCONNU, ECHEC ou TIMEOUT (jamais ARRETE ;
                          OK seulement avec un resume)
  AGENTICOS_TOAST_LABEL   libelle de l'action, 80 caracteres au plus
  AGENTICOS_TOAST_CAUSE   cause, 200 caracteres au plus
  AGENTICOS_TOAST_RESUME  resume du CR en une phrase (ADR-0048), 160 caracteres au plus ; OK : "Termine : <resume>",
                          hors OK : troisieme ligne
  AGENTICOS_TOAST_PORT    port du dashboard, 4680 si absent ou invalide
  AGENTICOS_TOAST_KIND    absent : toast de fin de run ; plafond : toast "Plafond atteint" (#45, ADR-0050), qui lit
                          AGENTICOS_TOAST_RUN_ID et AGENTICOS_TOAST_CAP (1 a 100) et ignore le statut

Tout est revalide ici (fins de motif en \z : un dollar laisserait passer un saut de ligne final), texte tronque, caracteres de controle retires, XML echappe. Le clic ouvre
http://127.0.0.1:<port>/runs/<id> par activation de protocole : aucun module externe, aucune ligne de commande.

Codes de sortie : 0 toast affiche (ou XML ecrit avec -DryRun), 2 donnees invalides, 3 echec d'affichage (message sur
stderr, que toast.ts redirige vers runs/<id>/toast.log).

Ce fichier reste en ASCII : sans BOM, PowerShell 5.1 le lit en ANSI.

.PARAMETER DryRun
Ecrit le XML du toast sur la sortie standard au lieu de l'afficher. Sert aux tests.
#>
[CmdletBinding()]
param(
    [switch]$DryRun
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$labelMax = 80
$causeMax = 200
$resumeMax = 160
$defaultPort = 4680

# Libelles lisibles ; les accents sont ecrits en code pour rester en ASCII.
$e = [string][char]0x00E9
$statusLabels = @{
    'OK'        = "Termin${e}"
    'PARTIEL'   = 'Partiel'
    'PANNE'     = 'En panne'
    'A_VALIDER' = ([string][char]0x00C0) + ' valider'
    'A_REPONDRE' = ([string][char]0x00C0) + " r${e}pondre"
    'INCONNU'   = 'Statut inconnu'
    'ECHEC'     = ([string][char]0x00C9) + 'chec'
    'TIMEOUT'   = "D${e}lai d${e}pass${e}"
}

function Get-Bounded([string]$text, [int]$max) {
    if ($null -eq $text) { return '' }
    $clean = ($text -replace '[\x00-\x1f\x7f-\x9f]', ' ') -replace '\s+', ' '
    $clean = $clean.Trim()
    if ($clean.Length -gt $max) {
        # Coupe en unites UTF-16 : ne jamais laisser une moitie d'emoji (surrogate haut) avant le signe de coupe.
        $cut = $clean.Substring(0, $max - 1)
        if ($cut.Length -gt 0 -and [char]::IsHighSurrogate($cut[$cut.Length - 1])) { $cut = $cut.Substring(0, $cut.Length - 1) }
        $clean = $cut + [string][char]0x2026
    }
    return $clean
}

# Affiche le toast (ou ecrit son XML avec -DryRun) puis sort : codes 0 et 3.
function Send-Toast([string]$xml) {
    if ($DryRun) {
        [Console]::Out.WriteLine($xml)
        exit 0
    }
    try {
        [void][Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
        [void][Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime]
        $doc = New-Object Windows.Data.Xml.Dom.XmlDocument
        $doc.LoadXml($xml)
        $toast = New-Object Windows.UI.Notifications.ToastNotification $doc
        # AUMID de Windows PowerShell : un identifiant d'application connu de Windows, sans raccourci a installer.
        $appId = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\WindowsPowerShell\v1.0\powershell.exe'
        [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($appId).Show($toast)
    } catch {
        [Console]::Error.WriteLine('affichage du toast impossible : ' + $_.Exception.Message)
        exit 3
    }
    exit 0
}

$id = $env:AGENTICOS_TOAST_RUN_ID
$status = $env:AGENTICOS_TOAST_STATUS
$kind = $env:AGENTICOS_TOAST_KIND
if ($null -ne $kind -and $kind -ne '' -and $kind -cne 'plafond') {
    [Console]::Error.WriteLine('type de toast inconnu')
    exit 2
}
if ($null -eq $id -or $id.Length -gt 200 -or -not ($id -cmatch '^\d{8}-\d{6}-[a-z0-9-]{1,100}-[0-9a-f]{4}\z')) {
    [Console]::Error.WriteLine('identifiant de run invalide')
    exit 2
}
if ($kind -ceq 'plafond') {
    # Plafond atteint (#45, ADR-0050) : AGENTICOS_TOAST_CAP (1 a 100), pas de statut ; le clic ouvre le run qui l'a atteint.
    $cap = $env:AGENTICOS_TOAST_CAP
    if ($null -eq $cap -or -not ($cap -cmatch '^\d{1,3}\z') -or [int]$cap -lt 1 -or [int]$cap -gt 100) {
        [Console]::Error.WriteLine('plafond invalide')
        exit 2
    }
    $portCap = $defaultPort
    if ($env:AGENTICOS_TOAST_PORT -match '^\d{1,5}\z' -and [int]$env:AGENTICOS_TOAST_PORT -ge 1 -and [int]$env:AGENTICOS_TOAST_PORT -le 65535) {
        $portCap = [int]$env:AGENTICOS_TOAST_PORT
    }
    $capBody = "$([int]$cap) d${e}parts automatiques aujourd'hui ; les suivants attendront demain"
    Send-Toast ('<toast activationType="protocol" launch="http://127.0.0.1:' + $portCap + '/runs/' + $id + '"><visual><binding template="ToastGeneric">' +
        '<text>Plafond atteint</text><text>' + [System.Security.SecurityElement]::Escape($capBody) + '</text></binding></visual></toast>')
}
if ($null -eq $status -or -not $statusLabels.ContainsKey($status) -or -not ($statusLabels.Keys -ccontains $status)) {
    [Console]::Error.WriteLine('statut inconnu ou sans toast')
    exit 2
}
$port = $defaultPort
if ($env:AGENTICOS_TOAST_PORT -match '^\d{1,5}\z' -and [int]$env:AGENTICOS_TOAST_PORT -ge 1 -and [int]$env:AGENTICOS_TOAST_PORT -le 65535) {
    $port = [int]$env:AGENTICOS_TOAST_PORT
}

$label = Get-Bounded $env:AGENTICOS_TOAST_LABEL $labelMax
$cause = Get-Bounded $env:AGENTICOS_TOAST_CAUSE $causeMax
$resume = Get-Bounded $env:AGENTICOS_TOAST_RESUME $resumeMax
if ($label -eq '') { $label = 'Run iZy OS' }
# Un OK n'a de toast qu'avec son resume (ADR-0048).
if ($status -ceq 'OK' -and $resume -eq '') {
    [Console]::Error.WriteLine('statut OK sans resume')
    exit 2
}

$title = [System.Security.SecurityElement]::Escape($label)
$body = [System.Security.SecurityElement]::Escape($statusLabels[$status])
# Geste automatique parti (ADR-0047) : iZy OS a decide, rien n'attend Arnaud.
if ($env:AGENTICOS_TOAST_AUTO -eq '1') { $body = "D${e}cid${e} par iZy OS" }
$third = ''
if ($status -ceq 'OK') {
    # OK : le resume tient lieu de cause, sur la deuxieme ligne.
    $body = $body + ' : ' + [System.Security.SecurityElement]::Escape($resume)
} else {
    if ($cause -ne '') { $body = $body + ' : ' + [System.Security.SecurityElement]::Escape($cause) }
    if ($resume -ne '') { $third = '<text>' + [System.Security.SecurityElement]::Escape($resume) + '</text>' }
}
$url = "http://127.0.0.1:$port/runs/$id"

$xml = '<toast activationType="protocol" launch="' + $url + '"><visual><binding template="ToastGeneric">' +
    '<text>' + $title + '</text><text>' + $body + '</text>' + $third + '</binding></visual></toast>'

Send-Toast $xml
