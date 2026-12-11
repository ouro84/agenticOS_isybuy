#!/usr/bin/env node
// Point d'entrée du CLI izy-os.

import { existsSync, readFileSync, statSync } from 'node:fs';
import { hostname } from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { keyProblem, sourceProblem } from './autonomy/triggers.ts';
import { IZY_OS_ROOT, configConsoleLines, currentConfig, scheduleFolderProblem } from './config.ts';
import { parseProviderArgs, runProviderDecision } from './federation/command.ts';
import { loadPosteRegistry } from './federation/poste.ts';
import { questionsParamOf, SUBJECT_ID_PATTERN } from './registry/schema.ts';
import type { RegistryIssue } from './registry/schema.ts';
import { exportMarks, parseMarkFilter } from './runs/export.ts';
import { launchRun, withResolvedModel } from './runs/launch.ts';
import { resolveParams, snapshotAction } from './runs/params.ts';
import type { ParamValues } from './runs/params.ts';
import { readPositiveInt } from './runs/queue.ts';
import { checkSendForms, prepareSend, SEND_PREFIX, sendGuard } from './runs/send-guard.ts';
import { dryRunLines, executeRetention, isPartial, planRetention, reportLines, scanRetention } from './runs/retention.ts';
import { isFinal } from './runs/status.ts';
import { isForeignHost, isRunIdShape, markOrphan, requestStop, runPath, runsDir } from './runs/store.ts';
import { rattraperPieces } from './runs/rattraper.ts';
import { planRun, planSuite, PROMPT_LIMIT } from './runs/suite.ts';
import type { PromptBytes, PromptLimit, SuiteKind } from './runs/suite.ts';
import { runWorker } from './runs/worker.ts';
import { AUTONOMY_PREFIX, parseAutonomyArgs, runAutonomyChange } from './autonomy/command.ts';
import { acquireQueueLock, LockTimeoutError, withQueueLock } from './runs/lock.ts';
import { parseScheduleArgs, runScheduleOp, SCHEDULE_PREFIX } from './schedule/cli.ts';
import { asciiJson, powerShellWriter } from './schedule/writer.ts';
import { buildSuggestions, formatSuggestions } from './suggestions/list.ts';
import { readAutonomy } from './autonomy/file.ts';
import { foldersFromEnv, readWithPowerShell, parseTasks, validFolders } from './server/schedule.ts';
import type { ScheduledTask } from './server/schedule.ts';
import { defaultDistDir, isDashboardStale, ServeError, startServer, untilSignal } from './server/serve.ts';
import { findClaude } from './runners/claude.ts';
import { readConsent } from './federation/consent-file.ts';
import { runConfigAdd } from './config-add.ts';
import { routinesFromTasks, runInstallCheck, runsSince } from './station/install-check.ts';
import { headCommit } from './station/update-git.ts';
import { systemUpdateDeps } from './station/update-system.ts';
import { runRestart, runUpdateApply, runUpdateCheck } from './station/update.ts';
import { diagnose, diagnosticLines, hasBlocking, parseHealth } from './station/diagnose.ts';
import type { StepMarkState } from './subjects/marks.ts';
import { linkNotion } from './subjects/link-notion.ts';
import { isModelChoice, MODEL_CHOICES } from './runs/model.ts';
import type { ModelChoice } from './runs/model.ts';
import { markStep } from './subjects/mark-step.ts';
import { requestClose } from './subjects/followup.ts';
import { attachFile, attachLink } from './subjects/attach.ts';
import { depotAction, loadCloudSource, parseCloudRef } from './cloud/depot.ts';
import type { CloudRefKind } from './cloud/depot.ts';
import { writePacks } from './cloud/pack.ts';
import { routineName, writeRoutine } from './cloud/routine.ts';
import { createSubject, inheritedSubject, listSubjects, parseDocumentOption } from './subjects/store.ts';
import type { SubjectDocument } from './subjects/store.ts';

