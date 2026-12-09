<#
.SYNOPSIS
Fonction Get-ScheduleFolder : dossier du Planificateur des taches d'AgenticOS, lu dans la configuration du poste.

.DESCRIPTION
Rien en dur (ADR-0026, #224) : le dossier vient de scheduleFolder, lu par src\config.ts (AGENTICOS_CONFIG, sinon
%USERPROFILE%\.agenticos\config.yaml, sinon le defaut \AgenticOS\). Une valeur invalide de la configuration retombe sur
le defaut, comme pour le serveur. Le resultat est revalide ici : \Nom\ ou \Nom\Sous-dossier\, sans joker.

A charger par dot-source : . (Join-Path $PSScriptRoot 'Get-ScheduleFolder.ps1'), puis
$folder = Get-ScheduleFolder -Node $node -Root $root. Leve une exception si la lecture echoue.
Fichier en ASCII : PowerShell 5.1 lit en ANSI un .ps1 sans BOM.
#>

function Get-ScheduleFolder {
    param(
        [Parameter(Mandatory = $true)][string]$Node,
        [Parameter(Mandatory = $true)][string]$Root
    )
    $config = Join-Path $Root 'src\config.ts'
    if (-not (Test-Path -LiteralPath $config -PathType Leaf)) { throw "src\config.ts introuvable sous $Root" }
    # URL de fichier : espaces et accents encodes, apostrophe aussi (le module est entre apostrophes).
    $url = ([Uri]$config).AbsoluteUri.Replace("'", '%27')
    $js = "import { currentConfig } from '$url'; process.stdout.write(currentConfig().values.scheduleFolder);"
    # Le code passe par l'entree standard (pas de guillemets a echapper pour PowerShell 5.1) ; une ligne de node sur
    # l'erreur standard ne doit pas devenir une exception.
    $previous = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        $out = @($js | & $Node --input-type=module - 2>$null)
        $code = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $previous
    }
    if ($code -ne 0) { throw "lecture de scheduleFolder impossible (node, code $code)" }
    $folder = ($out -join '').Trim()
    # \z et non $ : $ accepte un saut de ligne final. Meme forme que SCHEDULE_FOLDER_PATTERN de src\config.ts.
    if ($folder -notmatch '^\\([^\\/:*?"<>|\r\n]{1,100}\\){1,4}\z') { throw "scheduleFolder illisible : < $folder >" }
    return $folder
}
