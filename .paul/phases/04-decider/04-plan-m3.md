# Plan M3 « Décider » — 17 novembre 2026

Conçu par un sous-agent architecte (lecture seule), arbitré par l'orchestrateur. Référence de tous les lots. Décisions structurantes : ADR-0015. M3 démarre sur le code de 03-05 (mode skill).

## 1. Bloc `propositions` (contrat agent → OS)

Texte ajouté à `prompts/_statut.md` :

````
STATUT: A_VALIDER — <n> proposition(s) à valider

A_VALIDER : le travail est fait, sauf des écritures que tu n'as pas le droit de faire seul. Ne les tente pas, ne les contourne pas. Termine le rapport par un seul bloc, sous cette forme exacte :

```propositions
[
  {"outil": "mcp__claude_ai_Atlassian_MCP__editJiraIssue", "cible": "IDT-1234", "apercu": "labels : ajouter « a-affiner »"}
]
```

Une proposition = un appel d'outil. `outil` est l'un des outils proposables listés ci-dessous, à l'identique. 20 propositions au plus. Aucun outil proposable : n'utilise pas A_VALIDER, termine en PARTIEL.
````

Le runner ajoute après le préambule une ligne calculée depuis l'instantané : `Outils proposables : <liste>` ou `Outils proposables : aucun` (en tête de stdin en mode classique, dans `system-prompt.md` en mode skill).

Analyse dans `src/runs/proposals.ts`, appelée par le worker pour un verdict `A_VALIDER` du runner claude :