const USAGE = `Usage : izy-os <commande> [options]

Commandes :
  actions     Liste les actions du registre et ses erreurs
              --json               sortie JSON brute
              --registry <fichier> autre registre que celui de la configuration
                                   (actions.yaml d'iZy OS par défaut)
  run <action> [--<paramètre> <valeur>]...
              Lance l'action et attend sa fin ; au-delà de 3 runs simultanés,
              le run attend sa place en file. Codes : 0 OK, 1 échec technique
              (ou file d'attente occupée), 2 erreur d'usage, 3 verdict non OK,
              4 doublon (même action, mêmes paramètres déjà en cours, ou clé d'événement déjà
              traitée : aucun run créé), 5 départ automatique refusé (voir --declencheur)
              --detach             rend la main dès le run lancé (0, même en file)
              --registry <fichier> autre registre
              --replay-of <id>     relance d'un run (Rejouer) : le lien est noté ; le sujet du
                                   run d'origine est repris (sans --sujet)
              --sujet <id>         rattache le run à un sujet actif (ADR-0029) ; code 2 si le
                                   sujet est introuvable, illisible ou clos : aucun run créé
              --modele <m>         modèle du run claude (ADR-0042) : haiku, sonnet ou opus ;
                                   passe avant le model: du manifeste et la fiche d'agent ;
                                   gardé par Rejouer et les suites
              --declencheur <source> --evenement <clé>
                                   départ d'un déclencheur d'événement (ADR-0050) : source
                                   [a-z0-9-] (40 au plus), clé [A-Za-z0-9:._-] (120 au plus),
                                   toutes deux notées dans meta.json et nulle part ailleurs.
                                   Refus sous le verrou de la file, aucun run créé, message
                                   « Départ automatique refusé : <raison> » : code 5 si la
                                   pause est active ou autonomie.json illisible, si le plafond
                                   autoRunsPerDay du jour local est atteint, ou si runs/ n'est
                                   pas lisible en entier ; code 4 si la même action a déjà un
                                   run de cette clé dans les 90 jours (quel que soit son statut).
                                   Un run sans --declencheur n'est jamais compté ni bloqué.
                                   Exclut --replay-of et --questions-from ; les deux options vont
                                   ensemble.
              --questions-from <id> --expect <empreinte>
                                   envoie les questions du run <id> à l'action <cible> (ADR-0031),
                                   qui doit déclarer un paramètre de type questions : le texte est
                                   composé par le CLI, jamais passé en argument. --expect est
                                   l'empreinte (sha256, 64 hexadécimaux) des questions affichées.
                                   Exclut --replay-of, --sujet et tout paramètre ; le sujet du run
                                   d'origine est repris. Code 2 « Envoi impossible : <raison> » et
                                   aucun run créé si une précondition manque ; 4 si une cible des
                                   mêmes questions est en cours. Une action à paramètre questions ne
                                   se lance pas autrement.
              --depot <idRapatriement>:<idDépôt>
                                   rapatrie un run fait sur claude.ai (ADR-0056) : le dépôt est
                                   relu dans <runs>/<idRapatriement>/depots/<idDépôt>.json,
                                   revalidé (forme, action, cr de 256 Ko au plus), copié dans le
                                   run en depot.json ; aucun agent ne tourne, le compte rendu
                                   déposé est le message final. Action cloud: true seulement.
                                   Code 4 si ce dépôt a déjà un run dans les 90 jours, 5 si
                                   runs/ n'est pas lisible en entier. Exclut tout autre option
                                   de run (sauf --detach et --registry) et tout paramètre.
              --passage <idRapatriement>:<idSession>
                                   passage de la routine sans dépôt, décrit dans
                                   <runs>/<idRapatriement>/passages/<idSession>.json : run PANNE
                                   « dépôt absent ». Mêmes règles que --depot.
  continue <id>
              Continue un run claude fini : reprend sa session (--resume
              --fork-session) avec une nouvelle consigne, sans aucun droit en
              plus. Consigne par --prompt-file ou l'entrée standard (64 Ko).
              Codes comme run ; 2 si le run ne peut pas être continué.
              --prompt-file <chemin> fichier de la consigne
              --detach             rend la main dès la suite lancée
              --registry <fichier> autre registre
              --allow <1,3>        Autoriser et continuer un run A_VALIDER : accorde, par
                                   numéro, les propositions retenues (jamais par nom d'outil ;
                                   l'outil vient du registre). La consigne est générée ;
                                   --prompt-file ou l'entrée standard porte une précision
                                   facultative (8 Ko au plus, vide acceptée). Code 2 avec
                                   « Autoriser impossible : <raison> » et aucun run créé si
                                   le run n'est pas autorisable ; 4 si une suite est en cours.
              --expect <empreinte> obligatoire avec --allow : empreinte (sha256, 64 caractères
                                   hexadécimaux) des propositions affichées ; refus si le
                                   meta.json du run porte d'autres propositions.
              --auto --expect <empreinte>
                                   geste automatique (ADR-0047) d'un run A_REPONDRE (réponses sur les
                                   recommandations) ou A_VALIDER (autorisation de toutes les propositions,
                                   chaque outil accordé dans autonomie.json). Tout est recalculé depuis
                                   autonomie.json, le registre et runs/ ; rien n'est lu sur l'entrée standard.
                                   Exclut --allow et --prompt-file. Code 2 « Automatique impossible : <raison> ».
  autonomie <action> --niveau demander|apres-5|automatique
  autonomie <action> --accorder <outil> | --retirer <outil>
  autonomie --pause on|off
              Échelle d'autonomie (ADR-0047) : seul écrivain de <stateDir>/autonomie.json, sous le
              verrou de la file. automatique pose la date « depuis » ; --accorder exige un outil des
              proposable_tools de l'action ; un fichier illisible n'est jamais écrasé.
              --registry <fichier> autre registre. Codes : 0 écrit ou déjà dans cet état, 2 refus
              « Autonomie impossible : <raison> » ou erreur d'usage, 1 verrou non obtenu ou écriture impossible
  fournisseur accepter|refuser --dossier <chemin absolu> [--registry <fichier>]
              Accord d'un fournisseur découvert (#11) : seul écrivain de <stateDir>/fournisseurs.json, sous
              le verrou de la file. Le dossier doit être un fournisseur découvert (hors liste explicite,
              non écarté) ; un fichier illisible n'est jamais écrasé. Codes : 0 écrit ou déjà dans cet
              état, 2 refus « Fournisseur impossible : <raison> » ou erreur d'usage, 1 verrou non obtenu
              ou écriture impossible
  diagnostic [--json] [--app-desktop] [--copie-virtuelle-claude]
              Diagnostic du poste, étage Node (#223, ADR-0063) : configuration, build, fournisseurs, valeurs de
              poste, registre, tâches cassées, serveur, claude.exe et login. Lecture seule. Appelé par
              scripts/Test-Station.ps1, qui fait l'étage PowerShell et fusionne. --json : JSON en ASCII pur
              (format 1). Posés par Test-Station.ps1 : --app-desktop (lancé depuis l'app desktop, MSIX),
              --copie-virtuelle-claude (claude.exe présent dans le dossier virtuel de l'app). claude n'est
              jamais lancé : le login se lit dans /api/health.
              Codes : 0 sans écart bloquant, 1 avec un écart bloquant, 2 erreur d'usage
  config ajouter <clé> <valeur> [--json] | config ajouter <clé> --fichier <valeur.json>
              Configuration du poste (#49, D495) : seul écrivain programmatique de config.yaml (IZY_OS_CONFIG ou
              %USERPROFILE%\\.izy-os\\config.yaml). Ajoute une clé absente, ne change jamais une clé réglée, garde les
              commentaires. <clé> : une clé de config.example.yaml, ou poste.<fournisseur>.<valeur> (chemin qui existe).
              La valeur passe la règle du chargement ; --json pour un entier, un booléen, une liste ou une table.
              Codes : 0 écrite ou déjà à cette valeur, 3 déjà réglée à une autre valeur (rien écrit), 2 refus
              « Configuration impossible : <raison> » ou erreur d'usage (un fichier illisible n'est jamais écrasé),
              1 écriture impossible. Le serveur prend la clé à son redémarrage.
  installation verifier --depuis <horodatage> --action <action> [--attendre <minutes>] [--json] [--registry <fichier>]
              Preuve de fin d'installation (#49, D497, D500), en lecture seule : depuis --depuis (ISO 8601), un run de
              sante-connecteurs fini sur OK, un run de --action (action légère lancée depuis le dashboard) fini sur OK, et
              pour chaque tâche active de scheduleFolder qui lance une action, un run fini sur OK, PARTIEL, A_VALIDER ou
              A_REPONDRE. Chaque run manquant ou raté porte son geste (Start-ScheduledTask pour une routine, adresse du
              dashboard sinon). --attendre relit toutes les 15 s tant qu'un run tourne, jusqu'au délai (120 au plus).
              --json : format 1, en ASCII. Codes : 0 vérifiée, 1 pas encore, 2 erreur d'usage
  mise-a-jour verifier [--json]
  mise-a-jour appliquer|redemarrer [--attendre <minutes>]
              Mise à jour d'iZy OS (#50, ADR-0068). verifier : avis commun, en lecture seule (le fetch écrit seulement
              dans .git) : commits installé, servi et distant, entrées de CHANGELOG.md publiées depuis le commit installé
              et leurs migrations, pour iZy OS et chaque fournisseur chargé ; modifications locales ; fenêtre. Codes : 0
              tout à jour, 1 mise à jour disponible, 2 iZy OS illisible. appliquer : dans une fenêtre libre (aucun run
              en cours, aucune tâche qui tourne ni ne part dans les 30 min), arrête le serveur, avance rapide sur l'amont,
              npm ci si le lock a changé (jonction node_modules gardée), build si web/ a changé ; le serveur reste
              arrêté. Codes : 0 fait ou rien à faire, 1 pas maintenant, 3 refus (modifications locales, divergence, pas
              d'amont), 2 échec d'une étape (une relance reprend). redemarrer : dans une fenêtre libre, relance la tâche
              serveur et attend qu'elle serve HEAD. Codes : 0, 1 pas maintenant, 2 échec. --attendre relit la fenêtre
              toutes les 15 s, jusqu'au délai (120 au plus)
  schedule set <action> --modele quotidien|jours-ouvres|hebdomadaire|toutes-les-n-heures [--heure HH:MM]
           [--jours lun,mer | tous|ouvres] [--semaines 1-4] [--heures 1-23 --debut HH:MM --fin HH:MM] [--param nom=valeur]...
  schedule enable|disable|delete|reprendre <action>
              Tâches du Planificateur Windows (ADR-0051) : seul écrivain, sous le verrou « schedule ». Écrit
              <scheduleFolder><action> (\izy-os\ par défaut) ; relit avant et après l'écriture. set crée ou
              remplace la tâche ; une tâche d'un autre dossier, hors modèles ou de commande étrangère reste
              en lecture seule. reprendre recrée une tâche héritée sous <scheduleFolder>, puis désactive
              l'ancienne (sans la supprimer). --registry <fichier> autre registre. Codes : 0 fait, 2 refus
              « Planification impossible : <raison> » ou erreur d'usage, 1 échec technique (verrou, lecture, écriture)
  suggestions [--json] [--registry <fichier>]
              Cadences et accords d'autonomie que les manifestes suggèrent (ADR-0064), face aux tâches du
              Planificateur et à autonomie.json. Lecture seule : rien n'est planifié ni accordé. Chaque case
              donne la commande à lancer (izy-os schedule … ou izy-os autonomie …) ; [x] cochée par
              défaut (cadence sans tâche), [ ] décochée (autonomie, tâche réglée autrement, tâche héritée).
              --json : forme lue par la procédure d'installation (schemaVersion 1). Code 0, 2 erreur d'usage
  sujet new --titre <texte> --parcours <id> [--notion <URL>] [--jira <CLE>]... [--document <[titre|]URL>]... [--id <slug>]
              Crée un sujet : <sujets>/<id>/sujet.yaml (ADR-0029), à compléter à la main.
              --jira se répète ou se sépare par des virgules ; --id déduit du titre sinon ;
              --document se répète (50 au plus) : <URL> ou <titre>|<URL>, le titre est tout ce
              qui précède le dernier | (l'URL n'en contient pas, %7C sinon), http(s) sans identifiants ;
              --registry <fichier> pour lire les parcours. Codes : 0 créé, 2 refus (parcours
              inconnu, id pris ou invalide, valeur refusée), 1 écriture impossible
  sujet list  Liste les sujets (actifs d'abord) ; les fichiers illisibles et les problèmes de
              dossier vont sur la sortie d'erreur, code 1
              --json               sortie JSON brute { subjects, invalid, issues }
  sujet marquer [--annuler] [--registry <fichier>] [--] <id> <etape> [fait|sans-objet]
              Marque une étape du parcours d'un sujet actif (ADR-0032) : <sujets>/<id>/etapes.json,
              écrit par cette seule commande. Marquer à nouveau rafraîchit la date ; --annuler
              retire la marque (sans état, rien d'écrit si elle n'existe pas). Codes : 0 marque
              écrite ou déjà absente, 2 refus « Marquage impossible : <raison> » (sujet introuvable,
              illisible ou clos, étape hors parcours, etapes.json inutilisable, 100 marques) ou
              erreur d'usage, 1 verrou non obtenu ou écriture impossible
  sujet suivi clore [--] <sujet> <version>
              Demande la clôture du suivi post-livraison d'une version (#159, ADR-0057) : pose
              clotureDemandeeLe dans <sujets>/<sujet>/suivi.json, écrit par le module de suivi seul
              (le relevé suivant rend le bilan). <version> : l'id de la fixVersion, 1 à 12 chiffres.
              Sortie « Clôture demandée : <sujet> <version> ». Codes : 0 demandée, 2 refus
              « Clôture impossible : <raison> » (sujet introuvable, illisible ou clos, suivi absent ou
              déjà clos, suivi.json inutilisable) ou erreur d'usage, 1 verrou non obtenu ou écriture impossible
  sujet lier --notion <URL> [--] <id>
              Rattache un sujet actif à une page Notion (#38, ADR-0037) : remplace ou ajoute la seule
              ligne notion: de sujet.yaml (commentaires et ordre gardés), sans jamais écraser une
              valeur déjà là. URL https d'un hôte Notion (notion.so, www.notion.so, app.notion.com, *.notion.site),
              sans identifiants. Sortie « Sujet <id> lié ». Codes : 0 lié, 2 refus
              « Rattachement impossible : <raison> » (sujet introuvable, illisible, clos ou lien
              symbolique, notion déjà rempli, fichier changé entre la lecture et l'écriture, URL
              refusée) ou erreur d'usage, 1 verrou non obtenu ou écriture impossible
  sujet attach --url <URL> [--titre <texte>] [--] <id>
  sujet attach --fichier <chemin> [--nom <nom>] [--] <id>
              Ajoute une pièce jointe à un sujet actif (#76, ADR-0044) : exactement l'une des deux formes.
              --url ajoute un lien à documents de sujet.yaml (commentaires et ordre gardés ; mêmes règles
              que --document de sujet new, 50 au plus, URL déjà présente refusée) ; --fichier copie un
              fichier ordinaire (chemin absolu local, ni lien ni jonction, 25 Mo au plus, hors exécutables
              et macros) dans <sujets>/<id>/pj/ sous un nom nettoyé, un doublon devient nom-2.ext ;
              --nom donne le nom d'origine quand la source est un dépôt temporaire. Écrit par cette seule
              commande. Sortie « Pièce jointe ajoutée : <nom> ». Codes : 0 ajoutée, 2 refus
              « Ajout impossible : <raison> » (sujet introuvable, illisible ou clos, type refusé, source
              refusée, doublon impossible, fichier changé entre la lecture et l'écriture) ou erreur
              d'usage, 1 verrou non obtenu ou écriture impossible
  show <id>   Affiche l'état et le compte rendu d'un run
  stop <id>   Demande l'arrêt d'un run (en cours ou en file) ; son worker tue le
              process et écrit ARRETE. Codes : 0 demande écrite ou déjà faite,
              1 run déjà terminé, 2 id invalide ou run introuvable
  cloud paquet [<action>]
              Construit le paquet cloud (ADR-0056) de chaque action cloud: true, ou d'une
              seule, dans <état>/cloud/<action>.json : consigne composée comme un run local,
              lue sur la branche principale du fournisseur, fichiers du skill et sha256.
              Rien sans cloudDropPage. Codes : 0 tous écrits, 1 un échec au moins.
  cloud preparer <action> --horaire "<min> <h> <jdm> <mois> <jds>"
              Écrit le corps de la routine claude.ai « iZy OS · <action> » dans
              <état>/cloud/<action>.routine.json, à créer ou mettre à jour depuis une
              session Claude après relecture. Heure de Paris. Code 2 si refusé.
  pieces rattraper [--registry <fichier>] [--] <id>
              Rattrape les fichiers produits (#250) d'un run terminé qui n'en a aucun d'enregistré : relit
              les outputs de l'action actuelle du registre (dossier de travail et racines déclarées par une
              valeur de poste) sur la fenêtre du run, de son début à sa fin (2 s de marge). Écrit
              meta.outputs, seulement avec le worker ; n'écrase jamais des pièces déjà là. Sortie
              « Pièces rattrapées : <n> ». Codes : 0 rattrapé (n peut valoir 0), 2 refus
              « Rattrapage impossible : <raison> » (id invalide, run introuvable ou pas terminé, action
              absente du registre, début ou fin illisible, pièces déjà présentes) ou erreur d'usage
  prune       Rétention des runs (ADR-0028) : compresse transcript et dossier préparé
              des runs finis depuis 7 jours, les supprime après 90 (réglables dans la
              configuration) ; report.md, meta.json et marks.json sont gardés. Jamais un
              run en cours. Une seule passe à la fois par dossier de runs. Codes : 0 tout
              fait, 1 au moins un échec (repris à la passe suivante), une autre passe en
              cours, ou plus de runs à purger que le plafond (aucune suppression alors)
              --dry-run            imprime le plan et les octets en jeu, n'écrit rien
              --max-deletes <N>    plafond de runs purgés par passe (200 par défaut)
  marks       Exporte en JSON, une ligne par run, ce qui en a été fait : lu, refusé,
              autorisé, rejoué, continué, marque qualite (taux d'acceptation du fournisseur)
              --since <AAAA-MM-JJ> runs créés à partir de ce jour (heure locale)
              --provider <nom>     un seul fournisseur
  serve       Sert le dashboard sur 127.0.0.1, port configuré (4680 par défaut), local seulement
              --port <N>           autre port ; 0 pour un port libre
              --registry <fichier> autre registre

Options :
  -h, --help  Affiche cette aide`;

