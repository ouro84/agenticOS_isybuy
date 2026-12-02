# ADR-0048 — Résumé d'un CR en une phrase (ligne `RESUME`) et ton d'iZy modulé par l'historique

Statut : Acceptée · 2 décembre 2026

Issue #9 (M8), décisions D247 à D258 du grilling du 2 décembre 2026. Met en œuvre la ligne « En V1.x, la seule ligne générée est le résumé d'un CR terminé » d'ADR-0008. Complète ADR-0005 et ADR-0025 (contrat de CR) ; précise ADR-0008, ADR-0010, ADR-0015, ADR-0016, ADR-0017 et ADR-0035 sans les remplacer ; lit les marques d'ADR-0039. Plan : `.paul/phases/09-decider/9-resume-izy-PLAN.md`.

## Contexte

iZy commente la fin d'un run par une réplique scriptée de `persona.yaml` : elle dit le statut, la durée, le coût, parfois la cause, jamais ce que le run a produit. Pour savoir ce qu'a donné un run, Arnaud ouvre le CR. Un run `OK` n'a même pas de cause. La roadmap (M8) demande un résumé en une phrase, écrit par l'agent dans son message final (aucun appel LLM de plus, ADR-0008), et un ton qui tient compte de l'historique.

Le préambule `prompts/_statut.md` est la seule définition du format attendu (ADR-0005) ; le changer change la consigne de tous les runs, et les empreintes de `test/fixtures/m5/`.

## Décision

### La ligne `RESUME` (D247, D248, D249)

- **Forme.** Le préambule demande une deuxième ligne, juste sous la ligne de statut, sans mise en forme : `RESUME: <le résultat du run en une phrase>`. En français, 160 caractères au plus, sans balisage, sans lien ni adresse. Le rapport suit à partir de la troisième ligne. Valable pour tous les verdicts.
- **Lecture stricte.** L'OS lit `RESUME` sur la **première ligne non vide qui suit la ligne `STATUT:`**, et nulle part ailleurs. Pour un agent, la ligne de statut est la première ; pour un runner `script`, elle est dans les 5 premières lignes de la sortie (ADR-0009), et `RESUME` suit de la même façon. Mêmes tolérances que `STATUT` sur la mise en forme en tête et en fin de ligne (`**RESUME:** …`). Sans ligne `STATUT` reconnue, aucun résumé n'est lu.
- **Calendrier.** Le préambule change dans ce lot, pendant l'observation de M5 (décision d'Arnaud) : les empreintes de `test/fixtures/m5/` sont régénérées et la régénération est justifiée dans la PR (seul le préambule change).

### La garde (D250)

La ligne est une donnée non fiable (ADR-0015). Une fonction pure (`parseResume`) la revalide :

- caractères de contrôle et blancs successifs réduits à une espace, secrets masqués (`maskSecrets`) ;
- **refus entier** (pas de résumé) si la phrase contient `STATUT:` ou `RESUME:`, une balise `<…>`, du Markdown actif (accent grave, lien `[…](…)`, gras ou italique `**`, `__`), une URL ou une adresse (`http://`, `https://`, `www.`, `file:`), ou si elle est vide après nettoyage ;
- **coupe** au-delà de 160 caractères, au dernier espace avant la limite, avec « … » ;
- un refus laisse une ligne `system` dans le transcript (« résumé écarté : <motif> ») et le run s'affiche comme avant.

### Qui écrit, où (D251)

- **Le worker** écrit `meta.resume` (texte gardé, ou absent) en fin de run, avec le statut : il reste le seul écrivain de `meta.json` (ADR-0010). Un run sans résumé n'a pas la clé : son `meta.json` est identique à l'octet à ce qu'il était avant #9.
- **Le serveur** relit `meta.resume` et le repasse par la même garde à chaque lecture (`normalizeMeta`) : un `meta.json` modifié à la main ou par OneDrive ne fait jamais passer une phrase piégée. Il l'expose comme `resume` dans le résumé d'un run (listes, boîte CR, « À décider », historique, détail) et dans l'export (`resume`).

### Où la phrase s'affiche (D252)

- **Bulle d'iZy** : sur l'accueil (réplique imposée 9 s à la fin du run) et sur la carte iZy de la page du run, par la variable `{resume}` de `persona.yaml` (voir plus bas).
- **Boîte CR, « À décider » et historique** : en ligne secondaire sous l'intitulé du run, en texte brut. La cause reste où elle est.
- **Bulle et carte du run** : la phrase passe à la ligne sous la réplique, en gras (`SaidText`) ; le reste de la réplique ne change pas de forme.
- **Toast du navigateur** : la phrase prend la place de la méta (cause ou durée), sur deux lignes au plus.
- **Compte rendu affiché** : la ligne `RESUME:` qui suit `STATUT:` perd son préfixe ; la phrase ouvre le compte rendu. Une ligne `RESUME:` plus bas dans le rapport reste telle quelle. Le fichier du CR n'est pas modifié.
- **Toast Windows** (D253) : un run `OK` qui porte un résumé fait désormais un toast, « Terminé : <résumé> » ; un `OK` sans résumé reste muet, comme la lecture silencieuse de la to-do (ADR-0030). Hors `OK`, le résumé s'ajoute en troisième ligne, sous « statut : cause ». Le toast n'a pas de ton : il reste sobre. Le texte passe par l'environnement (`AGENTICOS_TOAST_RESUME`), jamais en argument, borné et revalidé par `Show-Toast.ps1` comme la cause (ADR-0017).
- Un texte affiché par React l'est toujours en texte : aucune insertion HTML.

