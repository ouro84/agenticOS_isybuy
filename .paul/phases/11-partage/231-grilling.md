# Grilling #231 — Valeur de poste facultative dans le manifeste

9 décembre 2026. Issue #231 (jalon M10), décisions sources D409 et D434 (`49-50-grilling.md`), D443 (`221-grilling.md`), décision d'Arnaud au grilling d'ouro84/agentpo#237 : AgenticOS offre une valeur de poste facultative. Un round de questions à Arnaud ; les faits ci-dessous ont été vérifiés dans le code et dans le manifeste d'AgentPO le même jour.

## Faits vérifiés

- ADR-0065 ne connaît pas de valeur facultative : une valeur citée, non réglée et sans défaut, fait refuser chaque action qui la cite (D443, `resolveUncached` de `src/registry/station-values.ts`). Un champ de déclaration inconnu (`facultative`) est ignoré avec un avertissement.
- AgentPO (`.agenticos/actions.yaml` après ouro84/agentpo#237) déclare `agentqa` (type `dossier`, sans défaut) et ne la cite que dans `add_dirs` : `{{poste.agentqa}}/.claude/agents` dans `product-spec`, `{{poste.agentqa}}/campagnes` et `{{poste.agentqa}}/.claude/agents` dans les deux révisions de spec. Aucune règle d'`allowedTools` ne la cite. AgentQA n'est installé que chez Arnaud (D409) : chez Laurent, ces trois actions disparaîtraient.
- `allowedTools` n'accorde que des droits, et `add_dirs` n'ouvre que des dossiers : retirer une entrée de l'une ou l'autre ne peut que restreindre un run (ADR-0006). `proposable_tools` n'admet pas de valeur de poste (D438).
- La fiche d'une action (`ActionFormView`) ne montre aujourd'hui ni `add_dirs` ni `allowedTools` ; seul l'aperçu d'un fournisseur en attente (`ProvidersPending`) les liste. La santé (`/api/health`, `registryErrors`) montre les erreurs du registre, pas ses avertissements ; le diagnostic du poste (#223) a un contrôle `valeurs-poste`, vert quand aucune erreur `poste.*` n'existe.
- Le chemin d'une valeur est signé (ADR-0013) avant le contrôle de genre : un dossier créé plus tard relit le registre de lui-même, même pour un défaut introuvable.

## Décisions

- **D475** — **Déclaration.** Une valeur devient facultative par `facultative: true` dans sa déclaration du bloc `poste:`, à côté de `type`, `description` et `defaut`. Une seule déclaration fait foi pour toutes les citations. Autre chose qu'un booléen est une erreur de déclaration ; `facultative: false` équivaut à l'absence du champ.
- **D476** — **Ce qui tombe.** Une facultative non réglée (ni dans `config.yaml` ni par un défaut présent sur le disque) fait tomber, sans erreur, chaque entrée d'`add_dirs` et chaque règle d'`allowedTools` qui la cite ; l'action charge avec le reste. Une règle qui cite plusieurs valeurs tombe dès que l'une est une facultative non réglée. Seule la suppression est permise : rien n'est remplacé ni élargi (ADR-0006, ADR-0015). Une erreur d'une autre valeur de la même action la refuse quand même (D443).
- **D477** — **Champs où elle ne peut pas tomber.** Citer une facultative dans `skill_file`, `prompt_file`, `command`, `args` ou le bloc `prepare` est une faute du manifeste : l'action est refusée sur tout poste, même là où la valeur est réglée, pour que l'auteur la voie tout de suite.
- **D478** — **Réglée mais invalide.** Une facultative écrite dans `config.yaml` mais refusée (forme, caractère, introuvable, mauvais genre) refuse l'action avec l'erreur qui nomme la clé, comme aujourd'hui (D443) : une faute de frappe se voit. Un défaut du manifeste introuvable sur le disque vaut « non réglée » (l'outil n'est pas installé) ; un défaut présent mais du mauvais genre, ou mal formé, reste une erreur.
- **D479** — **Affichage.** Une facultative non réglée n'est ni une erreur ni un avertissement de registre : la santé reste muette et le registre charge sans avertissement. La fiche de l'action porte une ligne discrète qui nomme la valeur et ce qui tombe ; le contrôle `valeurs-poste` du diagnostic reste vert et cite les facultatives non réglées.
- **D480** — **Rien ne change sans facultative.** Un manifeste sans `facultative` donne un registre identique à l'octet ; la trace de ce qui est tombé n'apparaît dans une action que si quelque chose est tombé, et n'entre jamais dans un run ni dans `meta.json`.

## Suites

- ADR-0065 complétée par un ajout daté (pas de nouvelle ADR).
- PRD : `docs/prd/06-27-installation-et-mise-a-jour-m10.md`, R250 à R253.
- Guide `14-declarer-une-action`, `docs/guide/` du diagnostic si son texte cite le contrôle `valeurs-poste`.
- Côté AgentPO : `facultative: true` sur la déclaration d'`agentqa`.