/**
 * Registre sans `--registry` : `registry` de la configuration (ADR-0026), sinon actions.yaml à la racine d'iZy OS,
 * déduit de l'emplacement du code et non du dossier courant.
 */
const defaultRegistry = (): string => currentConfig().values.registry;

function formatIssue(issue: RegistryIssue): string {
  const location = issue.line > 0 ? `${issue.file}:${issue.line}` : issue.file;
  return `${location}${issue.field ? ` ${issue.field}` : ''} — ${issue.message}`;
}

function commandActions(args: string[]): number {
  const { values } = parseArgs({
    args,
    options: {
      json: { type: 'boolean', default: false },
      registry: { type: 'string' },
    },
  });
  const registry = loadPosteRegistry(values.registry ? path.resolve(values.registry) : defaultRegistry());

  if (values.json) {
    process.stdout.write(JSON.stringify(registry, null, 2) + '\n');
    return registry.errors.length > 0 ? 1 : 0;
  }

  const rows = registry.actions.map((action) => [action.id, action.label, action.runner, action.provider]);
  const header = ['ID', 'LIBELLÉ', 'RUNNER', 'FOURNISSEUR'];
  const widths = header.map((title, column) => Math.max(title.length, ...rows.map((row) => row[column].length)));
  const line = (cells: string[]) => cells.map((cell, column) => cell.padEnd(widths[column])).join('  ').trimEnd();
  console.log(line(header));
  for (const row of rows) console.log(line(row));
  if (rows.length === 0) console.log('(aucune action)');

  if (registry.errors.length > 0) {
    console.error(`\n${registry.errors.length} erreur(s) :`);
    for (const issue of registry.errors) console.error(`  ${formatIssue(issue)}`);
  }
  if (registry.warnings.length > 0) {
    console.error(`\n${registry.warnings.length} avertissement(s) :`);
    for (const issue of registry.warnings) console.error(`  ${formatIssue(issue)}`);
  }
  return registry.errors.length > 0 ? 1 : 0;
}

class UsageError extends Error {}

/**
 * `run` accepte des paramètres libres : --nom valeur ou --nom=valeur. `--replay-of <id>` (Rejouer, ADR-0012) a sa
 * branche ; `--continue-of` est réservé (la suite passe par `izy-os continue`).
 */
function parseRunArgs(args: string[]): {
  actionId: string; params: ParamValues; detached: boolean; registry?: string; replayOf?: string; subject?: string; questionsFrom?: string; expect?: string;
  modelChoice?: ModelChoice; pieces: string[]; declencheur?: string; evenement?: string; depot?: string; passage?: string;
} {
  let actionId: string | undefined;
  let detached = false;
  let registry: string | undefined;
  let replayOf: string | undefined;
  let subject: string | undefined;
  let questionsFrom: string | undefined;
  let expect: string | undefined;
  let modelChoice: ModelChoice | undefined;
  let declencheur: string | undefined;
  let evenement: string | undefined;
  let depot: string | undefined;
  let passage: string | undefined;
  const pieces: string[] = [];
  const params: ParamValues = {};
  for (let index = 0; index < args.length; index++) {
    const token = args[index];
    if (!token.startsWith('--')) {
      if (actionId !== undefined) throw new UsageError(`argument en trop : ${token}`);
      actionId = token;
      continue;
    }
    const [name, inline] = token.slice(2).split(/=(.*)/s, 2);
    if (name === 'detach') {
      detached = true;
      continue;
    }
    // Pièces du sujet (ADR-0045) : répétable, valeur toujours collée (`--piece=pj:<nom>`), jamais lue dans l'argument suivant.
    if (name === 'piece') {
      if (inline === undefined || inline === '') throw new UsageError('--piece : valeur collée attendue (--piece=pj:<nom> ou --piece=lien:<url>)');
      pieces.push(inline);
      continue;
    }
    const value = inline ?? args[++index];
    if (value === undefined || (inline === undefined && value.startsWith('--'))) throw new UsageError(`valeur manquante pour --${name}`);
    if (name === 'registry') registry = value;
    else if (name === 'replay-of') {
      if (replayOf !== undefined) throw new UsageError('--replay-of donné deux fois');
      if (!isRunIdShape(value)) throw new UsageError(`--replay-of : id de run invalide`);
      replayOf = value;
    } else if (name === 'sujet') {
      if (subject !== undefined) throw new UsageError('--sujet donné deux fois');
      subject = value;
    } else if (name === 'questions-from') {
      if (questionsFrom !== undefined) throw new UsageError('--questions-from donné deux fois');
      questionsFrom = value;
    } else if (name === 'expect') {
      if (expect !== undefined) throw new UsageError('--expect donné deux fois');
      expect = value;
    } else if (name === 'modele') {
      // Liste fermée (ADR-0042, ADR-0015) : jamais une valeur libre jusqu'à `claude --model`.
      if (modelChoice !== undefined) throw new UsageError('--modele donné deux fois');
      if (!isModelChoice(value)) throw new UsageError(`--modele : ${MODEL_CHOICES.join(', ').replace(/, (?=[^,]*$)/, ' ou ')} attendu`);
      modelChoice = value;
    } else if (name === 'declencheur') {
      // Départ d'un déclencheur d'événement (ADR-0050) : forme validée plus bas, avant tout run.
      if (declencheur !== undefined) throw new UsageError('--declencheur donné deux fois');
      declencheur = value;
    } else if (name === 'evenement') {
      if (evenement !== undefined) throw new UsageError('--evenement donné deux fois');
      evenement = value;
    } else if (name === 'depot' || name === 'passage') {
      // Run rapatrié du cloud (ADR-0056) : forme validée par commandImport, avant toute lecture.
      if (depot !== undefined || passage !== undefined) throw new UsageError('--depot ou --passage, une seule fois');
      if (name === 'depot') depot = value;
      else passage = value;
    } else if (name === 'continue-of') throw new UsageError('--continue-of est réservé : izy-os continue <id>');
    else if (Object.hasOwn(params, name)) throw new UsageError(`--${name} donné deux fois`);
    else params[name] = value;
  }
  if (actionId === undefined) throw new UsageError('action manquante : izy-os run <action>');
  // Envoi des questions d'un run (ADR-0031) : rien d'autre que l'action, l'origine et l'empreinte (--detach et --registry
  // restent permis) ; --expect ne s'emploie qu'avec --questions-from.
  if (questionsFrom === undefined && expect !== undefined) throw new UsageError('--expect ne s’emploie qu’avec --questions-from (run) ou --allow (continue)');
  if (questionsFrom !== undefined) {
    if (replayOf !== undefined) throw new UsageError('--questions-from exclut --replay-of');
    if (subject !== undefined) throw new UsageError('--questions-from exclut --sujet : la cible reprend le sujet du run d’origine');
    if (modelChoice !== undefined) throw new UsageError('--questions-from exclut --modele : la cible prend le modèle de son action');
    if (pieces.length > 0) throw new UsageError('--questions-from exclut --piece');
    const given = Object.keys(params);
    if (given.length > 0) throw new UsageError(`--questions-from exclut tout paramètre : ${given.map((name) => `--${name}`).join(', ')}`);
  }
  // Déclencheur (ADR-0050) : les deux options vont ensemble ; ni Rejouer ni envoi de questions (un clic d'Arnaud, pas un événement).
  if ((declencheur === undefined) !== (evenement === undefined)) throw new UsageError('--declencheur <source> et --evenement <clé> vont ensemble');
  if (declencheur !== undefined && evenement !== undefined) {
    const problem = sourceProblem(declencheur) ?? keyProblem(evenement);
    if (problem !== null) throw new UsageError(problem);
    if (replayOf !== undefined) throw new UsageError('--declencheur exclut --replay-of : Rejouer est un geste manuel');
    if (questionsFrom !== undefined) throw new UsageError('--declencheur exclut --questions-from');
  }
  // Rapatriement (ADR-0056) : rien d'autre que l'action et la référence (--detach et --registry restent permis).
  if (depot !== undefined || passage !== undefined) {
    const flag = depot !== undefined ? '--depot' : '--passage';
    const other = [
      replayOf !== undefined && '--replay-of', subject !== undefined && '--sujet', questionsFrom !== undefined && '--questions-from',
      modelChoice !== undefined && '--modele', declencheur !== undefined && '--declencheur', pieces.length > 0 && '--piece',
      ...Object.keys(params).map((name) => `--${name}`),
    ].filter((item): item is string => typeof item === 'string');
    if (other.length > 0) throw new UsageError(`${flag} exclut ${other.join(', ')}`);
  }
  return {
    actionId, params, detached, ...(registry !== undefined && { registry }), ...(replayOf !== undefined && { replayOf }),
    ...(depot !== undefined && { depot }), ...(passage !== undefined && { passage }),
    ...(declencheur !== undefined && { declencheur }), ...(evenement !== undefined && { evenement }),
    ...(subject !== undefined && { subject }), ...(questionsFrom !== undefined && { questionsFrom }), ...(expect !== undefined && { expect }),
    ...(modelChoice !== undefined && { modelChoice }), pieces,
  };
}