### La réplique et la variable `{resume}` (D254)

- `persona.yaml` gagne la variable `{resume}` pour les événements de fin de run à verdict (`run_ok`, `run_partiel`, `run_panne`, `run_a_valider`, `run_a_repondre`). Pas `run_inconnu` : `INCONNU` veut dire « pas de ligne STATUT », et la phrase ne se lit que sous elle (précisé à la revue). Une réplique qui l'emploie habille la phrase de l'agent : « « {action} » est bouclé. {resume} ».
- **Tirage** : si le run porte un résumé et que la banque tirée a au moins une réplique qui emploie `{resume}`, le tirage ne retient que celles-là ; sinon le tirage est celui d'avant #9. Sans résumé, les répliques à `{resume}` sont écartées (variable nulle, règle existante).
- Le ton reste scripté (ADR-0008) : seule la phrase de l'agent est générée.

### Le ton (D255, D256, D257)

- **Trois tons** : `confiant`, `neutre`, `prudent`. Le ton d'une fin de run vient de l'**action** ; sans assez d'historique pour l'action, de la **semaine**. Les répliques d'ambiance de l'accueil (`debut_journee`, `inactivite`) suivent la semaine.
- **Action** (seuils fixes dans le code) :
  - assez d'historique : au moins 3 runs finis de l'action dans les 30 derniers jours ;
  - `prudent` : au moins 2 décisions retouchées ou rejetées parmi ses 5 dernières décisions mesurées (marques `qualite`, ADR-0039), ou au moins une `PANNE`, un `ECHEC` ou un `TIMEOUT` dans les 7 derniers jours ;
  - `confiant` : ses 3 dernières décisions mesurées « tel quel », et aucune panne dans les 7 derniers jours ;
  - `neutre` sinon.
- **Semaine** (7 jours glissants, toutes actions) : `prudent` si plus de 20 % des runs finis sont en `PANNE`, `ECHEC` ou `TIMEOUT`, ou plus de 30 % des décisions mesurées rejetées ; `confiant` si aucune panne, moins de 10 % de rejets et au moins 10 runs finis ; `neutre` sinon. Un geste automatique (ADR-0047) ne laisse pas de marque `qualite` : il ne pèse pas sur les décisions ; ses runs comptent comme les autres.
- **Calcul à la lecture** : fonctions pures (`src/izy/tone.ts`, horloge injectée) appliquées à l'index en mémoire (`meta.json` et `marks.json` déjà lus), sans lire ni écrire de fichier. `GET /api/izy/ton` rend `{ semaine, actions: { <actionId>: ton } }`. Le navigateur le lit au chargement et le relit après chaque fin de run : la réplique d'une fin de run est tirée avec la vue d'avant ce run. Une panne sur une action jusque-là fiable a donc une réplique « confiante », qui s'étonne, et le ton ne bascule qu'au run suivant (précisé à l'implémentation, 2 décembre 2026). Aucune série, aucun compteur n'est affiché (PRODUCT.md) : seul le choix des répliques change.
- **Format de `persona.yaml`** : sous-blocs facultatifs `confiant` et `prudent` (chacun `jarvis`, `glados` facultatif, 5 répliques au moins par voix), permis sur `run_ok`, `run_partiel`, `run_panne`, `run_a_valider`, `run_a_repondre`, `debut_journee` et `inactivite` ; le schéma les refuse ailleurs. Le ton `neutre` tire dans les banques actuelles. Un ton sans sous-bloc, ou sans réplique utilisable, retombe sur le tirage neutre.
- **Ordre du tirage** : ton (s'il a un sous-bloc), sinon saison de Noël (ADR-0035), sinon tirage ordinaire. En ton `prudent`, aucune réplique de Noël. Sacs propres à chaque sous-bloc (`<événement>:confiant_jarvis`…), remis à zéro quand `persona.yaml` change.
- Les répliques nouvelles passent par le skill `ecrire-comme-arnaud` avant d'entrer dans `persona.yaml` (consigne d'Arnaud du 2 décembre 2026), en plus des règles d'écriture de l'en-tête du fichier.

### Fournisseurs (D258)

Le préambule suffit (ADR-0005). Une consigne qui écrit sur la deuxième ligne contredit le contrat : `scripts/consignes/_extraction.md` d'AgentPO (« recopie cette heure sous la ligne de statut ») passe à « sous la ligne RESUME », par une PR sur master d'AgentPO.

## Conséquences

- Tout agent, tout fournisseur, reçoit la consigne nouvelle dès la livraison ; aucun fournisseur n'a de code à changer. Un agent qui l'ignore donne un run sans résumé, affiché comme avant : rien ne casse.
- Le toast `OK` est nouveau : les routines planifiées qui réussissent en produisent un quand l'agent écrit sa phrase. R25 est précisé dans le PRD.
- La phrase d'un agent arrive à l'écran et dans un toast : la garde est le seul passage, côté worker et côté serveur, et `Show-Toast.ps1` revalide encore.
- Le ton se calcule à chaque requête sur l'index : coût linéaire en nombre de runs, comme `/api/quality`.
- `persona.yaml` grossit d'environ 70 répliques ; leur ton est jugé par Arnaud à l'usage.
- Un run antérieur à #9 n'a pas de résumé : sa bulle, sa ligne de boîte et son toast restent ceux d'avant.
