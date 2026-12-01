# #44 — Échelle d'autonomie par action : plan court

**But :** une action promue par Arnaud passe ses réponses (et, sur accord explicite par outil, ses autorisations) sans geste de sa part ; une écriture externe sans accord reste à « toujours demander ».

**Spec :** ADR-0047 (D238 à D246, grilling du 1er décembre 2026) ; ADR-0039 (marque `qualite`, série) ; ADR-0015, ADR-0022, ADR-0023 (autorisations) ; ADR-0025 (réponses).

**Branche :** AgenticOS `feat/44-autonomie` (worktree `C:\dev\agenticos-44`, tiré d'`origin/main`). AgentPO ne change pas.

## Lots (tests d'abord)

1. **Fichier et règles, pur** — `src/autonomy/file.ts` (lecture revalidée d'`autonomie.json`, échec fermé, écriture d'un état) et `src/autonomy/rules.ts` (`effectiveLevel` : niveau, `depuis`, suspension à 2 écarts d'affilée après `depuis`, pause ; `autoGesture` : réponses `reco` / `plus-tard` / bloquante sans reco = rien ; autorisation tout ou rien sur accords ∩ registre ∩ instantané ; borne de 2 gestes par lignée). Tests : chaque niveau, suspension aux bords, marques forgées, fichier illisible, accord sur outil retiré, borne.
2. **CLI `agenticos autonomie`** — `src/cli.ts`, `src/autonomy/command.ts` : `--niveau`, `--accorder`, `--retirer`, `--pause`, verrou de la file, écriture atomique, refus d'écraser un fichier illisible, contrôle registre. Tests de la commande.
3. **`agenticos continue --auto`** — `src/runs/auto.ts`, `src/cli.ts` : recalcul complet sous verrou, chemins réponses (`answersPrompt`) et autorisation (`prepareAuthorization`, `allow` = tout l'accordable), champ `auto` du `meta.json` de la suite (`createRun`, `normalizeMeta`). **Tests de garde** : aucun outil accordé sans accord enregistré (fichier sans accord, accord sur outil hors registre, outil hors instantané, pause, suspendue) ; les règles passées au faux claude sont les chaînes du registre.
4. **Worker** — `src/runs/worker.ts` : en fin de run, lecture, calcul, lancement détaché de `continue --auto`, `autoFollowUp` dans son `meta.json`, texte du toast. **Test de garde** : action sans entrée = `meta.json`, consigne, `system-prompt.md` et arguments identiques (empreintes `test/fixtures/m5/`).
5. **Serveur** — `src/server/app.ts`, `launcher.ts`, `health.ts` : routes `POST /api/autonomy/:actionId` et `/api/autonomy/pause` par le launcher ; `/api/quality` enrichi (`autonomy`, `autoGestures`, `autonomyPaused`) ; erreur de santé `autonomie` ; `auto` et `autoFollowUp` exposés dans le détail d'un run.
6. **Interface** (maquette validée d'abord, skill impeccable) — fiche d'action (niveau, état, accords et dialogue à deux clics), écran Qualité (badge, « Passer en automatique »), page du run (trace), accueil et « À décider » (pause, gestes du jour).
7. **Docs** — guide utilisateur (écrans, `autonomie.json`, CLI), PRD R130 et suivantes, `CLAUDE.md` (invariant « seul écrivain d'`autonomie.json` »), `.paul/STATE.md`, roadmap.

## Fin

Revue indépendante du diff (opus) et revue de sécurité (droit accordé sans clic), corrections dans le même lot, un seul `npm run ci` lancé seul, veille bloquée, puis push et PR. Preuve réelle : Arnaud passe `product-spec` en automatique, lance un run ; le CR de la suite automatique est lu, et la proposition Jira reste dans « À décider ».