async function commandRun(args: string[], argv: string[]): Promise<number> {
  const { actionId, params, detached, registry: registryFile, replayOf, subject, questionsFrom, expect, modelChoice, pieces, declencheur, evenement, depot, passage } = parseRunArgs(args);
  // Rapatriement (ADR-0056) : forme des ids avant le registre ; refus = code 2, aucun run créé.
  const cloudRef = depot !== undefined ? parseCloudRef(depot, 'depot') : passage !== undefined ? parseCloudRef(passage, 'passage') : null;
  if (typeof cloudRef === 'string') {
    console.error(cloudRef);
    return 2;
  }
  if (cloudRef !== null && depot !== undefined && depotAction(cloudRef.ref) !== actionId) {
    console.error(`--depot : le dépôt ${cloudRef.ref} n'est pas de l'action ${actionId}`);
    return 2;
  }
  // Envoi (ADR-0031) : contrôle 1 (formes) avant la recherche de la cible ; tout refus porte « Envoi impossible : ».
  if (questionsFrom !== undefined) {
    const form = checkSendForms(questionsFrom, expect);
    if (form !== null) {
      console.error(form);
      return 2;
    }
  }
  const registry = loadPosteRegistry(registryFile ? path.resolve(registryFile) : defaultRegistry());
  const action = registry.actions.find((candidate) => candidate.id === actionId);
  if (!action) {
    console.error(`${questionsFrom !== undefined ? SEND_PREFIX : ''}Action inconnue ou invalide : ${actionId}`);
    if (registry.errors.length > 0) {
      console.error(`\nLe registre contient ${registry.errors.length} erreur(s) :`);
      for (const issue of registry.errors) console.error(`  ${formatIssue(issue)}`);
    }
    return 2;
  }
  if (questionsFrom !== undefined) return commandSend(action, questionsFrom, expect, { argv, detached });
  if (cloudRef !== null) return commandImport(action, depot !== undefined ? 'depot' : 'passage', cloudRef, { argv, detached });
  // Une action à paramètre `questions` ne se lance que par « Envoyer à… » (ADR-0031) : ni à la main, ni planifiée, ni rejouée.
  if (questionsParamOf(action) !== null) {
    console.error(`L'action ${action.id} reçoit les questions d'un autre run : elle ne se lance que par --questions-from <id> --expect <empreinte> (« Envoyer à… »)`);
    return 2;
  }
  // Modèle, paramètres, sujet (ADR-0029), pièces (ADR-0045) et héritage de Rejouer : src/runs/suite.ts.
  const planned = planRun(action, { params, cwd: process.cwd(), replayOf, subject, pieces, modelChoice }, { warn: (line) => console.error(line) });
  if (!planned.ok) {
    console.error(planned.message);
    return 2;
  }
  return launchRun(action, planned.values, { argv, cwd: process.cwd(), detached }, {
    link: planned.link,
    // Garde-fous d'un départ automatique (ADR-0050) : contrôlés sous le verrou de la file, avant la création du run.
    ...(declencheur !== undefined && evenement !== undefined && {
      trigger: { source: declencheur, key: evenement, cap: currentConfig().values.autoRunsPerDay },
    }),
  });
}

/**
 * `izy-os run <action> --depot | --passage` (ADR-0056) : action `cloud: true` du registre, dépôt ou passage relu depuis
 * le dossier du run de rapatriement (chemin déduit des ids) et revalidé, puis, sous le verrou de la file, refus d'un dépôt
 * déjà rapatrié (code 4) et création ; la copie va dans le run avant son worker, qui ne lance aucun agent.
 */
async function commandImport(
  action: Parameters<typeof launchRun>[0], kind: CloudRefKind, ref: { runId: string; ref: string }, run: { argv: string[]; detached: boolean },
): Promise<number> {
  if (action.runner !== 'claude' || action.cloud !== true) {
    console.error(`Rapatriement refusé : ${action.id} n'est pas une action cloud: true`);
    return 2;
  }
  const source = loadCloudSource(kind, ref.runId, ref.ref, action.id);
  if (typeof source === 'string') {
    console.error(`Rapatriement refusé : ${source}`);
    return 2;
  }
  // Paramètres : leurs défauts, comme le paquet (buildPack). La consigne n'est pas relue : la routine a exécuté celle du
  // paquet, et un fichier de consigne déplacé depuis ne doit pas faire perdre le compte rendu.
  const params = resolveParams(action, {}, process.cwd());
  if ('error' in params) {
    console.error(`Rapatriement refusé : ${params.error}`);
    return 2;
  }
  const pack = source.cloud.paquet;
  const said = pack === null
    ? 'Consigne du paquet cloud, exécutée sur claude.ai (paquet introuvable au passage).'
    : `Consigne du paquet cloud du ${pack.construitLe} (sha256 ${pack.sha256.slice(0, 12)}), exécutée sur claude.ai.`;
  let snapshot: Parameters<typeof launchRun>[0];
  try {
    snapshot = snapshotAction(withResolvedModel(action, null), params.values, new Date(), () => said);
  } catch (error) {
    console.error(`Rapatriement refusé : ${(error as Error).message}`);
    return 2;
  }
  return launchRun(snapshot, params.values, { argv: run.argv, cwd: process.cwd(), detached: run.detached }, {
    link: { replayOf: null, cloud: source.cloud },
    prebuilt: true,
    cloudCopy: source.copy,
  });
}

/**
 * `izy-os run <cible> --questions-from <id> --expect <empreinte>` (ADR-0031) : les questions du run d'origine sont
 * composées ici, jamais passées en argument. Contrôles 1 à 5 par `prepareSend`, sujet hérité du run d'origine (ADR-0029),
 * puis, sous le verrou de la file : anti-doublon `questions:<origine>` (code 4), garde de l'envoi (code 2), création.
 * Tout refus de précondition commence par « Envoi impossible : » ; aucun run n'est créé.
 */
async function commandSend(
  action: Parameters<typeof prepareSend>[0]['target'], origin: string, expect: string | undefined, run: { argv: string[]; detached: boolean },
): Promise<number> {
  const prepared = prepareSend({ originId: origin, expect, target: action }, { runsDir: runsDir() });
  if (!prepared.ok) {
    console.error(prepared.reason);
    return 2;
  }
  const { link, text, paramName, originSubject, knownRoots } = prepared.prepared;
  const resolved = resolveParams(action, { [paramName]: text }, process.cwd());
  if ('error' in resolved) {
    console.error(`${SEND_PREFIX}${resolved.error}`);
    return 2;
  }
  // Sujet du run d'origine, revalidé ; jamais un refus (sujet disparu ou illisible : run non rattaché, avertissement).
  const inherited = inheritedSubject(originSubject);
  if (inherited.warning !== null) console.error(inherited.warning);
  return launchRun(action, resolved.values, { argv: run.argv, cwd: process.cwd(), detached: run.detached }, {
    link: { questionsFrom: link, ...(inherited.subjectId !== null && { subjectId: inherited.subjectId }) },
    guard: (runs) => sendGuard(link, { runsDir: runs.dir, knownRoots, snapshot: runs }),
  });
}

/** Valeur de --jira : répétable, chaque occurrence peut être une liste séparée par des virgules. */
const splitJira = (values: string[] | undefined): string[] => (values ?? []).flatMap((value) => value.split(',')).map((key) => key.trim()).filter((key) => key !== '');

/** `izy-os sujet new | list | marquer` (ADR-0029, ADR-0032). Le serveur ne crée jamais de sujet lui-même. */
async function commandSujet(args: string[]): Promise<number> {
  const [sub, ...rest] = args;
  if (sub === 'new') return commandSujetNew(rest);
  if (sub === 'list') return commandSujetList(rest);
  if (sub === 'marquer') return await commandSujetMarquer(rest);
  if (sub === 'lier') return await commandSujetLier(rest);
  if (sub === 'attach') return await commandSujetAttach(rest);
  if (sub === 'suivi') return await commandSujetSuivi(rest);
  throw new UsageError(sub ? `sous-commande inconnue : sujet ${sub}` : 'sous-commande attendue : sujet new | sujet list | sujet marquer | sujet lier | sujet attach | sujet suivi');
}

class BrokenRegistryError extends Error {}

