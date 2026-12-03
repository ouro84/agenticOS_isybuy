# #45 — Garde-fous des départs automatiques : plan court

**But :** un déclencheur d'événement peut lancer un run par `agenticos run <action> --declencheur <source> --evenement <clé>` sans jamais dépasser 10 départs par jour, sans relancer une clé déjà traitée, et rien ne part en pause ; la pause se voit et se bascule depuis la barre haute ; l'historique marque et filtre les runs « Auto ».

**Spec :** ADR-0050 (D271 à D278, grilling du 2 décembre 2026) ; ADR-0047 (pause, `auto`, échec fermé de `runs/`) ; ADR-0009 (codes) ; ADR-0012 (doublons) ; ADR-0026 (configuration).

**Branche :** AgenticOS `feat/45-garde-fous` (worktree `C:\dev\agenticos-45`, tiré d'`origin/main`). AgentPO ne change pas.

**Maquettes validées :** `docs/design/garde-fous-45/maquette.html` (barre haute : marche, pause, plafond ; historique : marque et filtre « Auto »).

## Lots (tests d'abord)

1. **Règles, pur** — `src/autonomy/triggers.ts` : validation de `source` et de la clé, `triggerDecision(input)` (pause, fichier illisible, clé vue dans la fenêtre de 90 jours pour la même action, plafond du jour local, lecture incomplète) qui rend `{ ok, rang }` ou `{ ok: false, code: 4 | 5, reason }` ; lecture revalidée du champ `declencheur`. Tests aux bords : minuit local, 89 et 91 jours, même clé autre action, champ mal formé (compte, ne correspond à rien), `autoRunsPerDay` 0.
2. **Configuration** — `src/config.ts` : `autoRunsPerDay` (entier 0 à 100, défaut 10), `config.example.yaml`. Tests de la validation.
3. **CLI** — `src/cli.ts`, `src/runs/launch.ts`, `src/runs/store.ts` (`declencheur` dans `RunMeta`, écrit une fois par `createRun`, `normalizeMeta`), `src/registry/schema.ts` (`declencheur`, `evenement` dans `CLI_FLAG_NAMES`). Contrôles sous le verrou de la file, avant `createRun`. Codes 4 et 5, message « Départ automatique refusé : … ». Usage du CLI à jour.
   **Tests de garde :**
   - rien d'automatique ne dépasse le plafond, même avec des départs concurrents (N processus `agenticos run --declencheur` lancés en même temps contre un plafond de 3 : 3 runs exactement) ;
   - une clé déjà traitée ne relance rien (même action : code 4 ; run fini en `ECHEC` : toujours code 4) ;
   - la pause arrête tout départ automatique (pause active, `autonomie.json` illisible : code 5, aucun run) ;
   - un run manuel n'est jamais compté ni bloqué (plafond atteint et pause active : `agenticos run <action>` sans `--declencheur` part ; il n'entre pas dans le compte) ; un run planifié non plus (même commande) ;
   - sans `--declencheur` : `meta.json`, consigne, `system-prompt.md` et arguments identiques à l'octet (empreintes `test/fixtures/m5/` inchangées) ;
   - ni la source ni la clé n'apparaissent dans les arguments de `claude`, la consigne ou `system-prompt.md`.
4. **Worker** — `src/runs/worker.ts`, `src/runs/toast.ts`, `scripts/Show-Toast.ps1` (ASCII) : toast « Plafond atteint » au démarrage du run dont `rang` égale le plafond. Rejouer et les suites ne recopient pas `declencheur`.
5. **Serveur** — `src/server/autonomy.ts` (`declenches: { today, cap }`), `src/server/view.ts` (`automatic: 'geste' | 'declencheur' | null` dans le résumé), détail d'un run (`declencheur` exposé revalidé).
6. **Interface** (maquette validée) — pastille de la barre haute (`Header.tsx`) : « Auto n/cap », « Pause autonome », « Plafond atteint », clic = `POST /api/autonomy/pause` ; historique : marque « Auto » (`HistoryRow.tsx`, infobulle source), filtre `auto=1` (`HistoryToolbar.tsx`, `filters.ts`). Textes d'iZy éventuels par ecrire-comme-arnaud.
7. **Docs** — guide utilisateur (barre haute, historique, `--declencheur`, codes 4 et 5, `autoRunsPerDay`), PRD (R134 complétée, R142 et suivantes), `CLAUDE.md` si un invariant change, `config.example.yaml`.

## Fin

Revue opus du diff et de sécurité (point d'entrée qui lance sans clic), corrections, `npm run ci` lancé seul, veille bloquée, puis push et PR. Preuve réelle (Arnaud) : `agenticos run <action courte> --declencheur test --evenement preuve:1` part ; relancé, code 4 ; pause active, code 5 ; la barre haute et l'historique le montrent.
