# Grilling du 3 décembre 2026 — sonde Jira (#46) et collecte du contexte d'un sujet (#77)

Questions interactives, réponses d'Arnaud. Numéros réservés : #46 D285 à D299, ADR-0052, R157 à R164 ; #77 D300 à D314, ADR-0053, R165 à R172.

## Commun : une seule forme de bloc structuré

- **D285** — Les blocs `evenements` (#46) et `pieces` (#77) suivent la forme du bloc `questions` (ADR-0025) : bloc clôturé en colonne 0, mot d'info = nom du bloc, contenu = tableau JSON, un seul bloc de ce nom (deux = erreur), 64 Ko au plus, invisibles retirés, chaînes sur une ligne et bornées, champ inconnu ignoré avec avertissement, entrée invalide écartée seule avec avertissement dans le transcript. Un analyseur générique (`src/runs/blocks.ts`) réutilise `scanFencedBlocks`, `sanitize` et `cut` de `proposals.ts`. Le worker n'analyse un bloc que pour une action qui le déclare (`declenche:` pour `evenements`, `fournit: pieces` pour `pieces`) ; sinon `meta.json` reste identique à l'octet (`test/fixtures/m5/`).

## #46 — sonde d'événements Jira

- **D286** — Le **worker** lance l'action déclenchée, en fin de run de la sonde (verdict OK ou PARTIEL), à partir du bloc `evenements` : `agenticos run <action> --declencheur <id de la sonde> --evenement <clé> [params]`, process `node` détaché comme `continue --auto` (jamais `powershell.exe`), un départ à la fois, arrêt au premier code 5. La sonde n'a aucun droit Bash.
- **D287** — **Aucun fichier d'état** : la sonde rapporte tout ce qui correspond sur une fenêtre fixe ; les clés d'ADR-0050 (90 jours, dans `runs/`) écartent le déjà-lancé ; un refus au plafond ne consomme pas la clé, le tour suivant la repropose. Aucun écrivain nouveau.
- **D288** — **Table sur l'action sonde** : clé de manifeste `declenche:`, liste `{ evenement, action, params }` (20 lignes au plus). `params` : gabarits qui ne connaissent que `{{ref}}` et `{{cible}}`. Le chargeur vérifie que l'action cible existe, se lance (pas `cloud-trigger`) et que ses paramètres obligatoires sont couverts.
- **D289** — **Clé composée par l'OS** : l'agent donne `type` (doit figurer dans la table), `ref` (identité de l'événement) et `cible` facultative (valeur des params), au motif générique `^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$`. Clé = `<type>:<ref>`, revérifiée au motif d'ADR-0050 (120 caractères). `ref` et `cible` ne vont que dans la clé et dans les params du gabarit, que le CLI revalide ; jamais dans la consigne de la sonde.
- **D290** — **Événements retenus** : fixVersion passée en recette → `product-recette` sur la version ; Question PO → `product-reponse`, **une par question** (`ref` = ticket et id du commentaire). Nouveau ticket IDT : aucune action pour l'instant (refinement-council trop cher par création).
- **D291** — **Planification** : toutes les 2 heures de 09:00 à 17:00, jours ouvrés (modèle « toutes les N heures dans une plage », ADR-0051), posée depuis la fiche par Arnaud. Sonde en Haiku, `mcp: claudeai`, outils Jira en lecture seule.
- **D292** — **Trace des départs** : le worker écrit dans le `meta.json` de la sonde `declenchements: [{ evenement, ref, cle, issue: lance|doublon|refuse|erreur|invalide, runId?, raison? }]`, affiché sur la page du run de la sonde.
- **D293** — **`fournit: brouillon`** (choix d'Arnaud, plutôt que « tout run de déclencheur ») : un run d'une action qui le déclare, fini OK ou PARTIEL, entre dans « À décider » jusqu'à « Relu » ou « Classer ». AgentPO l'ajoute à `product-reponse` (`product-recette` a déjà `fournit: recette`).
- **D294** — **Preuve réelle** sur une fixVersion réelle en recette ou une Question PO existante : aucune écriture Jira.
- **D295** — **#7** hors session : l'issue est réécrite avec l'objectif d'Arnaud (run planifié sur claude.ai, résultat rapatrié dans iZy OS, pour un poste éteint). Elle touche ADR-0002 et aura son propre grilling.

## #77 — collecte du contexte d'un sujet

- **D300** — Action `collecte-contexte` chez AgentPO : connecteurs M365 et Notion en lecture (`mcp: claudeai`), `fournit: pieces`. Cherche par titre du sujet et clés Jira. Liens seulement, rien n'est téléchargé.
- **D301** — **Bloc `pieces`** : `sujet` (id existant), `titre` (120 caractères, une ligne), `url` (http ou https sans identifiants), `source` (libellé libre court, affiché seulement), `raison` facultative (200 caractères). 50 pièces au plus par bloc, 10 par sujet. Une URL déjà dans les `documents` du sujet est écartée à l'analyse.
- **D302** — **Décisions** dans `pieces.json` du dossier du run, écrit par le serveur seul (comme `reponses.json`) : par pièce, `ajoutee` ou `ecartee`, avec la date. **Un seul geste** tranche la liste affichée (retour d'Arnaud sur la maquette : deux boutons « Ajouter la sélection » et « Écarter le reste » semblaient faire la même chose) : les cochées sont jointes, les autres écartées ; le bouton dit son effet (« Joindre 3 · écarter 2 », « Tout écarter (5) » sans coche). Une pièce refusée par le CLI reste à trancher, avec sa raison. Plus rien à trancher : le run sort d'« À décider ». Un lien écarté ne se rouvre pas ; il se joint à la main depuis la fiche.
- **D303** — **Affichage** : cases regroupées par sujet sur la page du run ; sur la fiche du sujet, seulement ses pièces en attente ; une entrée dans « À décider » tant qu'il reste des pièces non tranchées.
- **D304** — **Revalidation** avant `agenticos sujet attach --url` : pièce présente dans le `meta.json` du run (empreinte), URL http ou https sans identifiants, sujet existant, lisible et actif, URL absente des documents ; puis le CLI revalide tout. Aucune liste d'hôtes.
- **D305** — **Sujets actifs injectés par l'OS** : clé de manifeste `contexte_sujets: actifs` ; l'OS ajoute en fin de consigne la liste des sujets actifs (id, titre, clés Jira, URLs déjà jointes), en données. Lancée avec `--sujet`, seul ce sujet.
- **D306** — **Bouton « Collecter le contexte »** sur la fiche d'un sujet : lance l'action `fournit: pieces` du registre avec `--sujet <id>`.
- **D307** — **Passage planifié** : jours ouvrés à 07:30, posé depuis la fiche ; `StartWhenAvailable` le rattrape à l'allumage du poste.
- **D308** — **Preuve réelle** sur un sujet réel.