/** `izy-os sujet suivi clore [--] <sujet> <version>` (#159, ADR-0057) : pose la demande de clôture d'un suivi (seul écrivain avec le worker). */
async function commandSujetSuivi(args: string[]): Promise<number> {
  const [action, ...rest] = args;
  if (action !== 'clore') throw new UsageError(action ? `sous-commande inconnue : sujet suivi ${action}` : 'sous-commande attendue : sujet suivi clore');
  const { positionals } = parseArgs({ args: rest, allowPositionals: true, strict: true, options: {} });
  const form = 'izy-os sujet suivi clore [--] <sujet> <version>';
  if (positionals.length < 2) throw new UsageError(`argument manquant (sujet et version) : ${form}`);
  if (positionals.length > 2) throw new UsageError(`argument en trop : ${positionals[2]}`);
  const [id, version] = positionals;
  if (!SUBJECT_ID_PATTERN.test(id)) throw new UsageError(`id de sujet invalide : ${JSON.stringify(id.slice(0, 80))}`);
  if (!/^[0-9]{1,12}$/.test(version)) throw new UsageError(`id de version invalide : ${JSON.stringify(version.slice(0, 40))} (1 à 12 chiffres attendus)`);
  const result = await requestClose(id, version);
  if (!result.ok) {
    console.error(result.message);
    return result.code;
  }
  console.log(`Clôture demandée : ${id} ${version}`);
  return 0;
}

/**
 * `izy-os sujet lier --notion=<url> [--] <id>` (#38, D150, ADR-0037) : seul écrivain de la ligne `notion` de sujet.yaml.
 * Sortie stable : `Sujet <id> lié` (code 0) ; refus motivé `Rattachement impossible : <raison>` sur stderr (code 2) ; verrou
 * non obtenu ou écriture impossible (code 1).
 */
async function commandSujetLier(args: string[]): Promise<number> {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, strict: true, options: { notion: { type: 'string' } } });
  const form = 'izy-os sujet lier --notion=<url> [--] <id>';
  if (values.notion === undefined) throw new UsageError(`--notion manquant : ${form}`);
  if (positionals.length < 1) throw new UsageError(`id de sujet manquant : ${form}`);
  if (positionals.length > 1) throw new UsageError(`argument en trop : ${positionals[1]}`);
  const result = await linkNotion({ id: positionals[0], url: values.notion });
  if (!result.ok) {
    console.error(result.message);
    return result.code;
  }
  console.log(`Sujet ${positionals[0]} lié`);
  return 0;
}

/**
 * `izy-os sujet attach (--url=<url> [--titre=<texte>] | --fichier=<chemin> [--nom=<nom>]) [--] <id>` (#76, ADR-0044) :
 * seul écrivain de `documents` (ajout) et de `pj/`. Code 0 et `Pièce jointe ajoutée : <nom>` ; refus `Ajout impossible : <raison>`
 * sur stderr (code 2) ; verrou non obtenu ou écriture impossible (code 1).
 */
async function commandSujetAttach(args: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args, allowPositionals: true, strict: true,
    options: { url: { type: 'string' }, titre: { type: 'string' }, fichier: { type: 'string' }, nom: { type: 'string' } },
  });
  const form = 'izy-os sujet attach (--url=<url> [--titre=<texte>] | --fichier=<chemin> [--nom=<nom>]) [--] <id>';
  if ((values.url === undefined) === (values.fichier === undefined)) throw new UsageError(`exactement une des options --url et --fichier est attendue : ${form}`);
  if (values.titre !== undefined && values.url === undefined) throw new UsageError(`--titre va avec --url : ${form}`);
  if (values.nom !== undefined && values.fichier === undefined) throw new UsageError(`--nom va avec --fichier : ${form}`);
  if (positionals.length < 1) throw new UsageError(`id de sujet manquant : ${form}`);
  if (positionals.length > 1) throw new UsageError(`argument en trop : ${positionals[1]}`);
  const id = positionals[0];
  if (!SUBJECT_ID_PATTERN.test(id)) throw new UsageError(`id de sujet invalide : ${JSON.stringify(id.slice(0, 80))}`);
  const result = values.url !== undefined
    ? await attachLink(id, { title: values.titre ?? null, url: values.url })
    : await attachFile(id, values.fichier as string, values.nom ?? null);
  if (!result.ok) {
    console.error(result.error);
    return result.code === 'io' ? 1 : 2;
  }
  console.log(`Pièce jointe ajoutée : ${result.name ?? values.url}`);
  return 0;
}

/** `izy-os sujet marquer [--annuler] [--registry <f>] [--] <id> <etape> [fait|sans-objet]` (ADR-0032) : seul écrivain d'etapes.json. */
async function commandSujetMarquer(args: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args, allowPositionals: true, strict: true,
    options: { annuler: { type: 'boolean', default: false }, registry: { type: 'string' } },
  });
  const form = 'izy-os sujet marquer [--annuler] <id> <etape> [fait|sans-objet]';
  const expected = values.annuler ? 2 : 3;
  if (positionals.length < expected) throw new UsageError(values.annuler ? `argument manquant : ${form}` : `argument manquant (id, étape et état fait ou sans-objet) : ${form}`);
  if (positionals.length > expected) throw new UsageError(`argument en trop : ${positionals[expected]}`);
  const [id, stepId, state] = positionals;
  if (!SUBJECT_ID_PATTERN.test(id)) throw new UsageError(`id de sujet invalide : ${JSON.stringify(id.slice(0, 80))}`);
  if (!SUBJECT_ID_PATTERN.test(stepId)) throw new UsageError(`id d'étape invalide : ${JSON.stringify(stepId.slice(0, 80))}`);
  if (!values.annuler && state !== 'fait' && state !== 'sans-objet') throw new UsageError(`état attendu : fait ou sans-objet (reçu ${JSON.stringify(String(state).slice(0, 40))})`);
  // Le registre n'est chargé qu'au contrôle 4 : un sujet introuvable ou clos est refusé avant.
  let registry: ReturnType<typeof loadPosteRegistry> | undefined;
  const journeyHas = (journeyId: string, step: string): boolean => {
    registry ??= loadPosteRegistry(values.registry ? path.resolve(values.registry) : defaultRegistry());
    if (registry.rootBroken || (registry.journeys ?? []).length === 0) throw new BrokenRegistryError();
    return (registry.journeys ?? []).some((journey) => journey.id === journeyId && journey.steps.some((candidate) => candidate.id === step));
  };
  let result;
  try {
    result = await markStep({ id, stepId, state: values.annuler ? null : (state as StepMarkState), journeyHas });
  } catch (error) {
    if (!(error instanceof BrokenRegistryError)) throw error;
    console.error('Marquage impossible : registre inutilisable ou sans parcours (voir izy-os actions), les étapes ne peuvent pas être vérifiées');
    return 2;
  }
  if (!result.ok) {
    console.error(result.message);
    return result.code;
  }
  console.log(`Marque ${id} ${stepId} ${result.mark === null ? 'annulée' : result.mark.state}`);
  return 0;
}

function commandSujetNew(args: string[]): number {
  const { values, positionals } = parseArgs({
    args, allowPositionals: true, strict: true,
    options: {
      titre: { type: 'string' }, parcours: { type: 'string' }, notion: { type: 'string' },
      jira: { type: 'string', multiple: true }, document: { type: 'string', multiple: true }, id: { type: 'string' }, registry: { type: 'string' },
    },
  });
  if (positionals.length > 0) throw new UsageError(`argument en trop : ${positionals[0]}`);
  if (values.titre === undefined) throw new UsageError('--titre manquant : izy-os sujet new --titre <texte> --parcours <id>');
  if (values.parcours === undefined) throw new UsageError('--parcours manquant : izy-os sujet new --titre <texte> --parcours <id>');
  const registry = loadPosteRegistry(values.registry ? path.resolve(values.registry) : defaultRegistry());
  const known = (registry.journeys ?? []).map((journey) => journey.id);
  if (!SUBJECT_ID_PATTERN.test(values.parcours) || !known.includes(values.parcours)) {
    console.error(`parcours inconnu : ${JSON.stringify(values.parcours.slice(0, 80))} (${known.length > 0 ? `connus : ${known.join(', ')}` : 'aucun parcours déclaré'})`);
    return 2;
  }
  const documents: SubjectDocument[] = [];
  for (const [index, raw] of (values.document ?? []).entries()) {
    const parsed = parseDocumentOption(raw);
    if ('error' in parsed) {
      console.error(`document ${index + 1} : ${parsed.error}`);
      return 2;
    }
    documents.push(parsed);
  }
  const created = createSubject(
    { title: values.titre, journeyId: values.parcours, notion: values.notion ?? null, jira: splitJira(values.jira), documents, ...(values.id !== undefined && { id: values.id }) },
    { knownJourney: (id) => known.includes(id) },
  );
  if (!created.ok) {
    console.error(created.error);
    return created.code === 'io' ? 1 : 2;
  }
  console.log(`Sujet ${created.subject.id}`);
  console.log(created.file);
  return 0;
}

function commandSujetList(args: string[]): number {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, strict: true, options: { json: { type: 'boolean', default: false } } });
  if (positionals.length > 0) throw new UsageError(`argument en trop : ${positionals[0]}`);
  const listing = listSubjects();
  const problems = listing.invalid.length > 0 || listing.issues.length > 0;
  if (values.json) {
    process.stdout.write(JSON.stringify({ subjects: listing.subjects, invalid: listing.invalid, issues: listing.issues }, null, 2) + '\n');
    return problems ? 1 : 0;
  }
  // Actifs d'abord, puis par id.
  const ordered = [...listing.subjects].sort((a, b) => Number(a.status === 'clos') - Number(b.status === 'clos') || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const rows = ordered.map((subject) => [subject.id, subject.status, subject.journeyId, subject.jira.join(','), subject.title]);
  const header = ['ID', 'STATUT', 'PARCOURS', 'JIRA', 'TITRE'];
  const widths = header.map((title, column) => Math.max(title.length, ...rows.map((row) => row[column].length)));
  const line = (cells: string[]) => cells.map((cell, column) => cell.padEnd(widths[column])).join('  ').trimEnd();
  if (rows.length === 0) console.log('(aucun sujet)');
  else {
    console.log(line(header));
    for (const row of rows) console.log(line(row));
  }
  for (const invalid of listing.invalid) console.error(`Sujet illisible : ${invalid.id} (${invalid.error})`);
  for (const issue of listing.issues) console.error(`Problème : ${issue}`);
  return problems ? 1 : 0;
}

/** Délai de lecture de la consigne sur l'entrée standard (`IZY_OS_STDIN_TIMEOUT_MS`, défaut 10 s). */
const DEFAULT_STDIN_TIMEOUT_MS = 10_000;

