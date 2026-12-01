# #133 Choisir les pièces jointes d'un sujet au lancement — plan d'implémentation

> **Pour les agents d'exécution :** sous-skill requis : superpowers:subagent-driven-development. Cases `- [ ]` pour le suivi.

**But :** au lancement d'une action `contexte_sujet`, Arnaud coche les pièces du sujet qui partent avec le run ; le bloc de la consigne ne cite que celles-là ; `contexte_sujet` devient permis avec `skill` ; les actions d'AgentPO, d'AgentQA et de specs-reader déclarent la clé.

**Architecture :** la sélection (`pj:<nom>` / `lien:<url>`) traverse `POST /api/runs` → `agenticos run --piece=…` → champ de lien `meta.subjectPieces` → worker, qui la revalide contre le sujet au moment du run et la passe à `subjectContextFor`. Rejouer et les suites la reprennent du `meta.json` d'origine, revalidée.

**Stack :** Node 24 + TypeScript, Hono, React + Vite. Tests `node --test`.

**Spec :** `docs/adr/0045-choix-des-pieces-jointes-au-lancement.md` (fait foi), ADR-0044 pour le contexte existant. Issue #133.

## Global Constraints

- Action sans `contexte_sujet`, ou run sans pièce : instantané, consigne, `system-prompt.md`, `meta.json`, arguments `claude` identiques à l'octet ; `test/fixtures/m5/` inchangé (`test/runner-traitees.test.ts`, `test/todo-run.test.ts`).
- `meta.subjectPieces` écrit seulement s'il n'est pas vide ; relu = donnée modifiable, revalidée ; jamais dans la ligne de commande de `claude`.
- `--piece=<entrée>` toujours collé à son option ; 50 entrées au plus ; motifs : `pj:` suivi d'un nom de fichier listé, `lien:` suivi d'une URL http(s) présente dans `documents`.
- Rien en dur (ADR-0026), aucune clé de configuration nouvelle. Le serveur n'écrit rien dans `sujets/`.
- Un implémenteur ne commite pas ; il ne lance que ses tests (`node --test test/<f>.test.ts`), les empreintes M5 et `npm run typecheck`, jamais la suite entière. Pas de heredoc pour écrire du code ; l'outil Write transforme `\uXXXX` et `\r`.

## Review Focus

- Rejouer d'un run dont une pièce a été supprimée depuis : run créé, bloc sans la pièce et avec la ligne « n'existe plus ».
- `subjectPieces` modifié à la main dans un `meta.json` (chemin `..\..\x`, URL `javascript:`) : ignoré, jamais lu hors de `pj/`.
- Lien choisi seul : bloc avec le lien, aucun `--add-dir`.
- Formulaire : changer de sujet ou d'action vide la sélection ; action sans `contexte_sujet` : aucune case, aucun champ `pieces` envoyé.
- Skill nommé avec contexte : `stdin` = `/skill <arguments>` + ligne vide + bloc ; commande toujours en tête.

---

### Task 1 (lot B, AgenticOS back) — sonnet

**Files:** `src/subjects/attachments.ts` (`subjectContextFor(subjectId, pieces, dir?)`, `buildContextBlock` avec pièces disparues), `src/registry/load.ts`, `src/runs/params.ts`, `src/runners/claude.ts` (lever l'interdiction avec `skill`), `src/cli.ts` (`--piece`, répétable, validation, héritage par `--replay-of` et `continue`), `src/runs/store.ts` (`subjectPieces` dans `RunLink`, `createRun`, `normalizeMeta`), `src/runs/continue.ts` (reprise du parent), `src/runs/worker.ts`, `src/server/launcher.ts` (arguments `--piece=`), `src/server/app.ts` (`POST /api/runs` : `pieces` ; `/api/actions` expose `subjectContext: boolean` ; détail d'un run expose `subjectPieces`), tests associés.

**Interfaces produites :** `RunMeta.subjectPieces?: string[]` ; `POST /api/runs { …, subjectId, pieces?: string[] }` → 400 `{ error, code: 'pieces' }` ; `ActionView.subjectContext: boolean` ; `GET /api/runs/:id` → `subjectPieces: string[]`.

- [ ] Tests : `--piece` sans `--sujet` → 2 ; action sans `contexte_sujet` → 2 ; pièce absente → 2 ; 51 pièces → 2 ; `meta.subjectPieces` écrit seulement si non vide ; Rejouer hérite et `--piece` explicite l'emporte ; suite hérite ; worker : bloc des seules pièces choisies, `--add-dir` seulement si un fichier est choisi, aucune pièce → aucun contexte ; pièce disparue → ligne « n'existe plus » ; `meta` trafiqué ignoré ; skill nommé avec contexte → `stdin` exact ; empreintes M5 vertes ; `POST /api/runs` avec `pieces` sur action non déclarante → 400.
- [ ] Implémenter, tests verts, typecheck.

### Task 2 (lot W, web) — sonnet · en parallèle de la tâche 1, sur le contrat ci-dessus

**Files:** formulaire de lancement (`web/src/components/ActionFormView.tsx` et ce qu'il utilise), `web/src/api.ts`, modèle pur testable (`web/src/launchPiecesModel.ts` + `test/launch-pieces-model.test.ts`), CSS.

- [ ] Quand `action.subjectContext` et un sujet choisi : charger le détail du sujet (`GET /api/subjects/:id`, groupe `pj`), afficher liens puis fichiers en cases à cocher, aucune cochée, « Tout cocher / Tout décocher », taille des fichiers ; envoyer `pieces` (seulement si non vide). Changer de sujet ou d'action vide la sélection. Rejouer : pré-cocher `subjectPieces` du run d'origine encore présentes.
- [ ] Vérifier à l'écran (serveur de test du worktree, sujet avec un PDF et un lien), thème sombre, 375 px, clavier.

### Task 3 (lot P, AgentPO, AgentQA, specs-reader) — sonnet

**Files:** worktree d'AgentPO tiré de `origin/master` (`C:\dev\agentpo-133`), `.agenticos/actions.yaml` (clé sur les 16 actions de l'ADR), `scripts/lire_document.py` (racine des sujets d'iZy OS, test du script) ; AgentQA (`qa-testabilite`, worktree tiré de sa branche principale) ; `providers/specs-reader/actions.yaml` de ce dépôt (dans le worktree `C:\dev\agenticos-133`).

- [ ] Chaque manifeste se charge sans erreur (`agenticos` en lecture du registre d'un worktree) ; avertissements Write/Edit relevés et listés dans le rapport.

### Task 4 — session principale

- [ ] Revue indépendante (opus), corrections, guide, PRD, `CLAUDE.md` si besoin ; une `npm run ci` ; PR AgenticOS ; PR AgentPO et AgentQA ; fusion après accord d'Arnaud ; livraison ; preuve réelle sur le sujet Vinci (accord d'Arnaud).
