# Socle de la refonte « Le QG d'iZy » : ce que les écrans emploient

Phase 1 du portage (20 novembre 2026). Spécification : `DESIGN.md`. Référence visuelle : `docs/design/concours-ihm/synthese/v2.html`. Ce qui suit est en place dans `web/src/` ; un écran porté s'appuie dessus et ne redéfinit ni couleur, ni police, ni forme.

## Jetons (`tokens.css`)

- Couleurs en `light-dark(clair, sombre)` : le thème suit `color-scheme`. Système par défaut, `data-theme="light|dark"` sur `<html>` quand Arnaud force un thème (`theme.ts`). Pour une règle propre au sombre (plaque teintée, voyant allumé) : `:root[data-scheme='dark'] .x { … }`. `data-scheme` porte toujours le thème effectif.
- Neutres : `--color-bg`, `--color-surface` (panneau), `-surface-hover` (posé dedans, boutons, champs), `-surface-strong` (enfoncé, cases éteintes), `-border`, `-border-strong`, `-text`, `-text-muted`, `-text-faint`, `-focus`.
- Sarcelle : `--color-accent`, `-accent-strong` (texte, liens), `-accent-soft` (sélection), `-on-accent`. Elle veut dire « agir ici » ou « c'est le prochain », jamais décoration.
- Autres : `--color-plate` / `-on-plate` (en-tête de baie), `--color-screen` (visière d'iZy seulement), `--color-grid-line` (graphes temporels seulement), `--color-alarm-vignette`, `--color-scrim`, `--color-izy-*`.
- Statuts : `--color-status-<ok|partiel|panne|echec|a-valider|en-cours|timeout|arrete|inconnu|queue>` et `-soft`.
- Typo : `--font-display` (Oxanium : chiffres, titres, onglets, boutons, pastilles), `--font-sans` (Barlow : phrases), `--font-mono` (JetBrains Mono : outils, ids, chronos). Tailles `--text-*` (xs 12, s 13, small 13,5, m 15, control 14,5, title-sm 17, bubble 17, report 16,5, l 20, xl 24, title 26, 2xl 28, value 40, count 46, display 56, timer 64). Graisses `--weight-regular` 500 → `--weight-black` 800. Capitales espacées (`--tracking-label`) : pastilles de statut seulement.
- Espace : `--space-1` à `-8` (4 à 72 px), `--space-gap` 20 px entre panneaux, `--panel-pad-y/x`, `--gutter`, `--layout-width` 1840 px.
- Formes : `--cut-xl` 16 (palette), `-l` 14 (panneau, voyant), `-m` 12 (toast), `-s` 10 (tuile, baie), `-btn` 9, `-slot` 8, `-xs` 6 (pastille, repère), `-2xs` 5 ; `--skew-gauge` -18°, `--skew-chip` -12°. Arrondis : `--radius-s` 3 (kbd), `--radius-control` 2 (champ), `--radius-l` 18 (bulle). Pas de pilule.
- Ombres : `--shadow-raised` et `--shadow-toast` sont des `drop-shadow()` à poser dans `filter:` (elles suivent les coins coupés) ; `--shadow-bubble` en `box-shadow`.
- Mouvement : `--motion-fast` 120, `-hover` 150, `-base` 200, `-slow` 350, `-step` 450, `-stamp` 450, `-bump` 500, `-draw` 900, `-fresh` 1200, `-alarm` 1400, `-fresh-alarm` 2400 ; `--ease-out`, `--ease-pop`, `--ease-bump`. Tout tombe à 0,01 ms sous `prefers-reduced-motion` (bloc global dans `styles.css`). Aucune boucle : pas d'`infinite`.
- Colonnes de l'Historique : `--col-status|provider|date|duration|cost|read`. Tailles d'iZy : `--izy-size` 44, `-hero` 236, `-run` 88, `-finale` 190, `-toast` 40.
- Le bloc « Compatibilité » en fin de fichier garde les anciens noms (`--color-shell`, `--color-laiton`, `--radius-pill`…) pour les écrans pas encore portés. Ne pas les employer ; supprimer un alias quand plus rien ne s'en sert.

## Classes communes (`styles.css`)

| Classe | Usage |
|---|---|
| `.page` | conteneur d'écran (1840 px, marges `--gutter`, 24 px en haut, 40 en bas) ; `.pagehead` + `.pagehead__title` (h1 28 px) |
| `.panel` (+ `data-tick`, `.panel--raised`, `--cut`) | panneau à coins coupés, angle dans la couleur de la zone (`data-tick="EN_COURS"`, `"accent"`, `"PANNE"`, `"TIMEOUT"`, tout statut) |
| `.zone-head`, `__title`, `__count` (`<b>` + `__unit`) | en-tête de zone : chevron `--tick`, titre 20 px, compteur 46 px |
| `.badge` (+ `data-status`, `data-queued`, `.badge--lg`, `.badge--compact`) | pastille de statut ; via `<StatusBadge status size="lg" />` |
| `.glyph` | pictogramme de statut 15 px ; via `<StatusGlyph status />` |
| `[data-status="X"]` sur n'importe quel élément | pose `--badge-fg` et `--badge-bg` du statut : à lire dans une règle d'écran |
| `.slot` (+ `data-status`, `.slot--report`, `.slot--empty`, `--slot-size`) | case d'objet |
| `.gauge` (+ `data-tone`, `--gauge-h`, enfants `<i data-on>` / `<i data-now>`) | jauge segmentée, toujours `aria-hidden` |
| `.btn` + `--primary`, `--danger` (`data-armed`), `--ghost`, `--toggle` (`aria-pressed`), `--sm`, `--big`, `--icon`, `.is-charged` | boutons à coins coupés ; indisponible = `aria-disabled="true"` + `.btn-reason` dessous. `.btn-primary`, `.btn-soft`, `.btn--quiet` restent des alias |
| `.seg`, `.seg__label`, `.seg__item` (`aria-pressed` ou `aria-selected`) | sélecteur segmenté (filet bas sarcelle sur l'actif) |
| `.field`, `__label`, `__hint`, `__error` ; `.input` (`--mono`, `--area`, `aria-invalid`) | champs 44 px |
| `.chip` (mono, clé de ticket, fournisseur), `.lamp` (losange de non-lu), `.kbd` | puces |
| `.is-fresh`, `.is-fresh-alarm`, `.vignette.is-playing` | effets joués une fois (retirer puis remettre la classe pour rejouer) |
| `.empty`, `.banner`, `.state`, `.prose`, `.facts` / `.fact`, `.hero`, `.section` | états, compte rendu, fiche (restylés ; à reprendre par l'écran Run) |

## Composants

- `components/Hud.tsx` : `<Panel tick raised as>`, `<ZoneHeader title count unit id level>`, `<Slot size status report empty label>`, `<Gauge total filled current tone height>`.
- `components/StatusBadge.tsx`, `StatusGlyph.tsx` : pictogrammes 20×20 de la maquette (`GlyphShape` exporté), plus aucune rotation.
- `components/Icons.tsx` : icônes du QG en 24×24 (`HomeIcon`, `PulseIcon`, `GridIcon`, `ListIcon`, `CommandIcon`, `SoundOnIcon`, `SoundOffIcon`, `SunIcon`, `MoonIcon`, `CloseIcon`, `BrandLogo`) en plus des anciennes. Les autres pictogrammes de la maquette (`i-tool`, `i-chat`, `i-claude`, `i-script`, `i-cloud`, `i-cal`…) sont à ajouter là au besoin, même gabarit.
- `components/Link.tsx` : passe désormais `aria-*` et `data-*`.
- `components/Header.tsx` : barre haute. `data-route` sur `.topbar` ; `.topbar__slot` est la place réservée (bulle d'iZy ; toast logé sur l'accueil ≥ 1680 px à faire par l'écran Accueil, écarts 1 et 2 de DESIGN.md).

## iZy

- `izy/IzyFigure.tsx` : `<IzyFigure state="calme|travail|inquiet|content" size="var(--izy-size-hero)" tool="jira" mark="A_VALIDER" effect="burst|party" effectKey={n} label="iZy, au travail" />`. Sursaut joué seul à chaque changement d'état ; onde ou confettis une fois par nouvelle `effectKey`. `IZY_STATE_LABELS` donne « au travail »… Le socle radial de l'accueil n'est pas dans le composant (à poser par l'écran).
- `izy/store.ts` : `useIzyView()` renvoie `{ state, expression, mark, activity, mood }`, publié par la miniature (`Izy.tsx`, logique `state.ts` inchangée). L'accueil pose le grand iZy avec, sans recalculer.
- Correspondance des mines : neutre et à valider → calme (losange A_VALIDER en pastille), concentré → travail, panne et hors ligne → inquiet, content → content.
- Sur l'accueil, la miniature doit disparaître quand l'écran Accueil pose iZy en grand : `.topbar[data-route='home'] .izy { display: none }` (pas encore posé, sinon iZy disparaîtrait de l'accueil actuel). La bulle vit avec la miniature (`Bubble.tsx`) ; la porter dans la colonne « En mission » relève de l'écran Accueil.

## Conventions

- Statut = pictogramme + libellé + couleur, jamais la couleur seule. Capitales seulement dans `.badge`.
- Rien ne se soulève au survol (fond ou bord seulement) ; seul le bouton s'enfonce de 1 px.
- Thème sombre : pas d'aplat plein sur une grande surface, fond teinté `color-mix(in srgb, <couleur> 16 à 22 %, var(--color-surface))` sous `:root[data-scheme='dark']`.
- Vérifier chaque écran à 700 et 1920 px, clair et sombre, clavier, mouvement réduit.
- Son de fin de run coupé par défaut (`prefs.ts`, note d'ADR-0016) ; bouton dans la barre haute, commande dans la palette.