/**
 * Octets de la consigne : `--prompt-file` (fichier ordinaire de 64 Ko au plus, stdin alors non lu), sinon l'entrée
 * standard quand ce n'est pas un terminal, lue jusqu'à EOF (arrêt au-delà de 64 Ko + 1 octet) en 10 s au plus.
 * Mode autorisation (`limit` 8 Ko) : la précision est facultative, un terminal sans fichier donne zéro octet.
 */
async function readPromptBytes(promptFile: string | undefined, limit: PromptLimit = PROMPT_LIMIT): Promise<PromptBytes> {
  if (promptFile !== undefined) {
    const file = path.resolve(promptFile);
    let stats;
    try {
      stats = statSync(file);
    } catch {
      return { error: `--prompt-file introuvable : ${file}` };
    }
    if (!stats.isFile()) return { error: `--prompt-file n’est pas un fichier ordinaire : ${file}` };
    if (stats.size > limit.bytes) return { error: limit.label };
    return { bytes: readFileSync(file) };
  }
  if (process.stdin.isTTY) return limit.optional ? { bytes: new Uint8Array() } : { error: 'consigne absente : --prompt-file <chemin>, ou consigne sur l’entrée standard' };
  const timeoutMs = readPositiveInt('IZY_OS_STDIN_TIMEOUT_MS', DEFAULT_STDIN_TIMEOUT_MS);
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let size = 0;
    const done = (result: PromptBytes) => {
      clearTimeout(timer);
      process.stdin.removeAllListeners('data');
      process.stdin.removeAllListeners('end');
      process.stdin.removeAllListeners('error');
      process.stdin.pause();
      process.stdin.unref?.();
      resolve(result);
    };
    const timer = setTimeout(() => done({ error: `consigne non reçue : entrée standard restée ouverte ${Math.round(timeoutMs / 1000)} s` }), timeoutMs);
    process.stdin.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit.bytes) {
        done({ error: limit.label });
        return;
      }
      chunks.push(chunk);
    });
    process.stdin.once('end', () => done({ bytes: Buffer.concat(chunks) }));
    process.stdin.once('error', (error) => done({ error: `entrée standard illisible : ${error.message}` }));
  });
}

/**
 * `izy-os continue <id>` (ADR-0012) : reprend la session claude d'un run fini par `--resume --fork-session`, avec
 * une consigne lue sur `--prompt-file` ou l'entrée standard. Ordre : forme de l'id, existence, markOrphan, consigne,
 * registre, préconditions, instantané, lancement par la file. Toute précondition non remplie → code 2, aucun run.
 * `--allow 1,3` (ADR-0015) : Autoriser et continuer un run A_VALIDER, consigne générée (src/runs/authorize.ts) ; tout
 * refus porte alors le préfixe « Autoriser impossible : ». `--auto --expect` (ADR-0047) : geste automatique, rien lu sur
 * l'entrée standard, préfixe « Automatique impossible : ». Les contrôles et le plan vivent dans src/runs/suite.ts (#191) ;
 * ici, le parsing, la lecture de la consigne, l'affichage et le lancement.
 */
async function commandContinue(args: string[], argv: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    strict: true,
    options: {
      detach: { type: 'boolean', default: false },
      'prompt-file': { type: 'string' },
      registry: { type: 'string' },
      allow: { type: 'string' },
      expect: { type: 'string' },
      auto: { type: 'boolean', default: false },
    },
  });
  const [id, ...extra] = positionals;
  if (!id) throw new UsageError('id manquant : izy-os continue <id>');
  if (extra.length > 0) throw new UsageError(`argument en trop : ${extra[0]}`);
  // Genre de suite (src/runs/suite.ts) : --auto (ADR-0047) passe avant --allow (ADR-0015), sinon Continuer (ADR-0012).
  const kind: SuiteKind = values.auto ? 'auto' : values.allow !== undefined ? 'autoriser' : 'continuer';
  const outcome = await planSuite(kind, id, {
    ...(values.allow !== undefined && { allow: values.allow }), ...(values.expect !== undefined && { expect: values.expect }),
    ...(values['prompt-file'] !== undefined && { promptFile: values['prompt-file'] }),
    readPrompt: (limit) => readPromptBytes(values['prompt-file'], limit),
  }, {
    loadActions: () => loadPosteRegistry(values.registry ? path.resolve(values.registry) : defaultRegistry()).actions,
    warn: (line) => console.error(line),
  });
  if (!outcome.ok) {
    console.error(outcome.message);
    return 2;
  }
  const { plan } = outcome;
  return launchRun(plan.snapshot, plan.params, { argv, cwd: process.cwd(), detached: values.detach === true }, {
    prebuilt: true, link: plan.link, guard: plan.guard,
  });
}

/**
 * `izy-os autonomie` (ADR-0047) : seul écrivain d'`autonomie.json`, sous le verrou de la file. Codes : 0 écrit ou déjà
 * dans cet état, 2 refus « Autonomie impossible : » ou erreur d'usage, 1 verrou non obtenu ou écriture impossible.
 */
async function commandAutonomie(args: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args, allowPositionals: true, strict: true,
    options: {
      niveau: { type: 'string' }, accorder: { type: 'string' }, retirer: { type: 'string' }, pause: { type: 'string' },
      registry: { type: 'string' },
    },
  });
  const change = parseAutonomyArgs({ positionals, niveau: values.niveau, accorder: values.accorder, retirer: values.retirer, pause: values.pause });
  if ('error' in change) throw new UsageError(change.error);
  const registry = loadPosteRegistry(values.registry ? path.resolve(values.registry) : defaultRegistry());
  try {
    return await withQueueLock(() => runAutonomyChange(change, registry.actions));
  } catch (error) {
    if (!(error instanceof LockTimeoutError)) throw error;
    console.error(`${AUTONOMY_PREFIX}file d'attente occupée : verrou non obtenu`);
    return 1;
  }
}

/**
 * `izy-os fournisseur` (#11) : seul écrivain de `fournisseurs.json`, sous le verrou de la file. Codes : 0 écrit ou déjà
 * dans cet état, 2 refus « Fournisseur impossible : » ou erreur d'usage, 1 verrou non obtenu ou écriture impossible.
 */
async function commandFournisseur(args: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args, allowPositionals: true, strict: true,
    options: { dossier: { type: 'string' }, registry: { type: 'string' } },
  });
  const parsed = parseProviderArgs({ positionals, dossier: values.dossier });
  if ('error' in parsed) throw new UsageError(parsed.error);
  return await runProviderDecision(parsed.dir, parsed.decision, { registryFile: values.registry ? path.resolve(values.registry) : defaultRegistry() });
}

/**
 * `izy-os diagnostic` (#223, ADR-0063) : étage Node du diagnostic du poste, en lecture seule. Le JSON sort en ASCII pur :
 * Test-Station.ps1 lit la sortie dans la page de code de la console.
 */
async function commandDiagnostic(args: string[]): Promise<number> {
  const { values } = parseArgs({
    args, strict: true,
    options: { json: { type: 'boolean', default: false }, 'app-desktop': { type: 'boolean', default: false }, 'copie-virtuelle-claude': { type: 'boolean', default: false } },
  });
  const config = currentConfig();
  const result = await diagnose({
    root: IZY_OS_ROOT,
    appDesktop: values['app-desktop'],
    virtualClaude: values['copie-virtuelle-claude'],
    env: process.env,
    config,
    registry: () => loadPosteRegistry(defaultRegistry()),
    consent: () => readConsent(),
    dashboard: () => {
      const dist = defaultDistDir();
      if (!existsSync(path.join(dist, 'index.html'))) return 'absent';
      return isDashboardStale(dist, path.join(IZY_OS_ROOT, 'web')) ? 'perime' : 'ok';
    },
    tasks: async () => parseTasks(await readWithPowerShell(validFolders(foldersFromEnv()).folders).output),
    health: async (port) => {
      try {
        const response = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(5000) });
        return response.ok ? parseHealth(await response.json()) : null;
      } catch {
        return null;
      }
    },
    head: () => headCommit(IZY_OS_ROOT),
    claude: () => findClaude(),
    exists: existsSync,
    now: Date.now,
  });
  if (values.json) process.stdout.write(`${asciiJson(result)}
`);
  else for (const line of diagnosticLines(result)) console.log(line);
  return hasBlocking(result.controles) ? 1 : 0;
}

/**
 * `izy-os config ajouter` (#49, D495) : seul écrivain programmatique de config.yaml ; ajoute une clé absente, ne change
 * jamais une clé réglée. Codes : 0 écrit ou déjà à cette valeur, 3 déjà réglée autrement, 2 refus ou usage, 1 écriture.
 */
async function commandConfig(args: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args, allowPositionals: true, strict: true,
    options: { json: { type: 'boolean', default: false }, fichier: { type: 'string' } },
  });
  const [verb, key, value, ...extra] = positionals;
  if (verb !== 'ajouter') throw new UsageError(verb ? `sous-commande inconnue : config ${verb.slice(0, 40)}` : 'sous-commande attendue : config ajouter <clé> <valeur>');
  const usage = 'izy-os config ajouter <clé> <valeur> [--json] | izy-os config ajouter <clé> --fichier <valeur.json>';
  if (key === undefined) throw new UsageError(usage);
  if (values.fichier !== undefined) {
    if (value !== undefined || values.json) throw new UsageError(`--fichier porte la valeur : ni valeur ni --json en plus (${usage})`);
    return await runConfigAdd(key, null, { valueFile: path.resolve(values.fichier) });
  }
  if (value === undefined) throw new UsageError(usage);
  if (extra.length > 0) throw new UsageError(`argument en trop : ${extra[0]!.slice(0, 40)}`);
  return await runConfigAdd(key, value, { json: values.json });
}

/**
 * `izy-os installation verifier` (#49, D497) : preuve de fin d'installation, en lecture seule. Codes : 0 validée, 1 pas
 * encore (run absent, en cours, raté, Planificateur illisible), 2 erreur d'usage.
 */
