# État des lieux — M7 « Sujets », issue #37, 25 novembre 2026

La session a livré l'issue #37, to-do Notion, de son grilling à sa mise en production. Trace : issue de session #68.

## 1. Le cadre

- M5 reste en observation jusqu'au 30 novembre : travail dans le worktree `C:\dev\agenticos-m7`, copie OneDrive mise à jour seulement par `git pull` après fusion. Aucun identifiant technique renommé (#51 en M10).
- Une coupure de session le 24 au soir a perdu les deux premiers sous-agents (ADR et maquettes) sans rien laisser ; relancés le 25 avec la veille bloquée.
- Sous-agents : opus pour l'ADR et le plan, les maquettes et les deux revues ; sonnet pour les lots A (registre, runner, worker), B (serveur), C1 et C2 (écrans) et les correctifs de revue ; haiku pour le premier jet du PRD et du guide.

## 2. Décisions

| Réf. | Décision |
|---|---|
| D19 à D33 | Grilling en questions interactives : source (roadmap Notion, `Owner` contient « me »), propriétés, action `notion-todo` chez AgentPO, `fournit: todo`, outils, bloc `todo`, cache = dernier run, démarrage et créneaux, états, « Suivre » pris dans #37, écrans, palette, budget, circuit |
| D34 à D36 | Format du bloc défini par l'OS (`prompts/_todo.md`), ligne suivie reconnue par l'identifiant de page Notion, suffixe -2 à -9 si le slug est pris |
| D37 à D39 | Maquettes : variante B partout, bande « Sujets récents » sur l'accueil, entrée « Sujets » dans la barre |
| D40 | Revue : une lecture OK ou PARTIEL de la to-do sort de la boîte CR et des toasts ; une lecture en échec y reste |

Détail dans #37 (trois commentaires de décisions et le bilan) et dans ADR-0030.

## 3. Ce qui a été livré

| Issue | PR | Contenu | ADR |
|---|---|---|---|
| #37 | #71 | Champ `fournit`, fragment `_todo.md`, `todo.json` écrit par le worker, service to-do du serveur (cache, démarrage, créneaux, « Rafraîchir », « Suivre »), porte de lancement partagée, écrans `/sujets` et accueil, palette, entrée « Sujets » ; PRD R36 à R55, guide | 0030 |
| #37 | #72 | Correctif : seules les tâches rattachées à une action reportent la lecture du démarrage (`\AgenticOS\serveur`, toujours en cours, la reportait de 15 minutes) | 0030 précisée |

Hors PR : action `notion-todo` et sa consigne dans AgentPO (`b2c6b91`).

## 4. Preuves

- CI locale verte avant chaque push (1 766 tests pour #71) ; CI GitHub verte.
- Non-régression M5 : consigne et `system-prompt.md` d'une action sans `fournit` comparés à des empreintes produites par le code d'`origin/main`.
- Deux revues opus : 0 bloquant ; 10 importants et 29 mineurs corrigés avec tests.
- Deux runs Haiku réels (budget D32 tenu, 0,15 $) : OK, aucun refus, 14 lignes identiques à une lecture directe du connecteur.
- Dashboard vérifié sur un serveur de démo isolé : clair, sombre, 375 px ; « Suivre » et « Rafraîchir » essayés.
- Production : pull, build, `\AgenticOS\serveur` redémarré hors créneau et sans run en cours, `/api/health` sans erreur, `/api/todo` voit `notion-todo` et le parcours `produit`.

## 5. Ce qui reste

- Aucune ligne de la roadmap n'a d'URL Jira : les sujets créés par « Suivre » n'ont pas de clé, donc pas de rattachement déduit tant que la propriété `Jira` est vide dans Notion.
- `subjectsDir` absent de la configuration d'Arnaud (reste de #36).
- Les tests du service to-do utilisent des doubles du Planificateur : c'est ce qui a laissé passer le report permanent dû à `\AgenticOS\serveur`, vu seulement en production.
- Suite de M7 : #39 (timeline), #30, #40, #38. M5 : observation jusqu'au 30 novembre.
