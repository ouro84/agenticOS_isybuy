# Préparer les données avant l'agent

Une action `claude` peut lancer un script du fournisseur avant l'agent (ADR-0019). C'est ainsi qu'une routine AgentPO lit Jira par l'API REST avant que Claude démarre :

```yaml
  - id: audit-hygiene
    runner: claude
    cwd: ..
    prompt_file: ../scripts/consignes/audit-hygiene.md
    mcp: none
    setting_sources: [project, local]
    prepare:
      command: ../scripts/Get-JiraExtract.ps1
      args: [audit-hygiene, "{{prepare_dir}}"]
      preamble_file: ../scripts/consignes/_extraction.md
      expect: _manifeste.json
      success_codes: [0, 2]
      timeout: 10m
```

| Champ de `prepare` | Défaut | Règle |
|---|---|---|
| `command` | requis | Un `.ps1` ou un `.exe`, relatif au manifeste, lancé comme le runner `script` |
| `args` | aucun | Textes fixes. Seul jeton : `{{prepare_dir}}`, le dossier créé par iZy OS |
| `preamble_file` | aucun | Texte placé en tête de la consigne |
| `expect` | aucun | Fichier que le script doit écrire dans le dossier |
| `success_codes` | `[0]` | Codes de sortie qui valent succès |
| `timeout` | `10m` | `1h` au plus |

Ce qui se passe au lancement :

1. iZy OS crée `runs/<id>/prepare/` et lance le script. Sa sortie va dans le transcript, jetons et mots de passe reconnaissables masqués.
2. Le script échoue (code hors `success_codes`, délai dépassé, fichier `expect` absent, ou dossier vide sans `expect`) : le run finit en `PANNE`, la cause tient en une ligne, Claude n'est pas lancé et le coût est nul.
3. Sinon, l'agent reçoit le préambule `_statut.md`, le `preamble_file`, la consigne, puis une dernière ligne `Dossier préparé : <chemin>`. Le dossier est lisible par l'agent (`--add-dir`).

Le détail du run montre la ligne « Préparation » : issue, durée, code de sortie. `meta.json` la garde dans son champ `prepare`.

Les arguments arrivent au script par position. `-Profil x` ne marche pas : PowerShell reçoit `-Profil` comme une valeur. `{{param}}` n'est pas permis dans `args`, par prudence : le script tourne avec les droits du poste avant l'agent, et ses entrées doivent se lire en entier dans le manifeste.

`prepare` est interdit avec `skill` : la commande `/skill` doit rester seule en tête du message. Il marche avec `skill_file`.

« Continuer » ne relance pas la préparation. La suite garde le dossier préparé de son run d'origine en lecture. Une suite dont le `meta.json` porterait quand même un `prepare` finit en `ECHEC` sans rien lancer.

Le délai d'un run préparé vaut `prepare.timeout` plus `timeout` : le dashboard ne le déclare pas « sans nouvelles » avant. `mcp` et `setting_sources` sont relus dans le manifeste.

Avec `setting_sources: [project, local]`, ni les plugins ni les hooks ni les skills de mon profil ne sont chargés. Les skills du projet restent là.

Les deux autres runners : `script` prend `command` (un `.ps1` lancé par Windows PowerShell 5.1, ou un `.exe`) et `args` ; `cloud-trigger` prend `trigger_id`, s'affiche dans l'onglet Lancer et ne se lance pas.

Un champ inconnu donne un avertissement et est ignoré. Une action invalide est écartée seule, un YAML invalide écarte tout le manifeste.

Actions déclarées aujourd'hui :

| id | Fournisseur | Ce qu'elle lance | Paramètres |
|---|---|---|---|
| audit-hygiene | AgentPO | consigne claude | aucun |
| collecte-reporting | AgentPO | consigne claude | aucun |
| fin-de-sprint | AgentPO | consigne claude | aucun |
| rafraichissement-graphe | AgentPO | script (30 min) | aucun |
| product-spec | AgentPO | skill `product-spec` | `besoin` (texte) |
| refinement-council | AgentPO | skill par fichier (conseil de refinement) | `cle` (clé de ticket) |
| qa-testabilite | AgentQA | consigne claude : capture Jira, puis agent `testabilite` sur chaque ticket | `campagne` (clé d'epic ou de ticket), `tickets` (liste facultative, séparée par des virgules), `refaire` (`oui` ou `non`) |
| specs-reader-dossier | AgentPO | skill `specs-reader` | `dossier` (chemin) |
| specs-reader-ticket | AgentPO | skill `specs-reader` | `cle` (`IDT-n`) |
| brief-matinal | brief-matinal | déclencheur cloud, lecture seule | aucun |
| brief-etat | brief-matinal | consigne claude (haiku, 2 min) | aucun |

---
[Sommaire](../../guide-utilisateur.md)
