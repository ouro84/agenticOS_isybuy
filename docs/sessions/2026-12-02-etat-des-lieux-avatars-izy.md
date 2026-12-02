# État des lieux — avatars d'iZy au choix (#83), 2 décembre 2026

## Fait

- **#83 livrée** : PR #147 (fusion `bdd6b60`). ADR-0049 (D259 à D270), PRD R141, guide utilisateur, DESIGN.md (section « Avatars »), plan `.paul/phases/11-partage/83-avatars-PLAN.md`.
- Cinq avatars : Robot (défaut, rendu inchangé, prouvé par `test/fixtures/izy/robot-avant-83.json`), Renard low poly, Ours polaire, Claude (mascotte pixel), Axolotl. Six états chacun, pastilles, onde des runs actifs, confettis et bonnet de décembre ancré par avatar.
- Choix par les vignettes en tête du menu d'iZy et par une commande par avatar dans la palette Ctrl+K ; préférence `avatar` du navigateur, lue de façon défensive.
- Coquille commune pure (`figureView.ts`), corps par avatar (`web/src/izy/avatars/`), kit des animaux (`avatarKit.ts`), bonnet pur (`hatView.ts`) ; `IzyHat.tsx` supprimé. Aucune route ni aucun fichier côté serveur.
- Maquettes passées par `/impeccable:impeccable`, choisies par Arnaud en trois planches ; noms et libellés validés à part.
- Revue indépendante (opus) : huit constats, tous traités (test du robot contre son rendu d'avant, commentaires, mouvement réduit…).
- CI locale 4 165 tests (4 158 passés, 0 échec) ; CI GitHub verte. Livrée à 15 h 55 (`pull --ff-only` et `npm run build` ; serveur non relancé, aucun code serveur changé, nouveau bundle servi).

## Preuve réelle

Captures dans `docs/design/avatars-83/preuves/`, bonnet visible, serveur de production et runs réels « Santé des connecteurs » :

- accueil, Ours au travail puis calme (`20261202-152547-sante-connecteurs-d95d`) ;
- carte du run, Renard, et fin de run, Axolotl (`20261202-152232-sante-connecteurs-ed55`) ;
- toast web de fin de run, Ours content (`20261202-152731-sante-connecteurs-22fd`).

## Reste

- M10 reste ouvert : prompt d'installation du README, `runs/` par poste, fédération des manifestes (#11).
- Vu en passant, sans lien avec #83 : à 800 px de large, la carte « Dernière action » de l'accueil laisse un texte se chevaucher avec « Équipement ».
