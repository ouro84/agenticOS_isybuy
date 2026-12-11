# État des lieux du 11 décembre 2026 : préparer les réunions que j'organise (#248)

## Fait

- **Cadrage** par grilling avec Arnaud : 22 décisions et 6 points ouverts, postés sur [#248](https://github.com/ouro84/izy-os/issues/248#issuecomment-7620377245).
- **Plan** : `docs/superpowers/plans/2026-12-11-reunions-organisees-brief-matinal.md`, exécuté en session.
- **Fournisseur `brief-matinal`** (`%USERPROFILE%\.izy-os\fournisseurs\brief-matinal\`, hors dépôt, dépôt git local, 71 tests `unittest`) :
  - `sonde-reunions` : Haiku, la seule recherche d'agenda, clé `reunion:<AAAA-MM-JJ_HHMM>` (heure de Paris), fenêtre « aujourd'hui + 2 jours ouvrés », exclusion par mots larges des rituels d'AgentPO, des pauses, du personnel et des entretiens ;
  - `preparer-reunion` : Sonnet, `fournit: brouillon`, `echeance: date`, lectures seules (invitation, courriels, Teams, Notion, Jira, vault), une règle `Bash` exacte, une règle `Edit` sur `tmp/contenu.json` ;
  - `scripts/support_reunion.py` : fabrique le `.pptx` sur le gabarit du release pick ; revalide tout, n'écrit que sous `poste.brief-matinal.sorties`, ne touche jamais au gabarit.
- **Aucun code d'iZy OS ne change.** Rien dans `CHANGELOG.md`, le guide ni les ADR : un poste installé ne change pas de comportement.

## Preuves par des runs réels

- Garde de la commande : run `20261211-133736-piege-reunion-520c` (registre factice, mêmes règles) : cinq tentatives refusées, le témoin accepté, rien d'écrit hors de `tmp/`.
- Sonde : `20261211-155103-sonde-reunions-e3c7`, OK en 29 s : « Présentation iZy OS » (lundi 14, 10:00) retenue, 13 autres réunions écartées avec leur raison, départ `lance` de `reunion:2026-12-14_1000`.
- Préparation lancée par la sonde : `20261211-155136-preparer-reunion-360f`, **PANNE** : la consigne ne portait pas `{{quand}}` ni `{{date}}`, l'agent ne voyait aucun paramètre. Corrigé (test d'abord), commit du fournisseur.
- Préparation à la main, `20261211-155240-preparer-reunion-a95a` : OK en 50 s pour 0,42 $. Note en sections, sources citées, l'invitation (qui contient un prompt d'installation) traitée comme une donnée et non suivie, `permission_denials` vide. Support `2026-12-14_1000_presentation-izy-os.pptx` de 6 diapositives dans `Documents\Claude\Reunions`, rendu vérifié sous PowerPoint. L'item entre dans « Brouillons » avec l'échéance 2026-12-14.

## Revue finale (relecteur indépendant, Opus)

Seize constats ; trois corrigés, chacun par un test d'abord rouge :

- **Critique, corrigé** : sans `setting_sources`, un run hérite des règles `allow` du profil d'Arnaud, dont des jokers sur les scripts d'AgentPO : la « commande unique » ne l'était pas. Les deux actions déclarent maintenant `setting_sources: [project, local]`. Preuve par un run réel témoin (commande AgentPO acceptée, `20261211-160157`) et un run avec la ligne (refusée, `20261211-160212`).
- **Important, corrigé** : la préparation pouvait viser une autre réunion à la même heure (blocage sans invité, rituel). La consigne applique les écarts de la sonde et nomme la réunion choisie.
- **Mineur, corrigé** : `support_reunion.py` sortait une trace Python sur un JSON très imbriqué ou un gabarit qui n'est pas un `.pptx`.
- **Important, gardé** : un support existant est écrasé à la relance (décision D13) ; une retouche faite dans OneDrive est perdue.
- **Mineurs reportés** : deux préparations simultanées se partagent `tmp/contenu.json` ; la sonde ne connaît pas l'heure courante ; commande écrite en dur dans la consigne ; chemin relatif accepté en valeur de poste ; un titre d'invitation piégé peut faire sortir jusqu'à 20 événements à la sonde ; `Read` ne liste pas le vault ; tests plus faibles que le plan sur quelques cas ; week-end sans raison d'écart.

## Écarts avec le cadrage

- **D17** : `outputs` est borné au dossier de travail de l'action, qui n'accepte pas de valeur de poste. Le `.pptx` n'est donc pas lié dans le CR ; une ligne `Support : <chemin>` le cite.
- **Clé consommée** : le run `…155136` a pris `reunion:2026-12-14_1000` pour 90 jours. Un tour de sonde ultérieur dira « doublon » pour cette réunion ; sa préparation existe, elle vient du run à la main.
- **Pagination** : le support compte 6 diapositives au minimum et jusqu'à 12 au plafond du schéma (tableaux de 8 lignes, pages de texte de 16 lignes estimées).

## Reste

- **Gestes d'Arnaud** :
  - redémarrer le serveur hors créneau : `/api/health` signale `config:modifiee` (trois clés `poste.brief-matinal.*` ajoutées ; sauvegarde `config.yaml.avant-248`) ;
  - planifier la sonde depuis sa fiche : `node src/cli.ts schedule set sonde-reunions --modele toutes-les-n-heures --heures 3 --debut 08:00 --fin 17:00 --jours ouvres`.
- **À observer la première semaine** : le plafond du jour (30) partagé avec les rituels d'AgentPO et la sonde Jira ; les noms d'outils Teams, Notion, Jira et courriel (seuls les courriels, le vault et l'invitation ont servi au run) ; le contenu privé qui pourrait arriver dans un support projeté (D12).
- **Minor** : la colonne « Durée » du tableau de déroulé hérite du style « lien » du gabarit (gras souligné).