async function commandInstallation(args: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args, allowPositionals: true, strict: true,
    options: { depuis: { type: 'string' }, action: { type: 'string' }, attendre: { type: 'string' }, json: { type: 'boolean', default: false }, registry: { type: 'string' } },
  });
  const [verb, ...extra] = positionals;
  if (verb !== 'verifier') throw new UsageError(verb ? `sous-commande inconnue : installation ${verb.slice(0, 40)}` : 'sous-commande attendue : installation verifier');
  if (extra.length > 0) throw new UsageError(`argument en trop : ${extra[0]!.slice(0, 40)}`);
  const since = values.depuis === undefined ? Number.NaN : Date.parse(values.depuis);
  if (!/^\d{4}-\d{2}-\d{2}T/.test(values.depuis ?? '') || Number.isNaN(since)) throw new UsageError('--depuis <horodatage ISO 8601> attendu (Get-Date -Format o)');
  if (since > Date.now() + 60_000) throw new UsageError('--depuis : horodatage dans le futur');
  if (values.action === undefined) throw new UsageError('--action <action légère lancée depuis le dashboard> attendue');
  const minutes = values.attendre === undefined ? 0 : Number(values.attendre);
  if (!Number.isInteger(minutes) || minutes < 0 || minutes > 120) throw new UsageError('--attendre : nombre entier de minutes de 0 à 120');
  const registry = loadPosteRegistry(values.registry ? path.resolve(values.registry) : defaultRegistry());
  const actions = registry.actions.map((action) => action.id);
  if (!actions.includes(values.action)) throw new UsageError(`--action : ${values.action.slice(0, 64)} n'est pas une action du registre du poste`);
  const config = currentConfig().values;
  const systemRoot = process.env.SystemRoot ?? process.env.windir ?? 'C:\\Windows';
  return await runInstallCheck({
    since, light: values.action, port: config.port, actions, attendreMs: minutes * 60_000,
    readRoutines: async () => {
      // Un dossier de planification hors des dossiers lus donnerait une liste vide, donc une validation sans routine.
      const folders = foldersFromEnv();
      const unavailable = scheduleFolderProblem(config.scheduleFolder, folders);
      if (unavailable !== null) throw new Error(unavailable);
      let output: string;
      try {
        output = await readWithPowerShell(validFolders(folders).folders).output;
      } catch (error) {
        throw new Error(`Planificateur illisible (${error instanceof Error ? error.message.slice(0, 200) : 'erreur'})`);
      }
      return routinesFromTasks(parseTasks(output), config.scheduleFolder, systemRoot);
    },
    readRuns: () => runsSince(runsDir(), since),
    now: Date.now, sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    json: values.json, log: (line) => console.log(line),
  });
}

/**
 * `izy-os mise-a-jour` (#50, D505) : les garde-fous de la porte « mise à jour » d'INSTALL.md. Codes : voir l'aide ;
 * 2 aussi pour une erreur d'usage.
 */
async function commandUpdate(args: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args, allowPositionals: true, strict: true,
    options: { attendre: { type: 'string' }, json: { type: 'boolean', default: false } },
  });
  const [verb, ...extra] = positionals;
  if (verb !== 'verifier' && verb !== 'appliquer' && verb !== 'redemarrer') {
    throw new UsageError(verb ? `sous-commande inconnue : mise-a-jour ${verb.slice(0, 40)} (mise-a-jour verifier|appliquer|redemarrer)` : 'sous-commande attendue : mise-a-jour verifier|appliquer|redemarrer');
  }
  if (extra.length > 0) throw new UsageError(`argument en trop : ${extra[0]!.slice(0, 40)}`);
  if (values.json && verb !== 'verifier') throw new UsageError('--json va avec mise-a-jour verifier');
  if (values.attendre !== undefined && verb === 'verifier') throw new UsageError('--attendre va avec mise-a-jour appliquer ou redemarrer');
  const minutes = values.attendre === undefined ? 0 : Number(values.attendre);
  if (!Number.isInteger(minutes) || minutes < 0 || minutes > 120) throw new UsageError('--attendre : nombre entier de minutes de 0 à 120');
  const config = currentConfig().values;
  const deps = systemUpdateDeps({
    root: IZY_OS_ROOT, port: config.port, scheduleFolder: config.scheduleFolder, runsDir: runsDir(),
    providers: () => (loadPosteRegistry(defaultRegistry()).providers ?? [])
      .filter((provider) => provider.state === 'charge').map((provider) => ({ nom: provider.name, dossier: provider.dir })),
    readTasks: async () => parseTasks(await readWithPowerShell(validFolders(foldersFromEnv()).folders).output),
    folderProblem: scheduleFolderProblem(config.scheduleFolder, foldersFromEnv()),
    dashboardState: () => {
      const dist = defaultDistDir();
      if (!existsSync(path.join(dist, 'index.html'))) return 'absent';
      return isDashboardStale(dist, path.join(IZY_OS_ROOT, 'web')) ? 'perime' : 'ok';
    },
    attendreMs: minutes * 60_000, json: values.json, log: (line) => console.log(line),
  });
  if (verb === 'verifier') return await runUpdateCheck(deps);
  if (verb === 'appliquer') return await runUpdateApply(deps);
  return await runRestart(deps);
}

/**
 * `izy-os schedule` (ADR-0051) : seul écrivain des tâches du Planificateur, sous le verrou nommé `schedule`. Codes : 0 fait,
 * 2 refus « Planification impossible : » ou erreur d'usage, 1 verrou non obtenu ou échec technique.
 */
async function commandSchedule(args: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args, allowPositionals: true, strict: true,
    options: {
      modele: { type: 'string' }, heure: { type: 'string' }, jours: { type: 'string' }, semaines: { type: 'string' }, heures: { type: 'string' },
      debut: { type: 'string' }, fin: { type: 'string' }, param: { type: 'string', multiple: true }, registry: { type: 'string' },
    },
  });
  const parsed = parseScheduleArgs({ positionals, ...values });
  if ('error' in parsed) throw new UsageError(parsed.error);
  const registry = loadPosteRegistry(values.registry ? path.resolve(values.registry) : defaultRegistry());
  const config = currentConfig().values;
  const folders = foldersFromEnv();
  let lock;
  try {
    lock = await acquireQueueLock({ name: 'schedule' });
  } catch (error) {
    if (!(error instanceof LockTimeoutError)) throw error;
    console.error(`${SCHEDULE_PREFIX}une autre planification est en cours : verrou non obtenu`);
    return 1;
  }
  try {
    return await runScheduleOp(parsed.actionId, parsed.op, {
      actions: registry.actions, scheduleFolder: config.scheduleFolder, taskFolders: folders,
      context: { systemRoot: process.env.SystemRoot ?? process.env.windir ?? 'C:\\Windows', nodePath: process.execPath, root: IZY_OS_ROOT },
      read: async () => parseTasks(await readWithPowerShell(folders).output),
      write: powerShellWriter(),
      now: () => new Date(),
      log: (line) => console.log(line),
      error: (line) => console.error(line),
    });
  } finally {
    lock.release();
  }
}

/**
 * `izy-os suggestions` (#222, ADR-0064) : lecture seule du registre, du Planificateur et d'`autonomie.json`. Un
 * Planificateur ou un `autonomie.json` illisibles donnent des cases d'état inconnu, jamais un échec : code 0.
 */
async function commandSuggestions(args: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args, allowPositionals: true, strict: true,
    options: { json: { type: 'boolean', default: false }, registry: { type: 'string' } },
  });
  if (positionals.length > 0) throw new UsageError(`argument en trop : ${positionals[0]!.slice(0, 40)}`);
  const registryFile = values.registry ? path.resolve(values.registry) : undefined;
  const registry = loadPosteRegistry(registryFile ?? defaultRegistry());
  const config = currentConfig().values;
  const folders = foldersFromEnv();
  const unavailable = scheduleFolderProblem(config.scheduleFolder, folders);
  let tasks: ScheduledTask[] | null = [];
  let taskError: string | null = null;
  if (unavailable === null && registry.actions.some((action) => action.suggestion?.cadence !== undefined)) {
    try {
      tasks = parseTasks(await readWithPowerShell(folders).output);
    } catch (error) {
      tasks = null;
      taskError = `Planificateur illisible (${error instanceof Error ? error.message.slice(0, 200) : 'erreur'})`;
    }
  }
  const report = buildSuggestions({
    actions: registry.actions, tasks, taskError, autonomy: readAutonomy(),
    context: {
      scheduleFolder: config.scheduleFolder, systemRoot: process.env.SystemRoot ?? process.env.windir ?? 'C:\\Windows', unavailable,
      nodePath: process.execPath, root: IZY_OS_ROOT,
    },
    ...(registryFile !== undefined && { registryFile }),
  });
  if (values.json) process.stdout.write(JSON.stringify(report, null, 2) + '\n');
  else for (const line of formatSuggestions(report)) console.log(line);
  return 0;
}

/** `izy-os prune [--dry-run]` (ADR-0028) : plan pur sur l'inventaire de runs/, puis exécution sauf essai à blanc. */
async function commandPrune(args: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args, allowPositionals: true, strict: true,
    options: { 'dry-run': { type: 'boolean', default: false }, 'max-deletes': { type: 'string' } },
  });
  if (positionals.length > 0) throw new UsageError(`argument en trop : ${positionals[0]}`);
  const rawMax = values['max-deletes'];
  if (rawMax !== undefined && !/^\d{1,6}$/.test(rawMax)) throw new UsageError(`--max-deletes : entier attendu, reçu « ${rawMax} »`);
  const config = currentConfig().values;
  // La passe lancée par l'action prune-runs est elle-même un run EN_COURS : ni examinée, ni comptée parmi les écartés.
  const self = process.env.IZY_OS_RUN_ID;
  const plan = planRetention(scanRetention(), {
    now: Date.now(),
    policy: { compressAfterDays: config.retentionCompressAfterDays, deleteAfterDays: config.retentionDeleteAfterDays },
    host: hostname(),
    selfRunId: self !== undefined && isRunIdShape(self) ? self : null,
    ...(rawMax !== undefined && { maxDeletes: Number(rawMax) }),
  });
  if (values['dry-run']) {
    for (const line of dryRunLines(plan)) console.log(line);
    return 0;
  }
  const report = await executeRetention(plan);
  for (const line of reportLines(plan, report)) console.log(line);
  return isPartial(plan, report) ? 1 : 0;
}

