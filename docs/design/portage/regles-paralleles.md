# Règles communes aux quatre agents d'écran (portage, phase 2)

Quatre agents travaillent en même temps dans la même copie de travail, branche `feat/refonte-ihm`. Pour ne pas se marcher dessus :

1. **Ne modifie que tes fichiers** (liste dans ta consigne). Tu peux créer de nouveaux fichiers préfixés par ton écran (ex. `web/src/components/HomeAnnunciator.tsx`, `web/src/home.css`).
2. **Fichiers communs en lecture seule** : `tokens.css`, `styles.css`, `fonts.css`, `main.tsx`, `App.tsx`, `routes.ts`, `api.ts`, `components/Icons.tsx`, `components/Hud.tsx`, `components/StatusGlyph.tsx`, `components/StatusBadge.tsx`, `components/Header.tsx`, `izy/*`, `finish/*` (sauf mention contraire). Un pictogramme qui manque va dans un fichier d'icônes à toi. Une variable CSS qui manque se déclare dans ta propre feuille, sous un sélecteur de ton écran. Si un fichier commun doit vraiment changer, ne le change pas : écris le besoin dans ton compte rendu.
3. **Une nouvelle feuille CSS** s'importe depuis ton composant d'écran (`import './home.css'`), pas depuis `main.tsx`.
4. **Pas de `npm run build`** (il vide `dist/`, partagé) et **pas de suite complète `npm test`** (quatre suites en même temps faussent les tests de délai). Lance `npm run typecheck` (il voit les autres agents : une erreur dans un fichier qui n'est pas à toi n'est pas la tienne, signale-la) et les tests ciblés qui touchent tes fichiers : `node --test test/<fichier>.test.ts`.
5. **Rendu** : le serveur de dev Vite tourne sur `http://localhost:5173` (rechargement à chaud). Ne l'arrête pas, ne le relance pas, ne touche pas au serveur 4680. Ouvre ton propre onglet dans le navigateur intégré, vérifie que tu agis bien sur lui, ferme-le à la fin. Vérifie ton écran à 700 et 1920 px, en clair et en sombre (bouton de thème de la barre haute), et au clavier.
6. **Pas de commit, pas de changement de branche** : la session principale commite.
7. Tiens `docs/design/portage/<ton écran>/etat.md` à jour : une ligne sur ton étape en cours.
