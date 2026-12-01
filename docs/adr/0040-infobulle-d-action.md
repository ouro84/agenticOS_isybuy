# ADR-0040 — Infobulle d'action : Départ, Déroulé, Arrivée, déduits du manifeste et complétés par `details`

Statut : Acceptée · 28 novembre 2026

Issue #120, besoin décidé par Arnaud le 28 novembre 2026. Précise ADR-0034 (§2, champ `description` ; §3, `journeys` de `GET /api/actions`) sans la remplacer. S'appuie sur ADR-0001 (les textes vivent chez le fournisseur), ADR-0015 (rien de non fiable dans une ligne de commande) et ADR-0029 (parcours, `after`).

## Contexte

Sur l'écran Actions, la description d'une action (ADR-0034 §2 : une ligne, 240 caractères au plus) donne l'idée de l'action mais pas ce qu'elle fait exactement : ce qu'il faut lui donner, où elle se place dans un parcours, ce qu'elle rend. Une partie de la réponse est déjà dans le manifeste (paramètres, étapes de parcours, skill, fiche d'agent, `outputs`, `proposable_tools`) mais ne s'affiche nulle part ensemble ; le reste n'est écrit nulle part. La description seule ne peut pas grossir : elle sert aussi la palette et la ligne dense.

## Décision

### Trois parties, un seul contenu

L'**infobulle d'action** a trois parties, dans cet ordre :