function commandMarks(args: string[]): number {
  const { values } = parseArgs({ args, options: { since: { type: 'string' }, provider: { type: 'string' } } });
  const filter = parseMarkFilter(values.since, values.provider);
  if ('error' in filter) throw new UsageError(filter.error);
  console.log(JSON.stringify(exportMarks(filter), null, 2));
  return 0;
}

function commandShow(args: string[]): number {
  const [id] = args;
  if (!id) throw new UsageError('id manquant : izy-os show <id>');
  if (!existsSync(runPath(id, 'meta.json'))) {
    console.error(`Run introuvable : ${runPath(id)}`);
    return 2;
  }
  const meta = markOrphan(id);
  console.log(JSON.stringify(meta, null, 2));
  const report = runPath(id, 'report.md');
  if (existsSync(report)) console.log('\n' + readFileSync(report, 'utf8'));
  return 0;
}

/**
 * `izy-os stop <id>` : même pré-filtre d'id que le serveur, puis existence du run, markOrphan (un worker mort ne
 * reçoit pas de demande), puis requestStop. Le CLI n'écrit que stop.request ; le worker écrit ARRETE (ADR-0011).
 */
function commandStop(args: string[]): number {
  const [id, ...extra] = args;
  if (!id) throw new UsageError('id manquant : izy-os stop <id>');
  if (extra.length > 0) throw new UsageError(`argument en trop : ${extra[0]}`);
  if (!isRunIdShape(id)) {
    console.error(`Id de run invalide : ${JSON.stringify(id.length > 80 ? `${id.slice(0, 80)}…` : id)}`);
    return 2;
  }
  if (!existsSync(runPath(id, 'meta.json'))) {
    console.error(`Run introuvable : ${runPath(id)}`);
    return 2;
  }
  const meta = markOrphan(id);
  if (isFinal(meta.status)) {
    console.log(`Run déjà terminé : ${meta.status}${meta.cause ? ` — ${meta.cause}` : ''}`);
    return 1;
  }
  // Run d'une autre machine (runs/ synchronisé) : son worker ne tourne pas ici, aucun stop.request n'est écrit.
  if (isForeignHost(meta)) {
    console.error(`Run d’une autre machine (${meta.host}) : il se stoppe depuis cette machine-là.`);
    return 1;
  }
  if (requestStop(id, 'terminal') === 'exists') {
    console.log(`Arrêt déjà demandé : ${id}`);
    return 0;
  }
  console.log(`Arrêt demandé : ${id}`);
  return 0;
}

async function commandServe(args: string[]): Promise<number> {
  const { values } = parseArgs({
    args,
    options: {
      port: { type: 'string' },
      registry: { type: 'string' },
    },
  });
  // Sans --port : `port` de la configuration, déjà validé (1024 à 65535), 4680 sans configuration.
  const port = values.port === undefined ? currentConfig().values.port : Number(values.port);
  if (values.port !== undefined && (!/^\d{1,5}$/.test(values.port) || port > 65_535)) {
    throw new UsageError(`port invalide : ${values.port}`);
  }
  let handle;
  try {
    handle = await startServer({ port, ...(values.registry !== undefined && { registryFile: path.resolve(values.registry) }) });
  } catch (error) {
    // Port pris (1) ou dashboard absent (2) : message seul, sans trace de pile.
    if (error instanceof ServeError) {
      console.error(error.message);
      return error.exitCode;
    }
    throw error;
  }
  await untilSignal(handle);
  return 0;
}

/**
 * `izy-os cloud` (ADR-0056) : `paquet` écrit les paquets (seul écrivain), `preparer` le corps d'une routine. Rien
 * n'est envoyé à claude.ai.
 */
function commandCloud(args: string[]): number {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, strict: true, options: { horaire: { type: 'string' }, registry: { type: 'string' } } });
  const [sub, actionId, ...extra] = positionals;
  if (extra.length > 0) throw new UsageError(`argument en trop : ${extra[0]}`);
  if (actionId !== undefined && !/^[a-z0-9-]+$/.test(actionId)) throw new UsageError(`action « ${actionId.slice(0, 40)} » invalide`);
  const registry = loadPosteRegistry(values.registry ? path.resolve(values.registry) : defaultRegistry());
  if (sub === 'paquet') {
    if (values.horaire !== undefined) throw new UsageError('--horaire va avec cloud preparer');
    if (currentConfig().values.cloudDropPage === null) {
      console.log('cloudDropPage absente de la configuration : déport cloud coupé, aucun paquet.');
      return 0;
    }
    if (actionId !== undefined && !registry.actions.some((action) => action.id === actionId && action.runner === 'claude' && action.cloud === true)) {
      console.error(`« ${actionId} » n'est pas une action cloud: true du registre`);
      return 2;
    }
    const results = writePacks(registry, actionId ?? null);
    if (results.length === 0) console.log('Aucune action cloud: true au registre.');
    for (const result of results) (result.ok ? console.log : console.error)(`${result.action} : ${result.message}`);
    return results.every((result) => result.ok) ? 0 : 1;
  }
  if (sub === 'preparer') {
    if (actionId === undefined) throw new UsageError('cloud preparer <action> --horaire "<cron>"');
    if (values.horaire === undefined) throw new UsageError('--horaire obligatoire');
    const action = registry.actions.find((candidate) => candidate.id === actionId);
    if (!action) {
      console.error(`action « ${actionId} » absente du registre`);
      return 2;
    }
    if (action.runner !== 'claude' || action.cloud !== true) {
      console.error(`« ${actionId} » n'est pas une action cloud: true du registre`);
      return 2;
    }
    try {
      const file = writeRoutine(action, values.horaire);
      console.log(`Corps de la routine « ${routineName(action.id)} » écrit : ${file}`);
      console.log('À créer ou mettre à jour depuis une session Claude (RemoteTrigger), après relecture.');
      return 0;
    } catch (error) {
      console.error(`Préparation impossible : ${(error as Error).message}`);
      return 2;
    }
  }
  throw new UsageError(sub ? `sous-commande cloud inconnue : ${sub}` : 'cloud paquet | cloud preparer');
}

/**
 * `izy-os pieces rattraper [--registry <f>] [--] <id>` (#250) : remplit `meta.outputs` d'un run terminé qui n'en a pas, depuis
 * l'action courante du registre et la fenêtre fermée du run. Code 0 et `Pièces rattrapées : <n>` ; refus motivé
 * `Rattrapage impossible : <raison>` sur stderr (code 2).
 */
function commandPieces(args: string[]): number {
  const [sub, ...rest] = args;
  if (sub !== 'rattraper') throw new UsageError(sub ? `sous-commande inconnue : pieces ${sub}` : 'sous-commande attendue : pieces rattraper');
  const { values, positionals } = parseArgs({ args: rest, allowPositionals: true, strict: true, options: { registry: { type: 'string' } } });
  const form = 'izy-os pieces rattraper [--] <id>';
  if (positionals.length < 1) throw new UsageError(`id de run manquant : ${form}`);
  if (positionals.length > 1) throw new UsageError(`argument en trop : ${positionals[1]}`);
  const id = positionals[0];
  if (!isRunIdShape(id)) throw new UsageError(`id de run invalide : ${JSON.stringify(id.length > 80 ? `${id.slice(0, 80)}…` : id)}`);
  const result = rattraperPieces(id, loadPosteRegistry(values.registry ? path.resolve(values.registry) : defaultRegistry()));
  if (!result.ok) {
    console.error(`Rattrapage impossible : ${result.reason}`);
    return 2;
  }
  console.log(`Pièces rattrapées : ${result.count}`);
  return 0;
}

async function main(argv: string[]): Promise<number> {
  const [command, ...rest] = argv;
  if (command === '-h' || command === '--help') {
    console.log(USAGE);
    return 0;
  }
  // Configuration invalide (ADR-0026) : signalée, jamais bloquante, sur la console du serveur seule (`serve`). Les autres
  // commandes restent muettes : le launcher lit le premier paragraphe de leur stderr (usageMessage, translateCliExit), un
  // avertissement de configuration y remplacerait un refus ; la configuration se lit dans /api/health.
  if (command === 'serve') for (const line of configConsoleLines(currentConfig())) console.error(line);
  try {
    switch (command) {
      case 'actions':
        return commandActions(rest);
      case 'run':
        return await commandRun(rest, argv);
      case 'continue':
        return await commandContinue(rest, argv);
      case 'sujet':
        return await commandSujet(rest);
      case 'autonomie':
        return await commandAutonomie(rest);
      case 'fournisseur':
        return await commandFournisseur(rest);
      case 'suggestions':
        return await commandSuggestions(rest);
      case 'schedule':
        return await commandSchedule(rest);
      case 'diagnostic':
        return await commandDiagnostic(rest);
      case 'config':
        return await commandConfig(rest);
      case 'installation':
        return await commandInstallation(rest);
      case 'mise-a-jour':
        return await commandUpdate(rest);
      case 'show':
        return commandShow(rest);
      case 'stop':
        return commandStop(rest);
      case 'marks':
        return commandMarks(rest);
      case 'prune':
        return await commandPrune(rest);
      case 'cloud':
        return commandCloud(rest);
      case 'pieces':
        return commandPieces(rest);
      case 'serve':
        return await commandServe(rest);
      case '__worker':
        await runWorker(rest[0]);
        // Sortie franche après l'écriture finale : un enfant qui ne répond plus ne garde pas le worker vivant.
        process.exit(0);
      default:
        console.error(command ? `Commande inconnue : ${command}\n` : '');
        console.error(USAGE);
        return 2;
    }
  } catch (error) {
    // Erreur d'usage : parseArgs (option inconnue, valeur manquante) ou arguments de run/show/serve.
    if (error instanceof UsageError || (error as { code?: string }).code?.startsWith('ERR_PARSE_ARGS')) {
      console.error(`${(error as Error).message}\n\n${USAGE}`);
      return 2;
    }
    throw error;
  }
}

process.exitCode = await main(process.argv.slice(2));
