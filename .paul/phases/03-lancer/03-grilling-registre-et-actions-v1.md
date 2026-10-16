# Grilling : rechargement à chaud, dérive et les trois dernières actions V1 (plan 03-04)

Séance du 16 octobre 2026, session autonome. Interrogateur : subagent Opus en effort élevé (46 questions ; doc Claude Code
lue par un sous-agent : headless, skills, permissions, plugins). Réponses : session principale.

## Erreurs factuelles relevées dans l'ébauche

1. R4 n'est tenue qu'à moitié : les actions valides restent, mais l'erreur (fichier:ligne) ne part que sur la console du
   serveur (`serve.ts`), ni `/api/health` ni le dashboard ne l'affichent.
2. Le tick de 2 s est privé à `RunIndex` ; le sondage du journal hérité est à 5 s dans le hub. Un anti-rebond n'a pas de
   sens si chaque passage compare deux états.
3. `/specs-reader:specs-reader {{cible}}` ne serait pas en tête de l'entrée de claude (le préambule est concaténé avant,
   `claude.ts`) et le skill porte `disable-model-invocation: true` : il ne se lancerait jamais.
4. Le préambule de l'OS ne connaît que OK, PARTIEL et PANNE avant M3 : « finissent en A_VALIDER » est faux.
5. `product-spec` a pour fournisseur AgentPO dans le PRD (6.2), pas un fournisseur « skills partagés ».
6. Un paramètre ne peut pas être à la fois `text` et chemin ; `path` transformerait une clé `IDT-1` en chemin.
7. Il y aura 9 actions dans `/api/actions` (avec `brief-matinal` et `brief-etat`), pas 7.
8. Le repo specsReader n'a pas de `.claude/settings.json` : les lectures Jira viennent des réglages utilisateur.

## Rechargement à chaud (R2)

**Q. Minuteur, `fs.watch`, ou relecture à la demande ?** Relecture à la demande, sans minuteur : le registre garde la
signature `stat` (mtime, taille) de chaque fichier lu (racine, inclus, `prompt_file`) ; toute requête qui en a besoin
(`/api/actions`, `POST /api/runs`, relance, suite, palette) compare les signatures et recharge si une a changé. Coût :
une dizaine de `stat`, quelques millisecondes ; même modèle que `JournalCache`. Le hub, qui sonde déjà le journal toutes
les 5 s, compare aussi les signatures et diffuse `rescan` (événement existant, que le client traite déjà en relisant les
actions) seulement si le registre rechargé diffère (empreinte du contenu normalisé) : pas de rafale quand OneDrive touche
un mtime sans changer le contenu.

**Q. « Dernière version valide conservée » ?** Non. Le CLI relit le fichier tel qu'il est et ferait foi contre le
serveur : garder une ancienne version afficherait des actions que le CLI refuse. Le serveur montre exactement ce que le
CLI verrait : un manifeste illisible perd ses actions, et l'erreur s'affiche (fichier:ligne, depuis quand) dans l'écran
des actions et dans `/api/health`. C'est ce qui complète R4.

**Q. Qu'est-ce qui n'est pas rechargé ?** `legacy_journal` (chemin et correspondances) : rare, retiré en M5 ; un
changement demande un redémarrage, et l'écran le dit. Jamais surveillés : `.claude/settings.json`, skills, `state/`,
`runs/`. Le préambule `_statut.md` est lu au lancement par le worker, il n'a pas à l'être.

**Q. Cohérence serveur / CLI ?** Le CLI fait foi ; un code 2 donne un 400 avec son message (03-01). Les libellés des
entrées héritées et la résolution de `POST /api/runs` passent par un accesseur du registre courant, plus par une copie
figée dans `createApp`.

**Q. Formulaire ouvert dont l'action change ?** Il garde sa saisie ; au prochain rendu, un champ disparu s'affiche barré
avec « retiré du manifeste », une action disparue affiche « action retirée du registre » et désactive Lancer.

## Dérive (R3)