- **Départ** (ce qu'on lui donne) : les paramètres, chacun avec « requis », « facultatif » ou « défaut « x » » (valeur coupée à 60 points de code) ; pour une action `questionsOnly`, « Lancée seulement par « Envoyer à… » » en tête.
- **Déroulé** (où elle se place, ce qu'elle fait) : chaque étape de parcours qui porte l'action, « Étape « X » du parcours Y », avec les libellés des étapes précédentes (`after`) et suivantes (« après A · avant B », « en tête du parcours », « dernière étape ») ; puis le skill et la fiche d'agent s'il y en a.
- **Arrivée** (ce qu'elle produit) : les globs `outputs` tels que déclarés ; les outils proposables, en noms lisibles (« editJiraIssue (Atlassian) », par `prettyTool`).

Le texte du fournisseur (`details`, plus bas) vient **en tête** de sa partie ; le déduit suit, en plus petit. Une partie sans rien à dire ne s'affiche pas ; une action sans aucune partie n'a pas d'infobulle. La composition est une fonction pure, `actionTipParts(action, journeys)` de `web/src/actionTip.ts`, testée sans DOM ; un seul composant de contenu, `ActionTipContent` (`web/src/components/ActionTip.tsx`), sert les trois endroits.

### Manifeste : champ `details`

- **Schéma** : `ActionBase` gagne `details?: ActionDetails`, `ActionDetails = Partial<Record<'depart' | 'deroule' | 'arrivee', string>>` (`DETAILS_KEYS` dans `src/registry/schema.ts`). Clé `details` ajoutée aux clés connues du chargeur.
- **Validation** : une map à trois clés facultatives, au moins une. Chaque valeur suit **exactement la règle de `description`** (`descriptionProblem` : texte, non vide une fois les bords retirés, une ligne, 240 points de code au plus, sans caractère de contrôle ni de direction du texte). `details:` vide (nul) vaut absent.
- **Diagnostic non bloquant**, comme `description` : une map vide, une clé inconnue, une valeur refusée ou un `details` qui n'est pas une map donnent une entrée de `registry.errors` (`field: 'details'`, fichier, ligne du nœud fautif, message préfixé par la clé : « deroule : 241 caractères, 240 au plus »), poussée une fois l'action acceptée. **Au moindre problème, l'action se charge sans `details`**, même si d'autres clés étaient valides : le fournisseur corrige son texte entier, l'écran ne montre jamais une infobulle à moitié écrite. Une action rejetée pour une autre raison ne laisse pas de diagnostic de `details`.
- **Texte brut, jamais interprété** : rendu en nœud texte (ni Markdown, ni HTML, ni lien, jamais `dangerouslySetInnerHTML`). Comme `description`, il voyage dans l'instantané `meta.action` sans lecteur : ni `run`, ni le worker, ni le runner ne le lisent ; il n'entre ni dans une consigne, ni dans un argument, ni dans un préambule (ADR-0015).
- **Les textes vivent chez le fournisseur** (ADR-0001) : AgenticOS n'en livre aucun, sauf pour le manifeste de specsReader (`providers/specs-reader/actions.yaml`), hébergé ici tant que specsReader n'a pas de dépôt qui le déclare lui-même. Précision du 1er décembre 2026 (#134) : l'exception est levée. specs-reader est un skill d'AgentPO depuis ouro84/agentpo#144, AgentPO déclare les deux actions et leurs `details`, et `providers/specs-reader/` est retiré ; AgenticOS ne livre plus aucun texte de `details`.

### API

- `ActionSummary` (liste blanche de `actionSummary`, `src/server/view.ts`) gagne `details: { depart?; deroule?; arrivee? } | null` (copie limitée aux trois clés, `null` sans texte) et `outputs: string[]` (les globs tels que déclarés, relatifs au `cwd` : le chargeur refuse déjà un chemin absolu ou `..`). Côté web, les deux sont facultatifs (ancien serveur).
- `ActionsJourneyStep` de `GET /api/actions` gagne `after: string[]` (copie des prédécesseurs calculés, ADR-0029). ADR-0034 §3 l'excluait (« ni `after` ») ; cette ADR l'ajoute. Les étapes suivantes se déduisent côté web (`nextSteps` : les étapes du même parcours dont `after` nomme l'étape). Côté web, `after` est facultatif : un ancien serveur donne « en tête du parcours · dernière étape ».

### Où elle s'affiche

1. **Écran Actions**, ligne d'action (`ActionRow`) : au survol et au focus clavier de la ligne (`:focus-visible`, pour qu'un clic n'ouvre rien), après 400 ms. Fermée à la sortie de la souris, à la perte du focus, sur Échap, au défilement, au redimensionnement et au clic. Elle remplace le `title` natif de la description : la **description entière** vient en tête de l'infobulle (elle est coupée à deux lignes sur la ligne), avant Départ, Déroulé et Arrivée ; une action qui n'a qu'une description a donc une infobulle. Une seule infobulle est ouverte à la fois : celle qui s'ouvre ferme la précédente.
2. **Page d'un sujet**, frise du parcours (`SubjectTimeline`, rendue par `SubjectView`) : même infobulle au survol ou au focus d'une station qui porte une action ; rien sur un jalon. Le résumé de l'action et les parcours viennent de `GET /api/actions` (`useActions`) ; tant qu'ils ne sont pas lus, ou pour une action qui a quitté le registre, la station n'a pas d'infobulle.
3. **Formulaire de lancement** (`ActionFormView`) : pas d'infobulle, un encadré `<details>` « Ce que fait cette action », replié par défaut, sous la description, avec le même contenu sans la description, déjà affichée au-dessus.

### Accessibilité et rendu

- L'ancre (un lien, un onglet) porte `aria-describedby` vers l'élément `role="tooltip"`, présent mais caché (`hidden`) quand l'infobulle est fermée : la description est donc lue par un lecteur d'écran sans survol. L'infobulle ne contient **aucun élément interactif** : son ancre est déjà un lien ou un onglet.
- Composant écrit à la main, sans dépendance (pas de Radix Tooltip au projet) : rendu dans `body` par un portail, en **position fixe**, pour échapper au défilement horizontal de la frise ; placé par la fonction pure `tipPlacement(ancre, taille, fenêtre)` : sous l'ancre, alignée à gauche ; au-dessus quand la place manque dessous et qu'il y en a plus dessus ; ramenée dans la fenêtre avec une marge de 8 px, hauteur bornée à celle de la fenêtre. Invisible le temps de la mesure, replacée si son contenu change pendant qu'elle est ouverte. Échap la ferme ; pendant le délai d'ouverture, il annule l'ouverture sans être arrêté.
- Style (`web/src/actionTip.css`) : plaque à coins coupés comme les menus de la frise, angle sarcelle, jetons de `tokens.css` seulement (lisible en clair et en sombre) ; filet de couleur par partie ; noms techniques en police mono dans une puce. Entrée en fondu de 150 ms, coupée en mouvement réduit.

## Conséquences

- Une action se comprend sans l'ouvrir : le manifeste dit déjà l'essentiel, `details` dit le reste. Tant qu'un fournisseur n'écrit pas de `details`, l'infobulle montre le déduit seul.
- Un `details` fautif se voit dans `/api/health` et sur l'écran Actions (`RegistryIssues`) sans faire tomber l'action, comme une description.
- `GET /api/actions` grossit de `details`, `outputs` et `after` ; aucune donnée sensible : pas de chemin absolu, pas de consigne.
- La page d'un sujet lit désormais aussi `/api/actions` (relu avec la liste des runs, comme ailleurs).
- Tests : `test/registry.test.ts` (chargeur : valide, nul, vide, clé inconnue, trop long, multiligne, non-texte, pas une map, deux problèmes, action rejetée) ; `test/run-summary.test.ts` (`actionSummary` : `details`, `outputs` ; `journeysView` : `after`) ; `test/runs-actions-view-route.test.ts` (`/api/actions`) ; `test/action-tip.test.ts` (`actionTipParts`, `nextSteps`, `previousSteps`, `paramNote`, `toolLabel`, `tipPlacement`).
- Le rendu visuel (placement réel, thèmes) se vérifie à l'œil : aucun test de DOM au projet.