- Exactement un bloc clôturé ` ```propositions ` en colonne 0. Zéro ou plusieurs blocs : `proposalsError`, rien d'autorisable.
- JSON : tableau de 1 à 20 objets, bloc de 32 Ko au plus. Tolérances : BOM, enveloppe `{"propositions": [...]}`, alias `aperçu`, clés inconnues ignorées.
- `outil` : `^mcp__[A-Za-z0-9_.-]+__[A-Za-z0-9_.-]+$`, 200 caractères au plus. Noms MCP complets seulement : ni joker, ni parenthèse, ni outil natif.
- `cible` : 1 à 200 caractères, une ligne. `apercu` : 4 000 caractères au plus, tronqué avec mention.
- Caractères de contrôle, bidi et de largeur nulle retirés des trois champs.
- Item invalide : gardé avec `issue`, jamais cochable. Numéro `n` = rang (à partir de 1), attribué par l'analyse.
- Erreur d'analyse : le verdict reste `A_VALIDER` (il appartient à l'agent, ADR-0005).

## 2. Modèle de données

- **Manifeste** : `proposable_tools` par action claude → `proposableTools` dans `ClaudeAction`. Même grammaire que `outil`, 20 entrées au plus, validée au chargement.
- **`meta.json` du parent** (worker) : `proposals: [{ n, tool, target, preview, previewTruncated, issue }] | null`, `proposalsError: string | null`. `fillMeta` jette les champs inconnus : les y ajouter.
- **`meta.json` de la suite autorisée** (`createRun` via `RunLink`) : `authorization: { allowed: number[], refused: number[], tools: string[], at }`. Instantané : `allowedTools` = parent ∩ registre + `tools`, `proposableTools: []`, consigne générée, `resume`.
- **`marks.json` du parent** (serveur, `MarksStore.decide`) : `decision: { outcome: 'refused', at } | null`.
- **« Décidé »** = `marks.decision` présent, ou une suite porte `authorization`. L'autorisation est un fait porté par la suite, le refus une marque réversible.

## 3. CLI

`agenticos continue <id> --allow 1,3 [--prompt-file <note>] [--detach] [--registry f]`

- Sélection par numéros, jamais par nom d'outil : aucun texte de l'agent n'arrive en argument.
- Consigne générée par le CLI ; stdin ou `--prompt-file` porte une précision facultative (vide accepté dans ce mode).
- Validations après `checkContinuable` : `--allow` conforme à `^\d{1,2}(,\d{1,2})*$` sans doublon ; parent `A_VALIDER` ; propositions relues de `meta.json` et revalidées ; chaque numéro existe et n'a pas d'`issue` ; chaque outil est dans `proposableTools` du registre et de l'instantané du parent (égalité exacte) ; `marks.json` du parent sans refus (lecture seule) ; aucune suite autorisée existante, sauf si toutes ont fini en `ECHEC`, `TIMEOUT` ou `ARRETE`.
- Les outils passés à `extraTools` sont les chaînes du registre.
- Codes : 2 avec `Autoriser impossible : <raison>` et aucun run créé, 4 doublon, 1 verrou, 0 ou 3 sinon.
- Anti-doublon : clé `continue:<parent>` ; contrôle « déjà autorisé » sous le verrou, dans `admit`, par balayage borné des runs de même action postérieurs au parent (`scanRecentRuns` ne voit que 48 h).
- Constats différés traités : `model` et `timeoutMs` d'une suite pris au registre ; CR plafonné à 1 Mo avec note de troncature.

## 4. Routes

- `POST /api/runs/:id/authorize`, corps strict `{ allow: number[], note?: string }` (1 à 20 entiers uniques ; note de 8 Ko au plus, sans NUL). 202 `{ id }` ; 400 ; 404 ; 409 `{ error, code, reason }` ; 409 `{ error, runId }` doublon ; 413 ; 429 ; 503.
- `POST /api/runs/:id/decision`, corps `{ outcome: "refused" }` → 200 `{ id, decision }`. `DELETE` annule un refus. 409 si non décidable ou déjà autorisé.
- `GET /api/runs/:id` gagne `proposals: { items: [{ n, tool, target, preview, issue, grantable, blockedReason, attempted }], error }`, `decision`, `authorizable`, et pour une suite `authorization` et `grantedCalls`.
- `RunSummary` gagne `proposalsCount` et `decision`. Boîte : un `A_VALIDER` avec au moins une proposition reste tant qu'il n'est pas décidé, lu ou non.
- `POST /api/runs` : décodage UTF-8 strict (helper commun).
- `launcher.ts` : requête `authorize` ; préfixe `Autoriser impossible : ` traduit.

## 5. Écrans

- `web/src/components/Proposals.tsx` + `web/src/proposals.css`, entre les faits et le compte rendu du détail d'un run.
- Une carte par proposition, cliquable en entier : case, cible en titre, nom d'outil exact en mono jamais tronqué, aperçu en texte brut `pre-wrap` replié à 8 lignes. Pastilles « tentée et refusée pendant le run » et « hors liste » (sans case, avec la raison).
- Cases décochées par défaut, lien « Tout cocher ».
- Barre du bas : « 2 sur 3 retenues », liste exacte des outils accordés, phrase « L'accord porte sur l'outil, pas sur la cible ; les appels de la suite seront listés », précision facultative repliée, bouton primaire « Autoriser et continuer » (inactif à zéro coche, Ctrl+Entrée), « Tout refuser » en deux temps comme Stop.
- 202 → ouvre la suite en direct. Décidé → panneau en lecture seule (« Autorisé le … → suite » ou « Refusé le … · Annuler le refus »).
- Suite : bloc « Autorisation » et appels réellement faits.
- Le bloc brut est masqué du rendu Markdown. Boîte : pastille « n propositions ».

## 6. Sécurité

| Menace | Parade |
|---|---|
| CR piégé proposant un outil large | seuls les `proposable_tools` du manifeste sont accordables, noms MCP complets |
| Chaîne d'outil en forme d'option | grammaire stricte ; valeur passée à claude prise au registre ; sélection par numéro |
| Usurpation visuelle dans l'aperçu | texte brut, caractères bidi retirés, CSP |
| Bloc recopié d'une source empoisonnée | un seul bloc, sinon rien d'autorisable |
| Inondation | 20 items, 32 Ko, 4 000 caractères, CR plafonné |
| `meta.json` modifié via OneDrive | le CLI revalide, intersecte avec le registre, refuse `cwd-changed`, prend modèle et délai au registre |
| Requête forgée, DNS rebinding | garde Host, Origin, `X-AgenticOS`, JSON obligatoire, corps strict |
| Double exécution | clé de suite, puis contrôle « déjà autorisé » sous verrou |
| Persistance du droit | l'outil accordé ne vit que dans cette suite |
| Résiduel accepté (ADR-0006) | l'outil accordé peut servir sur une autre cible : consigne restrictive, appels listés |

## 7. Lots

- **A, contrat** : `src/runs/proposals.ts`, `test/proposals.test.ts`, `test/fixtures/claude/a-valider*.jsonl`. Sans dépendance. (`prompts/_statut.md` passe dans le lot C pour ne pas gêner 03-05.)
- **B, registre** : `schema.ts`, `load.ts`, fixtures, `test/registry.test.ts`. Après 03-05.
- **C, worker** : `store.ts`, `worker.ts`, `claude.ts`, `report.ts`, `prompts/_statut.md`. Après A et B.
- **D, CLI** : `src/runs/authorize.ts`, `continue.ts`, `cli.ts`, `launch.ts`, tests. Après C.
- **E, serveur** : `app.ts`, `launcher.ts`, `marks.ts`, `view.ts`, `index.ts`, tests. Après C ; parallèle à D par le `Launcher` injectable.
- **F, web** : `api.ts`, `Proposals.tsx`, `proposals.css`, `RunDetailView.tsx`, `RunRow.tsx`, `text.ts`. Après le contrat JSON de E.
- **G, clôture** : ADR-0015, précisions d'ADR-0006 et 0012, PRD, règle pour le CLAUDE.md d'AgentPO, ligne dans `prompts/_skill.md`, test de bout en bout sur le faux claude.

Vagues : A et B, puis C, puis D, E et F, puis G.

## 8. Arbitrages (orchestrateur, 17 novembre)

1. **`ask` l'emporte sur `--allowedTools`** (doc de Claude Code : deny, puis ask, puis allow). Un outil en `ask` dans le `settings.json` d'AgentPO reste refusé en `-p`. M3 est livré et prouvé sur le faux claude ; l'écriture Jira réelle demande qu'AgentPO retire ces outils de `ask` (non listés, ils restent refusés en `-p` et demandés en interactif). Décision laissée à Arnaud, correctif prêt.
2. Borne par `proposable_tools` du manifeste, pas par la liste `ask` : les droits d'une action se lisent dans son manifeste (ADR-0014).
3. Granularité outil, pas cible : acceptée en M3.
4. Cases décochées par défaut : un accord est un geste, pas une absence de geste.
5. Ré-autoriser après une suite en état technique, avec l'avertissement « a pu écrire en partie ».
6. Refus annulable.
7. Bash et PowerShell non proposables en M3 : il faudrait des règles à spécificateur, donc du texte d'agent dans une règle.