**Q. Où vit la configuration ?** En données dans `actions.yaml` racine, comme `legacy_journal` : `drift: [{ dir, glob,
ignore }]`. Une proposition à AgentPO (déplacer ces lignes dans son propre manifeste) accompagne celle de 02-01, mais
l'OS ne dépend pas de son adoption.

**Q. Appariement ?** Par chemin résolu (`realpath`, minuscules), quel que soit le fournisseur : une consigne est déclarée
si un `prompt_file` d'une action, valide ou non, la désigne. Une consigne référencée par une action invalide apparaît
« action invalide » (avec l'erreur), pas « non déclarée ». Sous-dossiers couverts par le glob.

**Q. Forme dans l'API ?** Un champ séparé `undeclared: [{ file, dir }]` dans la réponse de `/api/actions`, jamais mêlé aux
actions : la palette et les formulaires ne peuvent pas le lancer.

**Q. Preuve ?** Fixtures ; aujourd'hui les trois consignes d'AgentPO sont déclarées, donc aucun badge réel n'apparaîtra.

## Les trois actions (PRD 6.2) : décision qui revient à Arnaud

Constats de l'interrogateur, vérifiés sur les SKILL.md :

- **Invocation.** Une commande slash ne s'étend qu'en tête de message ; le préambule est en tête ; `specs-reader` interdit
  l'invocation par le modèle. Aucune des trois ne se lancerait en `-p` avec le runner actuel.
- **Permissions.** L'outil Skill demande une permission ; rien ne l'autorise. `specs-reader` a besoin de Bash (`node`),
  Write, de sous-agents et de la publication d'un Artifact ; `product-spec` écrit `specs/` et `journal/mesures.md` dans
  AgentPO ; le council lit le code de production hors des dossiers autorisés d'AgentPO.
- **Interactivité.** Les trois attendent une décision humaine (premier lancement, points « à trancher », « validé »
  explicite). Le comportement d'AskUserQuestion en `-p` n'est pas documenté.

Options :

1. **Statu quo** : ne pas déclarer, et le dire. Le critère de sortie M2 « chaque action V1 se lance » reste ouvert.
2. **Déclarer telles quelles** : elles « se lancent » mais échouent ou tournent jusqu'au timeout. Refusée : un bouton qui
   ment est pire que pas de bouton (section Expérience du PRD).
3. **Mode « skill » du runner claude** (recommandée) : un champ `skill` dans le manifeste ; le runner place la commande
   slash en tête de l'entrée et passe le préambule par `--append-system-prompt-file` (l'OS l'injecte toujours, seule la
   position change : précision d'ADR-0005 à écrire). Chaque action déclare ses `allowedTools` (Skill, et le strict
   nécessaire par skill) ; la consigne d'appel demande de ne poser aucune question et de lister les points à trancher
   dans le CR, et Continuer (03-03) devient la boucle de réponse. Un run de fumée réel par skill (haiku quand possible)
   prouve le chargement avant toute déclaration.

Pourquoi c'est à Arnaud : les outils à accorder à ses skills (Bash, Write, écriture dans AgentPO, accès au code de
production) élargissent des droits (ADR-0006), la consigne d'appel touche au comportement de ses skills, et la preuve
demande trois runs réels de plus que la limite fixée pour cette session. Proposition rédigée dans
`.paul/phases/03-lancer/03-proposition-actions-skills.md`.

## Décisions

| Décision | Portée |
|---|---|
| Registre relu à la demande par signatures `stat`, sans minuteur ; `rescan` diffusé si l'empreinte change | ADR-0013 |
| Aucune « dernière version valide » : le serveur montre ce que le CLI verrait ; erreurs fichier:ligne dans l'UI et `/api/health` (R4) | ADR-0013 |
| Dérive en données (`drift` racine), appariement par chemin résolu, champ `undeclared` séparé | ADR-0013 |
| 03-04 découpé : 03-04a (R2, R3, R4) planifiable ; 03-04b (3 actions) en attente de la décision d'Arnaud sur l'option 3 | Plan |
