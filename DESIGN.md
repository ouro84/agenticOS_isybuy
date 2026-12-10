---
name: iZy OS
description: Le QG d'iZy, un HUD de jeu vidéo d'où Arnaud lance, suit et relit ses agents Claude.
colors:
  # Valeurs normatives en OKLCH, relevées dans docs/design/concours-ihm/synthese/v2.html.
  # Noms : ceux de web/src/tokens.css quand le rôle survit (voir « Portage : correspondance des jetons »).
  # Thème clair (« QG de jour »)
  bg: "oklch(95.2% 0.013 250)"
  surface: "oklch(99.3% 0.004 250)"
  surface-hover: "oklch(96.4% 0.011 250)"
  surface-strong: "oklch(93.5% 0.016 250)"
  border: "oklch(83% 0.024 255)"
  border-strong: "oklch(60% 0.04 258)"
  text: "oklch(23% 0.045 268)"
  text-muted: "oklch(40% 0.04 265)"
  text-faint: "oklch(47% 0.035 262)"
  accent: "oklch(47% 0.1 195)"
  accent-strong: "oklch(40% 0.09 198)"
  accent-soft: "oklch(92.5% 0.045 192)"
  on-accent: "oklch(99% 0.005 195)"
  focus: "oklch(45% 0.12 200)"
  screen: "oklch(23% 0.045 266)"
  plate: "oklch(28% 0.045 266)"
  on-plate: "oklch(96% 0.01 250)"
  grid-line: "oklch(86% 0.02 250 / 0.55)"
  alarm-vignette: "oklch(55% 0.2 28 / 0.28)"
  status-ok: "oklch(43% 0.12 150)"
  status-ok-soft: "oklch(93.5% 0.05 150)"
  status-partiel: "oklch(47% 0.1 72)"
  status-partiel-soft: "oklch(94.5% 0.06 88)"
  status-panne: "oklch(49% 0.19 28)"
  status-panne-soft: "oklch(94% 0.035 28)"
  status-echec: "oklch(47% 0.19 12)"
  status-echec-soft: "oklch(94% 0.035 12)"
  status-a-valider: "oklch(47% 0.21 330)"
  status-a-valider-soft: "oklch(94% 0.045 330)"
  status-en-cours: "oklch(47% 0.15 255)"
  status-en-cours-soft: "oklch(94% 0.035 255)"
  status-timeout: "oklch(50% 0.14 50)"
  status-timeout-soft: "oklch(94.5% 0.045 55)"
  status-arrete: "oklch(44% 0.04 262)"
  status-arrete-soft: "oklch(93% 0.015 262)"
  status-inconnu: "oklch(46% 0.008 260)"
  status-inconnu-soft: "oklch(93% 0.005 260)"
  status-queue: "oklch(45% 0.05 95)"
  status-queue-soft: "oklch(94% 0.03 95)"
  # Thème sombre (« QG de nuit »)
  bg-dark: "oklch(16.5% 0.03 268)"
  surface-dark: "oklch(21% 0.035 266)"
  surface-hover-dark: "oklch(24.5% 0.04 265)"
  surface-strong-dark: "oklch(28% 0.045 264)"
  border-dark: "oklch(35% 0.045 262)"
  border-strong-dark: "oklch(56% 0.06 255)"
  text-dark: "oklch(94.5% 0.014 250)"
  text-muted-dark: "oklch(81% 0.028 252)"
  text-faint-dark: "oklch(72% 0.034 255)"
  accent-dark: "oklch(83% 0.12 192)"
  accent-strong-dark: "oklch(86% 0.11 192)"
  accent-soft-dark: "oklch(31% 0.06 200)"
  on-accent-dark: "oklch(18% 0.035 265)"
  focus-dark: "oklch(86% 0.12 192)"
  screen-dark: "oklch(14% 0.035 268)"
  plate-dark: "oklch(31% 0.05 262)"
  on-plate-dark: "oklch(94.5% 0.014 250)"
  grid-line-dark: "oklch(30% 0.04 262 / 0.38)"
  alarm-vignette-dark: "oklch(60% 0.2 28 / 0.3)"
  status-ok-dark: "oklch(80% 0.15 150)"
  status-ok-soft-dark: "oklch(30% 0.06 150)"
  status-partiel-dark: "oklch(84% 0.12 85)"
  status-partiel-soft-dark: "oklch(31% 0.055 85)"
  status-panne-dark: "oklch(75% 0.16 30)"
  status-panne-soft-dark: "oklch(31% 0.075 30)"
  status-echec-dark: "oklch(74% 0.16 12)"
  status-echec-soft-dark: "oklch(31% 0.075 12)"
  status-a-valider-dark: "oklch(77% 0.17 330)"
  status-a-valider-soft-dark: "oklch(31% 0.08 330)"
  status-en-cours-dark: "oklch(77% 0.13 250)"
  status-en-cours-soft-dark: "oklch(31% 0.07 255)"
  status-timeout-dark: "oklch(81% 0.13 58)"
  status-timeout-soft-dark: "oklch(32% 0.06 55)"
  status-arrete-dark: "oklch(78% 0.04 262)"
  status-arrete-soft-dark: "oklch(31% 0.025 262)"
  status-inconnu-dark: "oklch(77% 0.01 260)"
  status-inconnu-soft-dark: "oklch(30% 0.008 260)"
  status-queue-dark: "oklch(82% 0.05 95)"
  status-queue-soft-dark: "oklch(31% 0.035 95)"
  # Communs aux deux thèmes
  izy-glow-calme: "oklch(86% 0.13 192)"
  izy-glow-travail: "oklch(82% 0.13 250)"
  izy-glow-inquiet: "oklch(78% 0.17 32)"
  izy-glow-content: "oklch(86% 0.16 150)"
  izy-glow-a-valider: "oklch(80% 0.14 330)"
  izy-glow-hors-ligne: "oklch(66% 0.012 260)"
  scrim: "oklch(15% 0.03 265 / 0.55)"
typography:
  display:
    fontFamily: "Oxanium, Bahnschrift, system-ui, sans-serif"
    fontSize: "3.5rem"
    fontWeight: 800
    lineHeight: 1
    fontFeature: "'tnum' 1"
  headline:
    fontFamily: "Oxanium, Bahnschrift, system-ui, sans-serif"
    fontSize: "1.75rem"
    fontWeight: 700
    lineHeight: 1.15
  title:
    fontFamily: "Oxanium, Bahnschrift, system-ui, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "0.005em"
  title-sm:
    fontFamily: "Oxanium, Bahnschrift, system-ui, sans-serif"
    fontSize: "1.0625rem"
    fontWeight: 600
    lineHeight: 1.25
  count:
    fontFamily: "Oxanium, Bahnschrift, system-ui, sans-serif"
    fontSize: "2.875rem"
    fontWeight: 800
    lineHeight: 0.9
    fontFeature: "'tnum' 1"
  value:
    fontFamily: "Oxanium, Bahnschrift, system-ui, sans-serif"
    fontSize: "1.75rem"
    fontWeight: 800
    lineHeight: 1.1
    fontFeature: "'tnum' 1"
  control:
    fontFamily: "Oxanium, Bahnschrift, system-ui, sans-serif"
    fontSize: "0.90625rem"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "0.01em"
  tab:
    fontFamily: "Oxanium, Bahnschrift, system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 600
    lineHeight: 1
    letterSpacing: "0.01em"
  status:
    fontFamily: "Oxanium, Bahnschrift, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "0.07em"
  body:
    fontFamily: "Barlow, 'Segoe UI Variable Text', system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 500
    lineHeight: 1.45
    fontFeature: "'tnum' 1"
  body-l:
    fontFamily: "Barlow, 'Segoe UI Variable Text', system-ui, sans-serif"
    fontSize: "1.0625rem"
    fontWeight: 500
    lineHeight: 1.45
  report:
    fontFamily: "Barlow, 'Segoe UI Variable Text', system-ui, sans-serif"
    fontSize: "1.03125rem"
    fontWeight: 500
    lineHeight: 1.6
  small:
    fontFamily: "Barlow, 'Segoe UI Variable Text', system-ui, sans-serif"
    fontSize: "0.84375rem"
    fontWeight: 500
    lineHeight: 1.4
  timer:
    fontFamily: "'JetBrains Mono', 'Cascadia Mono', Consolas, ui-monospace, monospace"
    fontSize: "4rem"
    fontWeight: 500
    lineHeight: 1
    letterSpacing: "-0.02em"
    fontFeature: "'tnum' 1"
  mono:
    fontFamily: "'JetBrains Mono', 'Cascadia Mono', Consolas, ui-monospace, monospace"
    fontSize: "0.8125rem"
    fontWeight: 400
    lineHeight: 1.45
  mono-strong:
    fontFamily: "'JetBrains Mono', 'Cascadia Mono', Consolas, ui-monospace, monospace"
    fontSize: "0.875rem"
    fontWeight: 500
    lineHeight: 1.4
rounded:
  none: "0px"
  field: "2px"
  kbd: "3px"
  bubble-tail: "4px"
  bubble: "18px"
spacing:
  "1": "4px"
  "2": "8px"
  "3": "12px"
  "4": "16px"
  "5": "24px"
  "6": "32px"
  "7": "48px"
  "8": "72px"
  gap: "20px"
  panel-y: "20px"
  panel-x: "22px"
components:
  button:
    backgroundColor: "{colors.surface-hover}"
    textColor: "{colors.text}"
    typography: "{typography.control}"
    rounded: "{rounded.none}"
    padding: "0 16px"
    height: "40px"
  button-hover:
    backgroundColor: "{colors.surface-strong}"
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.on-accent}"
    typography: "{typography.control}"
    rounded: "{rounded.none}"
    padding: "0 16px"
    height: "40px"
  button-primary-hover:
    backgroundColor: "{colors.accent-strong}"
  button-danger:
    backgroundColor: "{colors.status-panne-soft}"
    textColor: "{colors.status-panne}"
    rounded: "{rounded.none}"
    padding: "0 26px"
    height: "52px"
  button-danger-armed:
    backgroundColor: "{colors.status-panne}"
    textColor: "{colors.surface}"
  button-ghost:
    textColor: "{colors.text}"
    rounded: "{rounded.none}"
    padding: "0 10px"
    height: "32px"
  button-sm:
    padding: "0 10px"
    height: "32px"
  button-big:
    padding: "0 26px"
    height: "52px"
  status-pill:
    typography: "{typography.status}"
    rounded: "{rounded.none}"
    padding: "0 9px 0 7px"
    height: "24px"
  status-pill-lg:
    rounded: "{rounded.none}"
    padding: "0 12px 0 9px"
    height: "32px"
  panel:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.none}"
    padding: "20px 22px"
  nav-tab:
    textColor: "{colors.text-muted}"
    typography: "{typography.tab}"
    padding: "0 14px"
    height: "64px"
  nav-tab-active:
    textColor: "{colors.text}"
  annunciator:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text-muted}"
    rounded: "{rounded.none}"
    padding: "14px 18px"
  input:
    backgroundColor: "{colors.surface-hover}"
    textColor: "{colors.text}"
    rounded: "{rounded.field}"
    padding: "10px 12px"
    height: "44px"
  segmented:
    backgroundColor: "{colors.surface-hover}"
    textColor: "{colors.text-muted}"
    padding: "3px"
    height: "34px"
  segmented-active:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
  bubble:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    typography: "{typography.body-l}"
    rounded: "{rounded.bubble}"
    padding: "16px 18px"
  toast:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.none}"
    padding: "10px"
    width: "520px"
  palette:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.none}"
    padding: "14px"
    width: "640px"
  bay-header:
    backgroundColor: "{colors.plate}"
    textColor: "{colors.on-plate}"
    padding: "9px 14px"
  slot:
    backgroundColor: "{colors.surface-hover}"
    textColor: "{colors.accent-strong}"
    size: "40px"
  history-row:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    padding: "9px 12px"
---

# Design System: iZy OS

Écrit le 20 novembre 2026 d'après la maquette validée par Arnaud ce jour-là : `docs/design/concours-ihm/synthese/v2.html` (fichier autonome, quatre écrans `#accueil`, `#run`, `#actions`, `#historique`, deux thèmes, 700 à 1920 px). C'est une **refonte** : le monde « La loge » (17 novembre 2026) est remplacé, pas complété. Toute valeur ci-dessous a été relevée dans la maquette ; ce qu'elle ne montre pas et qu'il a fallu trancher est signalé par « (décision de portage) ». La maquette est un fichier HTML ; le système se porte dans `web/src/` (React, Vite, Motion, cmdk, Radix), jetons dans `web/src/tokens.css`.

## Overview

**Creative North Star : « Le QG d'iZy »**

iZy OS est le quartier général d'un petit robot, iZy, qui suit les agents d'Arnaud au travail. L'interface est un HUD de jeu vidéo assumé : panneaux à coins coupés, cases d'objet, jauges segmentées, voyants qui s'allument quand ils ont quelque chose à dire, effets joués une fois quand un événement arrive. Le jeu prête sa langue visuelle ; la structure des pages vient du cockpit (artiste A du concours) : un annonciateur de cinq voyants, des graphes du temps (frise « Aujourd'hui », enregistreur du run, carte des passages, relevé de l'historique).

La décision d'Arnaud (`docs/design/concours-ihm/synthese/brief-synthese.md`) : le monde de l'artiste C « Jeu vidéo » (mascotte, interactions, design global) posé sur l'agencement des pages de l'artiste A « Cockpit », plus trois emprunts de A : le seuil d'urgence de 3 jours sur « À relire », le pré-vol du lancement, le relevé de l'historique. L'artiste B « Immersif » n'est pas retenu.

L'onglet reste ouvert toute la journée et se lit de loin, par fragments. Le système est donc calme au repos (fond uni, voyants éteints, aucun mouvement continu) et franc à l'événement (voyant allumé, iZy qui change de forme, toast, un effet bref). Le jury a vérifié la lecture à deux mètres : à l'échelle 0,25, l'annonciateur se lit sans zoom.

**Key Characteristics :**

- Panneaux à coins coupés (haut gauche, bas droit), dont l'angle haut gauche porte la couleur de la zone.
- Trois polices : Oxanium pour tout ce qui se lit d'un coup d'œil, Barlow pour les phrases, JetBrains Mono pour les outils, identifiants et chronos.
- Fond uni bleu ardoise, sarcelle pour l'interaction, familles de statut conservées.
- Statut = pictogramme + libellé + couleur, jamais la couleur seule.
- iZy, robot à visière, six états lisibles à la forme ; grand sur l'accueil, toujours visible ailleurs.
- Mouvement : une fois par événement, rien d'infini sauf la pulsation du squelette de chargement (ADR-0036), un simple fondu sous `prefers-reduced-motion`.
- Son de fin de run coupé par défaut.

## Colors

Palette restreinte et froide : neutres ardoise teintés vers le bleu (teinte 250 à 268), une seule couleur d'interaction, la sarcelle (teinte 192 à 198), et neuf couleurs de statut aux familles apprises depuis M1. Les valeurs OKLCH du frontmatter sont normatives ; quelques-unes (`surface` clair, `accent`, `status-panne-soft`, `status-en-cours-dark`…) sortent légèrement du gamut sRGB et sont ramenées par le navigateur : c'est le comportement de la maquette, à garder.

### Primary

- **Sarcelle de commande** (`accent`) : bouton primaire, onglet actif (filet de 3 px), filtre segmenté actif (filet bas de 3 px), sélection dans la palette, prochain passage, trait « maintenant » des graphes, marque de non-lu. 6,2:1 sur `surface` en clair, 11,0:1 en sombre ; `on-accent` dessus 6,1:1 / 11,7:1.
- **Sarcelle d'encre** (`accent-strong`) : texte et liens en sarcelle, survol du bouton primaire, numéros du compte rendu (8,4:1 / 12,1:1).
- **Sarcelle douce** (`accent-soft`) : fond de sélection, bulle « rapport d'agent », bouton bascule actif.

### Secondary

- **Plaque nuit** (`plate`, `on-plate`) : en-têtes de baie du panneau de commandes (un par fournisseur), et en sombre l'en-tête « Lancement » (13,0:1 / 11,2:1).
- **Écran** (`screen`) : la visière d'iZy et sa tablette. Ne sert à rien d'autre.

### Neutral

| Jeton | Rôle |
|---|---|
| `bg` | Fond de page, uni. Une seule lueur sarcelle à 9 % en haut de page (`radial-gradient(ellipse 90% 40% at 50% -8%, color-mix(in srgb, accent 9%, transparent), transparent 70%)`, fixe). |
| `surface` | Intérieur des panneaux, plaques éteintes, toast, bulle, palette. |
| `surface-hover` | Lignes dans un panneau, boutons au repos, champs, cases d'objet, survol de plaque. |
| `surface-strong` | Survol d'un bouton, cases éteintes des jauges, puces, code en ligne. |
| `border` | Filet des panneaux et des lignes (1,7:1, décoratif). |
| `border-strong` | Angle neutre d'un panneau, contour des boutons et des champs, axes des graphes (3,9:1 / 3,8:1 : conforme pour un contour de contrôle). |
| `text` | Texte courant (16,6:1 / 15,1:1). |
| `text-muted` | Méta, légendes, libellés de plaque (9,0:1 / 9,9:1). |
| `text-faint` | Heures, en-têtes de colonnes, zéros (6,7:1 / 7,2:1). |
| `focus` | Anneau de focus (6,5:1 / 12,1:1). |
| `grid-line` | Quadrillage, **seulement** dans les graphes temporels. |
| `alarm-vignette` | Halo rouge intérieur joué une fois à l'arrivée d'une panne. |

### Couleurs de statut (ADR-0005)

Familles conservées (brief du concours) : vert OK, ocre PARTIEL, rouge PANNE et ECHEC, magenta A_VALIDER, bleu EN_COURS, orange TIMEOUT, ardoise ARRETE, gris INCONNU. Chaque statut a une couleur de premier plan (`status-<x>`, texte, pictogramme, bord) et un fond (`status-<x>-soft`). Le pictogramme est un SVG 20×20 en trait de 2,2 ; c'est lui qui sépare deux statuts d'une même famille.

| Statut | Libellé | Pictogramme | fg/soft · fg/surface (clair) | fg/soft · fg/surface (sombre) |
|---|---|---|---|---|
| `OK` | OK | coche dans un cercle | 6,4 · 7,5 | 7,5 · 10,1 |
| `PARTIEL` | Partiel | cercle à moitié plein | 5,9 · 6,8 | 8,0 · 10,8 |
| `PANNE` | Panne | triangle avec point d'exclamation | 5,7 · 6,8 | 5,6 · 7,3 |
| `ECHEC` | Échec | octogone barré d'une croix | 6,2 · 7,4 | 5,5 · 7,2 |
| `A_VALIDER` | À valider | losange avec point d'interrogation | 6,4 · 7,6 | 6,1 · 7,9 |
| `EN_COURS` | En cours | cercle avec triangle de lecture plein | 5,8 · 6,8 | 6,4 · 8,6 |
| `TIMEOUT` | Timeout | sablier | 5,3 · 6,2 | 6,9 · 9,5 |
| `ARRETE` | Arrêté | carré dans un carré | 6,3 · 7,6 | 6,6 · 8,9 |
| `INCONNU` | Inconnu | cercle en pointillés avec point d'interrogation | 5,8 · 7,0 | 6,6 · 8,6 |
| file (`EN_COURS` + `queued`) | En file | cercle en pointillés avec triangle de lecture vide (décision de portage) | à mesurer | à mesurer |

Les teintes bougent de quelques degrés par rapport à « La loge » (A_VALIDER 320 → 330, EN_COURS 245 → 255, PANNE 32 → 28, ECHEC 15 → 12, TIMEOUT 55 → 50, PARTIEL 75 → 72) ; les familles restent. La maquette n'a pas de run en file : `status-queue` garde la famille pierre (teinte 95) réaccordée sur les luminances du nouveau système (décision de portage).

### Named Rules

**La règle de la forme.** Aucun statut ne passe par la seule couleur. Pastille, case d'objet, case du relevé, repère de frise, voyant, toast, iZy : le pictogramme ou le libellé accompagne toujours la teinte.

**La règle de la sarcelle.** La sarcelle veut dire « vous pouvez agir ici » ou « c'est le prochain ». Elle ne décore aucun titre, aucun fond de section.

**La règle de la nuit teintée.** En sombre, aucun aplat de couleur pleine sur une grande surface : une plaque allumée, l'en-tête « Alerte pannes » ou « Lancement » prennent un fond sombre teinté (16 à 22 % de la couleur mélangée à `surface`), et l'alerte passe par le bord, le chiffre et le pictogramme. L'aplat plein reste pour le clair.

### Tenue de Noël (#82, ADR-0035)

Décor de décembre : il ne porte jamais de statut, et il n'a pas de couleur d'état. Jetons dans `web/src/tokens.css` (valeurs en clair / en sombre, `light-dark()`) :

| Jeton | Clair | Sombre | Rôle |
|---|---|---|---|
| `--color-noel-red` | `oklch(55% 0.2 25)` | `oklch(62% 0.19 25)` | cône du bonnet |
| `--color-noel-red-off` | `oklch(52% 0.07 25)` | `oklch(48% 0.06 25)` | cône du bonnet hors ligne |
| `--color-noel-fur` | `oklch(97.5% 0.018 85)` | `oklch(97% 0.014 85)` | liseré et pompon du bonnet |
| `--color-noel-snow` | `oklch(66% 0.09 236)` | `oklch(96% 0.015 240)` | flocons en étoile |
| `--color-noel-snow-dot` | `oklch(76% 0.07 232)` | `oklch(90% 0.03 240)` | flocons en point |

Deux jetons de mouvement et d'empilement : `--z-snow` 45 (neige, devant le contenu et la barre, sous les toasts à 50 et la palette à 60) et `--motion-snow` 4000 ms (une chute, documentaire, aligné sur `SNOW_MS`).

Un jeton de hauteur : `--garland-h` (`0px` par défaut dans `tokens.css`, `14px` posé sur `:root` par `Garland.tsx` tant que la guirlande est rendue). Tout élément collé sous la barre haute (en-tête collant de l'Historique, panneau Lancement) ajoute `var(--garland-h)` à son décalage : sans cela, la guirlande passe sur son haut.

## Typography

**Display Font :** Oxanium (repli Bahnschrift, `system-ui`). Titres, chiffres, voyants, onglets, boutons, pastilles.
**Body Font :** Barlow (repli Segoe UI Variable Text, `system-ui`). Phrases, méta, compte rendu, bulle d'iZy.
**Mono Font :** JetBrains Mono (repli Cascadia Mono, Consolas). Noms d'outils, arguments, identifiants, heures du journal, chronos.

**Character :** Oxanium, carrée et chanfreinée, a la voix d'un HUD : elle porte les chiffres qu'on lit à deux mètres. Barlow, un peu condensée, tient les phrases sans prendre de place. JetBrains Mono donne aux chronos et aux outils un air d'instrument.

### Polices : maquette et production

- **Maquette** : Google Fonts, `family=Barlow:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&family=Oxanium:wght@500;600;700;800`.
- **Graisses réellement utilisées** (relevé de la feuille de style) : **Oxanium 500, 600, 700, 800** ; **Barlow 500, 600, 700** (la 400 est chargée mais aucun élément ne l'emploie) ; **JetBrains Mono 400, 500**.
- **Production** : hébergées en local, la CSP `font-src 'self'` reste intacte et l'outil marche hors ligne. Fichiers `woff2` sous-ensemble latin et latin étendu (accents français), servis par le serveur local, déclarés en `@font-face` avec `font-display: swap`. Les trois familles sont sous licence SIL OFL : l'embarquement est permis, la licence est copiée à côté des fichiers. Neuf fichiers en tout ; Barlow 400 n'est pas embarquée. Les replis (Bahnschrift, Segoe UI Variable, Cascadia Mono, tous présents sous Windows 11) sont ajoutés à la pile au portage (décision de portage) : la maquette n'en avait pas.

### Hierarchy

| Rôle | Police | Graisse | Taille | Interligne | Usage |
|---|---|---|---|---|---|
| Display | Oxanium | 800 | 56 px (46 ≤ 1500, 40 ≤ 820 large, 30 en rangée compacte) | 1 | Chiffre d'un voyant de l'annonciateur. |
| Run terminé | Oxanium | 800 | 44 px (30 ≤ 820) | 1 | « Run terminé » en tête du run fini. |
| Count | Oxanium | 800 | 46 px | 0,9 | Compteur d'une zone (« 14 CR non lus »). |
| Headline (h1) | Oxanium | 700 | 28 px | 1,15 | Titre d'écran : Run, Actions, Historique (l'accueil a un h1 masqué). |
| Titre de run | Oxanium | 700 | 26 px (h2 du run), 21 px (run en cours sur l'accueil) | 1,2 | Libellé du run en cours ou fini. |
| Title (h2) | Oxanium | 700 | 20 px | 1,2 | Titre de zone : En cours, À relire, Pannes, Enregistreur, Relevé. |
| Title-sm (h3) | Oxanium | 600 | 17 px | 1,25 | Sous-titre : Aujourd'hui, Étapes précédentes, baies. |
| Value | Oxanium | 800 | 40 px (instruments), 28 px (bilan, tuiles de statut), 24 px (heure d'un passage) | 1 à 1,1 | Valeur d'instrument ou de bilan. |
| Control | Oxanium | 700 | 14,5 px (13,5 en petit, 16 en grand) | 1 | Boutons, casse normale. |
| Tab | Oxanium | 600 | 15 px (13 ≤ 820) | 1 | Onglets de la barre haute, en-tête d'instrument. |
| Status | Oxanium | 700 | 12 px (14 en grand), capitales, +0,07em | 1 | Pastille de statut, **seul** texte en capitales. |
| Timer | JetBrains Mono | 500 | 64 px (run), 52 px (accueil), 48 ≤ 820 | 1 | Chrono d'un run en cours. |
| Body | Barlow | 500 | 15 px | 1,45 | Texte courant. Chiffres tabulaires sur tout le `body`. |
| Body-l | Barlow | 500 | 17 à 18 px | 1,38 à 1,5 | Bulle d'iZy, rapport d'agent dans le journal (max 68 à 70ch). |
| Report | Barlow | 500 | 16,5 px | 1,6 | Compte rendu, 72ch au plus. |
| Small | Barlow | 500 à 600 | 13 à 14 px | 1,4 | Méta, légendes, causes, âges. |
| Mono | JetBrains Mono | 400 | 13 px | 1,45 | Arguments, identifiants, heures du journal. |
| Mono-strong | JetBrains Mono | 500 | 14 px (22 px pour la dernière action) | 1,4 | Nom d'outil. |

### Named Rules

**La règle des capitales.** Les capitales espacées sont réservées aux pastilles de statut. Titres, onglets, boutons, légendes, en-têtes de colonnes : casse normale. (Correction de la v1, demandée par le jury.)

**La règle du coup d'œil.** Ce qui se lit de loin (chiffre, heure, titre, voyant, onglet, bouton) est en Oxanium ; ce qui se lit en phrase est en Barlow ; ce qui vient de la machine (outil, argument, chrono, identifiant) est en JetBrains Mono.

**La règle des chiffres.** Chiffres tabulaires partout (`font-variant-numeric: tabular-nums` sur le `body`) ; durées et coûts alignés à droite dans les listes.

## Layout

### Cadre commun

- **Barre haute** : collante, 64 px, fond `bg` à 88 % avec flou de 8 px, filet bas `border`. De gauche à droite : marque (logo 30 px, « iZy OS » Oxanium 800 19 px, « OS » en `accent-strong`), onglets (Accueil, Décider avec son losange magenta tant que la file n'est pas vide, Run en direct, Actions, Sujets, Historique, chacun avec pictogramme ; au-dessus de 880 px, pictogramme seul quand la barre se resserre (palier 4, #158), nom en infobulle et pour les lecteurs d'écran), sur les autres écrans que l'accueil quatre compteurs biseautés (en cours, à décider, à relire, pannes 24 h), puis iZy en miniature, le bouton « Commandes Ctrl K », le bouton du son, le bouton du thème.
- **Contenu** : `main` centré, 1840 px au plus, marges latérales `clamp(16px, 2.4vw, 40px)`, 24 px en haut, 40 px en bas. Écart entre panneaux : 20 px partout.
- **Panneau** : padding 20 px × 22 px ; l'en-tête de zone (`zh`) aligne le titre à gauche et le compteur avec son unité à droite, 16 px au-dessus du contenu.
- **Points de rupture relevés** : 1680 (toast logé dans la barre haute sur l'accueil), 1500, 1400, 1180, 900 (une colonne, relevé par semaine), 820 (forme compacte). Plancher : 700 px sans défilement horizontal. **Barre haute au-dessus de 880 px** (#158) : plus de seuil en largeur de fenêtre ; elle mesure son propre débordement et se resserre par paliers cumulatifs (1 libellés des compteurs, 2 « en direct », 3 « Commandes » et « Auto », 4 onglets en pictogrammes, 5 libellé de la pastille dans tous les états, 6 compteurs), car la barre de défilement verticale et l'état de la pastille d'autonomie (75 à 201 px) faisaient déborder des seuils fixes.

### Accueil (structure de A)

Ordre de lecture imposé : ce qui tourne, ce qui attend, les pannes, ce qui va tourner.

1. **Annonciateur** : cinq voyants sur une rangée (écart 14 px, 10 px ≤ 1500), dans cet ordre : En cours (n/3), À relire, À valider, Pannes 24 h, Prochain passage. Sur l'accueil il remplace les compteurs de la barre haute. ≤ 1180 : trois colonnes ; ≤ 900 : deux colonnes, le premier sur toute la largeur ; ≤ 820 (#101, D205) : quatre voyants compacts sur une rangée (chiffre en tête, libellé court dessous : En cours, Relire, Valider, Pannes), puis « Prochain passage » en bandeau pleine largeur sous eux (heure, action, délai). « Une rangée de cinq » ne vaut plus qu'au-delà de 820 px.
2. **Trois colonnes** `1.3fr / 1fr / 0.95fr` : **En cours** (iZy en grand et sa bulle, le run en cours, sa jauge, « Dernière action », puis la frise « Aujourd'hui ») | **À relire** | **Pannes** puis **À venir**. ≤ 1400 : deux colonnes `1.15fr / 1fr`, Pannes et À venir passent dessous côte à côte. ≤ 900 : une colonne.

### Run (structure de A)

Un sélecteur segmenté en tête : « En direct » et « Terminé, avec son CR ».

- **En direct** : barre du run sur toute la largeur (pastille EN_COURS, clé du ticket, titre, méta | chrono | bouton Arrêter ; dessous « Dernière action », puis la jauge du délai) ; rangée de quatre instruments (deux ≤ 1400) ; puis `1fr / 400px` : **Enregistreur** et étapes précédentes | colonne latérale (Fiche, carte iZy). ≤ 1180 : une colonne.
- **Terminé** : bandeau « Run terminé » (iZy dans l'état du statut, tampon du statut, réplique, rejeu PANNE → OK) ; rangée de quatre cartes de bilan (deux ≤ 1180) ; puis `1fr / 400px` : **Compte rendu** et ses trois boutons | Fiche.

### Actions (structure de A)

- Au-dessus du panneau, **barre de filtres** : champ « Filtrer les actions » (touche `/`), puces fournisseur, bascule « Planifiées », et une ligne de compte (« 5 sur 21 actions · Réinitialiser »).
- `1.35fr / minmax(360px, 1fr)` : **Panneau de commandes** (blocs « À regarder », « Planifiées », un bloc par parcours, « À la demande » ; une ligne par action) | **Lancement** collant à 84 px du haut (fiche de l'action choisie, paramètres, pré-vol, bouton Lancer). ≤ 1180 : une colonne, Lancement passe en premier.
- Dessous, sur toute la largeur, **Carte des passages**, repliée en bandeau (voir « Bandeau replié ») : un couloir par action planifiée sur 15 jours (du 16 au 30 novembre dans la maquette), colonne gauche de 290 px pour le nom, le compte à rebours et la recharge. ≤ 900 : la colonne passe au-dessus du couloir.

### Historique

Recherche sur toute la largeur ; une ligne d'outils (période, sujet, « Non lus », « Plus de filtres » qui range fournisseur et action ; ≤ 820 px, la recherche et un bouton « Filtres (n) » qui ouvre un panneau à coins coupés posé sur `--z-menu`, avec les puces des filtres actifs dessous : #101, D204) ; une rangée de cinq tuiles de groupe ; **Relevé** en bandeau replié ; ligne de compte, avec la bascule « Par jour / Par action » ; liste groupée par jour ou par action. Colonnes de ligne : statut · action, paramètre et cause `minmax(0, 1fr)` · sujet · début · durée ; ≤ 1180 px, la colonne sujet passe à 130 px et la durée à 120 px ; ≤ 820 px, la ligne passe sur trois rangs : statut, sujet et heure ; libellé ; durée.

### Décider (`/decider`, #41, ADR-0038)

Écran de travail, en mode Operate. Au-dessus de 820 px, deux volets : à gauche la file groupée (Questions, Propositions, Révisions à valider, Recettes ; entête de groupe avec case, titre Oxanium et compteur), à droite l'élément ouvert dans son panneau à coins coupés. Dessous, liste unique où l'élément se déplie sur place, un seul à la fois. Une ligne : pastille de statut, âge (ou « en retard depuis N jours » en `timeout`, filet orange sur la ligne), titre, puces (sujet, nombre de questions ou de propositions). L'élément ouvert prend `accent-soft` et un filet `accent` de 1,5 px (`--border-width-control`). Le volet de droite colle sous la barre haute (`top` = 4 rem + `--space-gap` + `--garland-h`), défile à l'intérieur de sa hauteur et les lignes gardent une marge de défilement sous la barre. Un élément décidé se replie en 200 ms (hauteur et opacité, ease-out, sans rebond), instantané en mouvement réduit.

- **Trace** : une ligne pleine largeur au-dessus de la file, après un geste (« Refusée à 12:31 : … », Annuler, Fermer), liens soulignés en `accent`.
- **Barre de sélection** : collante en bas de la colonne de liste, `Classer`, `Refuser`, `Autoriser` avec leur compte ; le récapitulatif de l'autorisation s'ouvre au-dessus d'elle en `accent-soft` et reste jusqu'à Confirmer ou Échap. À 375 px elle est collée au bas de l'écran, libellés courts, cibles de 44 px.
- **Résultat du lot** : une ligne par élément (pastille Partie, Faite, Refusée, Erreur ou Non lancée, libellé, action).
- **Diff de proposition** : sur fond `surface-hover`, en Barlow ; l'avant barré en `panne`, l'après en `ok`, `+` et `−` pour ajouter et retirer ; les lignes sans forme en JetBrains Mono ; « Texte brut de l'agent » montre l'original.

### Qualité (`/qualite`, #42, ADR-0039)

Écran de lecture, en mode Operate : un regard de loin, quelques secondes, puis le détail à la demande. En-tête : titre Oxanium, sous-titre (« 5 actions, 98 décisions mesurées sur 30 jours »), lien « Actions » à droite ; l'onglet Actions reste allumé. Puis deux zones empilées avec l'écart de page (`--space-gap`) : la zone « Aujourd'hui et cette semaine » (quatre instruments à égalité, une rangée à 4 colonnes au-dessus de 1100 px, 2 colonnes de 560 à 1100 px, 1 colonne dessous), puis « Par action » dans un panneau à coins coupés (tableau dense, bascule de période, légende des trois verdicts à droite de la bascule).

- **Tableau** : `table-layout: fixed`. Colonnes de taux calibrées sur la plus longue tendance (« comme d'habitude », 140 px, mot sur une ligne), décisions 150 px, d'affilée 150 px, bouton 52 px, motifs 20 %. Les chiffres s'alignent à droite, les libellés à gauche.
- **Sous 1400 px** la colonne Motifs rejoint le dépli. **Sous 1100 px** chaque action est une carte à coins coupés (action, décisions, trois taux, motifs, d'affilée) ; l'étiquette et son chiffre s'alignent à gauche. **Sous 560 px** la carte s'empile (décisions, puis les trois taux sur une ligne, puis motifs et d'affilée), la bascule de période prend la largeur, le lien « Actions » disparaît.
- **Cibles** : sous 820 px, bascule, en-têtes triables, liens, chevron et puces font au moins 44 px (`--touch`).
- **Dépli** : le fond passe à `surface-hover`, motifs comptés à gauche, derniers motifs et précisions à droite ; sur une carte, il prolonge la carte (même contour, sans coin coupé bas) et s'aligne sur son contenu.
- **Fiche d'une action** : le bloc « Qualité · 30 jours » se place sous la fiche du panneau Lancement, avant « Paramètres ».

### Échelle d'espacement

La maquette compte en pixels libres (4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 28). Au portage, les jetons `--space-1` à `--space-8` de `tokens.css` restent (4 à 72 px) et trois jetons s'ajoutent pour les valeurs qui structurent la page : `--space-gap` 20 px, `--panel-pad-y` 20 px, `--panel-pad-x` 22 px (décision de portage). Les valeurs intermédiaires (6, 10, 14 px) restent des écarts internes de composant, nommés dans la feuille du composant.

## Elevation & Depth

Système presque plat, à trois tons : `surface` pour le panneau, `surface-hover` pour ce qui est posé dedans, `surface-strong` pour ce qui est enfoncé ou éteint. Le bord d'un panneau n'est pas une `border` CSS mais un fond dessiné sous un `clip-path` (voir Shapes). Les ombres sont rares et diffuses, jamais dures.

### Shadow Vocabulary

- **Panneau surélevé** (`filter: drop-shadow(0 10px 18px oklch(20% 0.05 265 / 0.12))`) : seulement « En cours », la barre du run, « Run terminé » et « Lancement ». Un `drop-shadow` et pas un `box-shadow`, pour suivre les coins coupés.
- **Toast** (`filter: drop-shadow(0 14px 22px oklch(10% 0.04 265 / 0.25))`).
- **Bulle d'iZy** (clair `0 8px 22px -12px oklch(30% 0.06 265 / 0.35)` ; sombre `0 12px 30px -14px oklch(5% 0.02 265 / 0.8)`).
- **Palette** : pas d'ombre, un voile `scrim` flouté à 3 px.

Empilement relevé : barre haute 30, vignette d'alarme 40, toasts 50, tour guidé 70, lien d'évitement 100 ; la palette est un `dialog` modal natif (couche supérieure).

### Named Rules

**La règle du posé.** Rien ne se soulève au survol : le survol change le fond (`surface-hover` ou `surface-strong`) ou le bord (`border-strong`), jamais la position ni l'ombre. Seul le bouton s'enfonce de 1 px à l'appui.

## Shapes

- **Coins coupés** : la forme du monde. Un polygone coupe l'angle haut gauche et l'angle bas droit à 45°. Taille de la coupe par objet : 16 px palette ; 14 px panneau et voyant (9 px en compact) ; 12 px toast ; 10 px tuile de statut et en-tête de baie (haut gauche seulement) ; 9 px bouton ; 8 px case d'objet (`slot`) ; 7 px case du panneau de commandes ; 6 px pastille de statut, repère de frise et de couloir ; 5 px case du relevé et repère de l'enregistreur.
- **Angle de zone** : le bord d'un panneau est un dégradé dur à 135° : les `coupe + 9 px` premiers pixels dans la couleur de la zone (`--tick` : EN_COURS pour En cours, sarcelle pour À relire, PANNE pour les pannes, TIMEOUT quand « À relire » est en retard, `border-strong` sinon), le reste en `border`.
- **Biais** : les cases de jauge, les barres de durée et de répartition sont inclinées de -18° ; les compteurs de la barre haute et les pilules de la barre du run de -12° (le contenu est redressé).
- **Losange** : marque de non-lu (8 px), point « en direct » de l'onglet Run, étapes de la route « À venir » (16 px), confettis.
- **Chevron de zone** : 14 px, à gauche de chaque titre de zone, couleur `--tick`.
- **Arrondis** : seulement iZy, la bulle (18 px, la pointe à 4 px), le champ (2 px) et la touche `kbd` (3 px). Pas de pilule.

## Components

### Annonciateur (signature, accueil)

Cinq voyants à coins coupés (14 px). Au repos, un voyant est éteint : intérieur `surface`, chiffre en `text-muted`, angle dans la couleur de son rôle. Il ne s'allume que s'il a quelque chose à dire.

| Voyant | Couleur | S'allume quand | Sous-ligne |
|---|---|---|---|
| En cours | EN_COURS | un agent travaille | libellé du run, ou « aucun agent au travail » |
| À relire | sarcelle | un CR attend depuis plus de 3 jours (`oubli_jours` de `persona`) | « n en attente depuis plus de 3 j » ou « aucun en retard » |
| À valider | A_VALIDER | une proposition attend | « aucune proposition » |
| Pannes 24 h | PANNE | une panne, un échec ou un timeout depuis 24 h | libellé de la plus récente, ou « secteur calme » |
| Prochain passage | sarcelle | jamais (chiffre toujours en `text`) | action et délai relatif |

- **Allumé, clair** : aplat plein de la couleur, texte et pictogramme en `surface`.
- **Allumé, sombre** : intérieur `color-mix(in srgb, <couleur> 16%, surface)` en retrait de 2 px (le bord de 2 px reste dans la couleur), chiffre et pictogramme dans la couleur, libellés en `text`.
- Chaque voyant est un lien, avec un `aria-label` qui dit le chiffre et le retard (« 14 CR à relire, 2 en retard »). Survol : fond `surface-hover`.

### En cours et iZy en grand (accueil)

Panneau surélevé, angle EN_COURS. Colonne iZy de 250 px (iZy 236 px) | colonne de droite : bulle d'iZy, puis le run en cours : pastille EN_COURS et clé du ticket en puce mono, titre 21 px, méta (fournisseur, heure de lancement, run rejoué), chrono JetBrains 52 px et « écoulées, n étapes », jauge segmentée (une case par minute, cases passées en EN_COURS, case courante à 55 % de la couleur), légende « 4 min écoulées sur 45 · délai à 12:01 », puis « Dernière action » compacte et les boutons « Suivre le run » et Arrêter. Sans run : « Aucun run en cours. » avec le dernier run et « Lancer une action ».

### Dernière action

Bloc à fond `status-en-cours-soft` et filet 1,5 px EN_COURS : case d'objet (52 px, 40 px en compact) avec le pictogramme de la famille d'outil, puis « Dernière action · <famille> », nom de l'outil en JetBrains 22 px (17 compact), argument en mono, et l'âge à droite (« il y a 5 s », Oxanium 18 px). Quand l'agent a écrit, le bloc cite sa phrase entre guillemets. Run arrêté : fond `surface-hover`, filet `border-strong`, « Dernière action avant l'arrêt ». Une nouvelle étape joue le surlignage « frais » (1,2 s, une fois).

### Frise « Aujourd'hui »

Dans « En cours », sous un filet. De 09:00 à maintenant (au moins trois heures, arrondi à la demi-heure). Une case d'objet 26 px par run (fond `-soft`, pictogramme du statut), une tige de 2 px à 55 % d'opacité, une barre de durée de 8 px en biais, et un trait vertical `accent` « maintenant » avec l'heure (rabattue à gauche au-delà de 82 % de la largeur). Deux repères à moins de 4,5 % de distance s'alternent sur deux hauteurs. Graduations au pas le plus fin (30 min, 1 h, 2 h, 3 h, 4 h ou 6 h) qui en donne au plus 11, alignées sur l'heure ronde (`timelineTicks`) ; une sur deux ≤ 820. Seuls les graphes temporels ont le quadrillage `grid-line` (pas de 25 px en hauteur). Le graphe a `role="img"` et un libellé ; chaque repère a son texte masqué (libellé, statut, heure). Titre « Aujourd'hui » et « 8 runs depuis 09:00 ».

### À relire, avec seuil d'urgence

Compteur « 14 CR non lus » ; une rangée de cases inclinées, une par CR (couleur du statut, 18 % d'opacité si lu) ; une ligne d'état : « 2 en attente depuis plus de 3 jours, marqués J+ ; le reste suit sans alerte » (sablier TIMEOUT) ou « Aucun CR en attente depuis plus de 3 jours. » ; la case « Propositions à valider » (bord pointillé) ; puis les groupes Échecs, Partiels, OK (4 lignes pour les échecs, 2 pour les autres, puis « n de plus »). Tri : les plus anciens d'abord. Une ligne en retard porte un filet intérieur 1,5 px TIMEOUT et « J+10 » en Oxanium 800 orange avec le sablier. Le bouton « Lu » de la ligne apparaît au survol et au focus (toujours visible sur écran tactile). Pied : « Tri par urgence, les plus anciens d'abord » et « Tout marquer lu ». Zone vide : « Tous les CR sont lus. » sur fond `status-ok-soft`.

### Pannes

- **Alerte** (au moins une panne, un échec ou un timeout depuis 24 h) : titre « Alerte pannes » avec le triangle, en-tête en plaque `status-panne` pleine et texte `surface` (en sombre : fond teinté à 22 % et filet bas de 2 px PANNE, chiffre et pictogramme en rouge), bande hachurée de 8 px à -45°, intérieur `status-panne-soft`. Chaque panne : pastille, libellé, cause sur une ligne (entière au survol), date, et « rejoué : OK à 11:08 » en vert quand un rejeu a réussi. Pied : « n autres sur 7 jours ».
- **Calme** : titre « Pannes », angle et chiffre en vert, plaque « Secteur calme / Aucune panne, aucun échec, aucun timeout depuis 24 h. » sur `status-ok-soft`.
- Une panne qui arrive joue le surlignage rouge « frais » (2,4 s, une fois).

### À venir (route des passages)

Route verticale : un trait de 2 px `border-strong` et une étape en losange de 16 px par passage ; le prochain en losange sarcelle plein et heure en `accent-strong`. Par passage : heure en Oxanium 800 24 px, jour et délai relatif, libellé, « dernier » + pastille, et « manqué 16/11 » en TIMEOUT quand un passage a été manqué. Si le Planificateur est illisible : une note TIMEOUT « Planificateur illisible à <heure> : dates du dernier relevé ».

### Instruments du run

Quatre panneaux, angle sarcelle, en-tête Oxanium 600 15 px avec pictogramme :

- **Étapes** : valeur 40 px, « dont n rapports d'agent », jauge de 24 cases.
- **Dernier signe** : chrono depuis la dernière étape, jauge de 10 cases (une par 30 s, échelle 5 min). Au-delà de 5 min : angle, valeur et cases en TIMEOUT, « aucun signe depuis plus de 5 min ».
- **Outils appelés** : total, puis une case d'objet par famille (Jira, fichiers, recherche…) avec « ×n ».
- **Coût** : éteint (`text-faint`), « connu à la fin du run ».

### Enregistreur (signature, run)

Axe horaire du run, graduation par minute, au moins 4 minutes. Un trait de 2 px `accent-strong` par appel d'outil ; une case 24 px « rapport » (bulle, fond `accent-soft`) par message de l'agent ; la dernière étape en EN_COURS, plus haute ; trait « maintenant » (ou « arrêt ») au-dessus de la piste. Dessous, « Étapes précédentes » : heure mono, case 28 px, nom d'outil et famille, argument ; les messages de l'agent en Barlow 15,5 px entre guillemets ; la dernière ligne est le démarrage. La liste est une région `aria-live="polite"`.

### Fin de run et bilan

Bandeau surélevé, angle et bord dans la couleur du statut final, intérieur `surface` éclairé à gauche par un dégradé radial de la couleur `-soft`. iZy dans l'état du statut 190×200 px, « Run terminé » (« Run arrêté » pour ARRETE), tampon (bord 3 px, Oxanium 800 26 px, pictogramme, incliné de -3°), libellé du run, « iZy » + réplique, et le rejeu « PANNE de 11:05 → OK à 11:09 ». Puis quatre cartes de bilan : verdict de l'agent, durée, coût (modèle), permissions refusées (éteinte quand il n'y en a aucune). Le compte rendu est une liste numérotée (numéro en `accent-strong`), liens coupés n'importe où, horodatages en code. Boutons : Rejouer (primaire), Continuer, Autoriser et continuer ; un bouton indisponible garde sa place avec `aria-disabled` et sa raison écrite dessous (« Autoriser et continuer est indisponible : … »).

### Panneau de commandes et Lancement (Actions)

- **Bloc** (« À regarder », « Planifiées », un par parcours, « À la demande ») : titre et compte ; pour un parcours, le fournisseur et « sur n étapes ». Lignes séparées par un filet : case 32 px au statut du dernier rapport (case en pointillés et « jamais lancée » sinon), libellé, description sous le libellé (deux lignes au plus, texte entier au survol), fournisseur en puce, dernier passage écrit, prochain passage avec compte à rebours ou « à la demande ». Les parcours ont une route verticale entre les étapes ; une étape sans action lançable est en filigrane. Ligne choisie : fond `accent-soft`, filet intérieur 1,5 px `accent`. Ligne active : « · en cours » en EN_COURS.
- **Lancement** : en-tête « Lancement » en plaque sarcelle pleine en clair, en plaque `plate` avec filet bas sarcelle en sombre. Case 52 px du runner et titre 21 px ; fiche « Exécutant », « Dernier rapport » ; « Paramètres » ; champs ; « Pré-vol » ; bouton.
- **Pré-vol** (emprunt de A) : trois vérifications, chacune avec pictogramme et texte : paramètres valides (« 1 sur 1 valide »), créneau libre (« Agents au travail : 1 sur 3, un créneau est libre »), doublon avec un passage planifié à moins de 2 h (ligne en `status-timeout-soft`). Tant qu'une vérification n'est pas verte, le bouton est un bouton ordinaire « Lancer » avec « pré-vol : n points à reprendre » ; quand tout est vert, il devient primaire « Prêt : lancer » avec « pré-vol vert ».

### Carte des passages (signature, Actions)

Repliée par défaut en bandeau d'une ligne (« Carte des passages · 3 planifiées, prochain passage dans 12 min ») avec une pastille par action planifiée, de la couleur de son dernier statut. Un couloir par action planifiée sur 15 jours : piste de 2 px, quadrillage par jour, aujourd'hui en `accent-strong` gras. Repères 28 px à coins coupés : dernier résultat (couleur du statut), passage manqué (sablier TIMEOUT, code au survol), prochain passage (sarcelle plein, calendrier), trait « maintenant ». Colonne gauche : nom, compte à rebours Oxanium 800 24 px suivi de l'heure du passage, minuteur de recharge (12 cases, « recharge 42 % » ; « cloud : recharge non mesurée » pour un déclenchement cloud). Légende sous la carte.

### Relevé (signature, Historique)

Replié par défaut en bandeau d'une ligne (« Relevé · 42 runs sur 30 jours, 6 pannes », une barre par jour) ; ouvert, il pousse la liste. Une colonne par jour d'activité (21 dans la maquette), une case à pictogramme 22 px par run (fond `-soft`, coupe 5 px), empilée du plus ancien en bas au plus récent en haut ; total en tête de colonne, jour (et mois au changement) au pied ; aujourd'hui en sarcelle. Les cases hors filtre passent à 16 % d'opacité. ≤ 900 px : une colonne par semaine, datée de son lundi (jour, puis mois dessous ; D203, forme R2 à 375 px), cases de 20 px ; colonne de 44 px (`--touch`) sous 820 px ou au pointeur grossier. Un clic sur une colonne fait défiler la liste jusqu'au jour et le surligne une fois ; une colonne sans run dans le filtre est désactivée.

### Tuiles de statut et filtres (Historique)

Tuile à coins coupés (10 px), angle dans la couleur du statut : pictogramme 26 px, compte Oxanium 800 28 px, libellé. Pressée (`aria-pressed`) : bord dans la couleur, intérieur `-soft` en retrait de 2 px, libellé coloré. Les comptes suivent les autres filtres. Cinq tuiles sur une rangée de cinq colonnes égales ; sous 820 px, la rangée défile horizontalement sans troncature de libellé. Le menu « Détail par statut » ouvre un panneau de cases à cocher groupées par groupe, avec le compte de chaque statut. Filtres segmentés : groupe `surface-hover` à filet, libellé du groupe, boutons de 34 px ; actif : fond `surface`, filet bas 3 px `accent`. « Non lus » est un bouton bascule (`accent-soft`, bord `accent`). Liste : ligne `surface` à filet `border`, filet `border-strong` au survol ; fournisseur en puce ; durée avec une barre en biais proportionnelle au run le plus long ; « non lu » précédé du losange sarcelle. En-tête de jour : « Aujourd'hui », « Hier » ou la date, nombre de runs, barre de répartition par statut. Aucun résultat : phrase, conseil, « Réinitialiser les filtres ».

### Carte de routine (Actions)

Carte d'une action planifiée, dans le bloc « Planifiées » : grille `repeat(auto-fill, minmax(210px, 1fr))`, écart de 10 px, une colonne sous 820 px. Compte à rebours en tête, en chiffres ; en mot quand la tâche est désactivée, en cours ou sans passage prévu. À droite de cette tête, le voyant de la carte (#101, D179) : un losange de 8 px et un mot, « Prochain » (`accent`) sur la plus proche, « En cours » (`status-en-cours`) quand un run de l'action tourne ; il reste à droite même seul dans la tête. La bande d'accent de 3 px qui bordait la carte est retirée. Puis la date du prochain passage avec pictogramme calendrier, le libellé, et la pastille du dernier passage avec son texte. La carte la plus proche (`data-soon`) est mise en avant par son voyant et la couleur de son compte à rebours, plus par une bande. Pas de description sur la carte : la ligne du parcours ou de « À la demande » la porte.

### Bandeau replié (FoldBand)

Bandeau d'une ligne d'au moins 48 px, pleine largeur, fond `surface` et filet intérieur : chevron, résumé écrit (titre, aperçu, phrase), puis « Ouvrir » ou « Replier ». Fermé par défaut sur la carte des passages et le relevé. Le corps ouvert s'insère sous le bandeau et pousse la liste. Le bouton porte `aria-expanded` et `aria-controls` ; le corps n'est rendu qu'ouvert.

### Ligne d'Historique

Pastille de statut, puis libellé de l'action et paramètre principal entre « » (suffixe « +n » s'il y en a d'autres), puces et cause ; fournisseur ; sujet en lien (titre, sinon identifiant brut ; « déduit » en texte masqué et en infobulle) ; heure de début ; durée avec barre en biais. Un run non lu porte un voyant (`lamp`) devant son libellé, avec le texte masqué « Non lu ». Pas de coût ni de mot « lu » sur la ligne. Toute la ligne est un lien vers le run ; le lien du sujet est posé au-dessus. Un run rapatrié de claude.ai porte la marque « Cloud » parmi les puces : contour `border-strong`, fond `surface`, encre `text`, nuage de 13 px au trait. C'est une provenance : ni couleur de statut, ni plaque nuit d'« Auto » (#7). Sous 820 px, sujet et heure sont sur le premier rang, le libellé au second, la durée au troisième. En vue par action, la même ligne se range dans un bloc par action (titre, fournisseur, résumé, bande de 14 pastilles au plus).

### Pastille de statut

Hauteur 24 px (32 px en grand), coupe 6 px, fond `-soft`, pictogramme 15 px (19 en grand) puis libellé Status en capitales, couleur du statut. Jamais animée.

### Boutons

Coupe 9 px. Bord 1,5 px dessiné sous le `clip-path`. Oxanium 700 14,5 px, casse normale ; 40 px de haut, 32 px en petit (`sm`), 52 px en grand (`big`), 40×40 en icône seule.

- **Ordinaire** : fond `surface-hover`, bord `border-strong`. Survol : `surface-strong`.
- **Primaire** : fond et bord `accent`, texte `on-accent`. Survol : `accent-strong`.
- **Danger** (Arrêter) : fond `status-panne-soft`, bord et texte `status-panne`. **Armé** : premier clic → « Confirmer l'arrêt », fond plein PANNE, texte `surface`, pendant 4 s, puis retour. Deuxième clic : arrêt.
- **Discret** : sans fond ni bord, `surface-strong` au survol.
- **Indisponible** : `aria-disabled="true"` (jamais `disabled`, pour rester focalisable), fond `surface-hover`, bord `border`, texte `text-faint`.
- Appui : translation de 1 px vers le bas (120 ms).

### Champs

44 px, fond `surface-hover`, filet 1,5 px `border-strong`, rayon 2 px. Libellé au-dessus (passe en `accent-strong` quand le champ a le focus), aide en Small, erreur en Small 600 `status-panne` avec le triangle et `aria-invalid`. Focus : filet `focus` et fond `surface`. Recherche : loupe à gauche, 16 px.

### Barre haute

Voir Layout. Onglet : Oxanium 600 15 px, `text-muted`, survol `text` ; actif (`aria-current="page"`) : `text` et filet bas de 3 px `accent` aux bouts biseautés. Un losange EN_COURS sur l'onglet Run quand un run tourne, un losange `a-valider` (magenta, 8 px, décoratif : le lien porte le compte dans son nom accessible) sur l'onglet Décider quand la file n'est pas vide. Sous 560 px l'onglet Run sort de la barre (D225). Compteurs (hors accueil) : rectangles biaisés de 36 px, chiffre Oxanium 800 19 px, pictogramme du statut ; celui des pannes prend le bord et le chiffre PANNE quand il y en a. Marque, onglets et commandes se resserrent ≤ 820 (pictogrammes des onglets et nom de marque masqués). Sous 560 px, le bouton du son sort de la barre (il reste dans le menu d'iZy et la palette) et la gouttière droite de 16 px est rendue (#101, D206). Sous 420 px, la marque sort de la barre : l'onglet « Aujourd'hui » (#48) la faisait déborder de 14 px à 375 px, et mène à la même page (#7). Cibles de 44 px (`--touch`) sous 820 px ou au pointeur grossier (D180). En décembre, une guirlande « Ampoules » de 14 px pend sous le filet bas (`season.css`, `z-index: -1` : sous les boutons et leurs anneaux de focus) : cinq festons de 48 px, ampoules aux teintes des statuts existants, sans rouge ; statique, sans clic.

### Avis de mise à jour (#225, ADR-0069)

Pastille de la barre haute, entre la place réservée et iZy, seulement quand une mise à jour attend : bouton `btn--sm` en Oxanium gras, pictogramme « paquet qui arrive » (flèche dans un plateau) et mot « Mise à jour » (« Redémarrage » quand la mise à jour est tirée mais pas servie). Au repos d'un voyant : fond `accent-soft`, bord `accent`, encre `accent-strong` ; elle ne prend la famille PARTIEL (fond `status-partiel-soft`, bord et encre `status-partiel`) que lorsqu'une migration est annoncée. Ni animation, ni masquage, ni toast. Palier 4 de la barre (#158) : pictogramme seul, comme « Commandes ».

Panneau : dialogue `.sdlg` (coins coupés de 16 px, 720 px au plus). Sous la tête, une bande `surface-hover` : « Vérifié il y a 42 min » en `text-muted` et « Vérifier maintenant » (`btn-soft`, arc d'attente pendant la vérification). Par dépôt à mettre à jour : nom en Oxanium, puce d'état à coins coupés de 6 px (`accent-soft`, « 3 commits à tirer »), commits courts en mono `text-faint` ; puis les entrées du journal sur deux colonnes (titre mono `text-faint` | phrase d'en-tête). Une migration se pose dans un encart à coins coupés de 10 px en `status-partiel-soft`, glyphe PARTIEL et « Migration » en Oxanium noir, texte rendu en Markdown sans la carte des comptes rendus. Les autres dépôts tiennent sur une ligne chacun, sous un filet pointillé. Pied `surface-hover` : « Mettre à jour », une phrase, puis la phrase de la porte « mise à jour » en mono dans un bloc Copier, qui revient à la ligne au lieu de déborder.

### Toasts

Un toast par événement de fin (OK, PANNE, ARRETE…). Cadre à coins coupés (12 px), bord de 2 px dans la couleur du statut, intérieur `surface`, ombre Toast. Compact : iZy 40 px dans l'état de l'événement, pastille et titre (une ligne, ellipse), cause ou phrase sur une ligne (deux ≤ 820), bouton d'action (« Voir les pannes », « Lire le CR », « Voir le run ») et fermeture. La réplique complète d'iZy est lue par les lecteurs d'écran.

- **Place** : en bas à droite (`clamp(12px, 2vw, 28px)` des bords), 520 px de large au plus. Sur l'accueil à partir de 1680 px, il se loge dans la barre haute, entre les onglets et les commandes, iZy 36 px, sans couvrir l'annonciateur ni une commande.
- **Durée** : 7 s, en pause au survol et au focus ; `Échap` ferme ; le focus revient à `main` s'il était dans le toast.
- **Annonce** : la pile est une région `role="status"` (`aria-live="polite"`), y compris pour une panne : un toast n'interrompt jamais une lecture en cours (décision d'Arnaud du 23 novembre 2026 ; la maquette demandait `alert` pour une panne).
- **Pile** : le plus récent en haut, écart 10 px ; trois au plus (décision de portage : la maquette n'en montre qu'un).

### Bulle d'iZy

Bouton pleine largeur de la colonne : fond `surface`, filet 1,5 px `border-strong`, rayon 18 px avec l'angle qui pointe vers iZy à 4 px, pointe triangulaire, ombre Bulle, Barlow 500 17 px. Un clic fait passer à la réplique suivante (« Cliquer : iZy enchaîne », en `text-faint`). Les répliques viennent de `persona` (Jarvis par défaut, GLaDOS pour un CR oublié depuis plus de 3 jours) ; un événement impose sa réplique pendant 9 s, puis la bulle revient à son cycle.

### Palette Ctrl+K

`dialog` modal natif, 640 px, à 12 vh du haut. Cadre 2 px `accent` à coins coupés (16 px), intérieur `surface`, voile `scrim` flouté à 3 px. Champ de 18 px sans filet, touche « Échap » à droite, séparé de la liste par un filet. Éléments de 15 px (padding 10 px), groupe à droite (Écran, Réglage) ; sélectionné : fond `accent-soft` et liseré gauche de 3 px `accent`. Pied : `↑` `↓` choisir, `Entrée` exécuter, `Échap` fermer, en touches `kbd` (JetBrains 500 11,5 px, filet `border-strong`, rayon 3 px). Ouverte par `Ctrl+K` ou le bouton « Commandes », focus dans le champ, focus rendu à l'ouvreur à la fermeture. Elle porte aussi « Activer le son de fin de run » et le changement de thème. Groupe « Lancer » : la description de l'action remplace « fournisseur · id » sur la seconde ligne. Groupe « Historique » : quatre raccourcis (À traiter, Pannes des 7 derniers jours, CR non lus, En cours), chacun avec une seconde ligne de texte, pictogramme liste et « Ouvrir ».

### Tour guidé (#226, D520 à D529)

Proposé par la bulle de l'Accueil, variante `home-bubble--ask` : bord et pointe `accent`, plus de clic sur la bulle, trois boutons dessous (« Visiter » en primaire, « Plus tard », « Non merci » en discret). Le tour est un calque fixe (`--z-tour` 70) qui retient les clics. Voile `--tour-scrim` : le `scrim` de la palette en clair, `oklch(6% 0.02 265 / 0.72)` en sombre, où le premier se perd sur l'ardoise ; pas de flou, pour que la cible reste nette. La découpe est un cadre transparent dont l'ombre sans flou couvre le reste, élargi de 8 px autour de la cible ; quatre crochets d'angle `accent` de 18 px, trait de 3 px, posés dans la découpe, se resserrent une fois de 12 px (350 ms, `--ease-out`). Carte : panneau surélevé à coins coupés de 14 px, bord de 2 px `accent`, 400 px ; titre Oxanium 700 17 px et compteur « 3 / 9 » ; iZy 36 px et sa phrase en Barlow 500 17 px ; le geste en Barlow 15 px `text-muted` ; jauge d'une case biaisée à -18° par arrêt (passés `accent-soft`, en cours `accent`) ; pied « Passer le tour » à gauche, « Précédent » et « Suivant » (« Terminer » au dernier) à droite. Placement : sous la cible, sinon dessus, à droite, à gauche, sinon coin bas droit, à 16 px au moins des bords ; centrée sans cible ; collée en bas sous 820 px. Mouvement réduit : un fondu de 200 ms.

### Cases d'objet (`slot`)

Carré à coins coupés (8 px) : 40 px dans le journal, 44 à 52 px en tête, 26 à 32 px en liste ; fond `surface-hover`, filet intérieur 1,5 px `border-strong`, pictogramme `accent-strong`. Variante statut (fond `-soft`, pictogramme coloré) ; variante rapport (fond `accent`, pictogramme `on-accent`). C'est l'unité visuelle du monde : outils, runs, passages, CR.

### Jauges de qualité, variante B (#42, D210)

Quatre instruments sur le modèle des Instruments du run (panneau à coins coupés, angle sarcelle, en-tête Oxanium 600 15 px avec pictogramme) : Runs OK, Coût, Temps machine, Temps de décision.

- **Chiffre du jour** en grand (`--text-value`, Oxanium 800), sa légende dessous (« aujourd'hui · 8 OK sur 9 ») ; **la semaine** à droite, plus petite (`--text-l`), alignée à droite sous le mot « Semaine ». Coût et temps en encre neutre : la couleur reste aux statuts.
- **Sept barres** (46 px de haut, écart de 6 px, inclinées de -18° comme les jauges, filet bas `border-strong`) : encre faible, **aujourd'hui en sarcelle** ; un jour sans valeur est un trait plat de 2 px en `border`. Hauteur : le taux du jour pour Runs OK, la valeur rapportée au plus haut des 7 jours pour les trois autres. Pour Runs OK seulement, un **pied rouge** (`panne`) dit la part de pannes du jour. L'axe dessous (jours abrégés, « auj. » en `accent-strong`) compte autant de colonnes que de barres.
- **Aucun trait « d'habitude »** sur les barres : il gênait la lecture de l'histogramme. La référence est écrite en texte sous le mot de tendance.
- **Pied de l'instrument** : une ligne qui dit ce que la hauteur compte (« hauteur : part de runs OK du jour ; pied rouge : pannes ; trait plat : aucun run »).
- Le graphe est une image lue (`role="img"`) : son `aria-label` donne les sept valeurs et l'habitude ; chaque barre porte un `title`.

### Tendance (#42, D212 à D215)

Un mot qui porte le verdict, une flèche qui dit seulement le sens de la valeur, l'écart chiffré, puis la référence en texte (« 7 j : 97,6 % ; d'habitude 94,2 % »). Mot en Oxanium 700 ; écart en Oxanium 700 `text`, sans retour à la ligne.

- **mieux** : `ok`. **moins bien** : **ocre, famille PARTIEL** (`--color-status-partiel`) ; le rouge reste aux pannes. **comme d'habitude** (moins de 10 % d'écart) : encre `text`. **plus** / **moins** (temps machine) : encre `text`, ni bien ni mal. **pas assez de recul** (moins de 5 décisions ou de 2 semaines) : `text-faint`, sans flèche, sans écart.
- Dans une cellule (tableau, carte, bloc de la fiche), la tendance se pose sous le chiffre et s'aligne comme lui ; la référence passe en infobulle et en texte lu. Si le mot passe à la ligne, la flèche reste sur la première ligne.
- La tendance du tableau porte toujours sur 7 jours, quelle que soit la période choisie.

### Tableau par action (#42)

Verdicts à leur famille de statut, avec pictogramme (jamais la couleur seule) : tel quel en `ok` (coche), retouché en `partiel` (demi-disque), rejeté en `echec` (croix). La barre de la colonne Décisions (8 px, cases inclinées de -18°) montre la répartition des trois verdicts. **D'affilée** : cinq cases (jauge segmentée, sarcelle `ok`) puis le nombre ; à 5, « candidate à l'automatique » avec une coche, sans bouton. Une action sans décision : « Pas encore de décision » en une ligne sur la largeur des colonnes de taux, jamais 0 %. En-tête de colonne triable : bouton sans cadre, flèche visible sur la colonne triée, `aria-sort`. Chevron de dépli : bouton fantôme icône, tourne de 90° ouvert. Pied : « Comment on compte » replié (`details`).

### Bloc qualité de la fiche (#42)

Trois lignes sous un sous-titre `ordre__sub` (« Qualité · 30 jours », lien « Toute la qualité » à droite) : le nombre de décisions et sa barre, les trois taux en pictogramme, grand chiffre Oxanium 800 et légende (tendance dessous), puis une liste de définitions (motifs de rejet, d'affilée, dernier motif cité entre guillemets français, la date relative devant). Sans décision, une seule ligne. Il a son squelette au premier chargement (mêmes classes, hauteur proche à une centaine de pixels près).

### Runs cloud (#7, ADR-0056)

Maquette validée : `docs/design/cloud-7/maquette.html`, feuille `web/src/cloud.css`, composants `web/src/components/CloudBits.tsx`.

- **Bloc « Routine cloud »** (fiche d'une action `cloud: true`, à la place de « Planification », même idiome `ordre__sub`) : badge d'état sans capitales (ce n'est pas un verdict) : « Active sur claude.ai » en plaque `plate`, « Désactivée sur claude.ai » en ARRETE avec glyphe pause, « Pas de routine » et « Pas encore lue » en `surface-strong` et `text-muted`. Puis le nom de la routine en mono `text-s`, et une liste de définitions sur `surface-hover` à filet (`dt` en `text-s` `text-muted`, `dd` en `text-m`, l'heure en Oxanium gras) : Horaire, Prochain, Dernier (pastille de statut en lien), Paquet. Avertissement de paquet ancien ou absent en `status-partiel-soft` à filet PARTIEL. Sans routine, trois étapes numérotées et la commande en bloc mono à filet pointillé. Lecture seule : aucun réglage de la routine dans iZy OS.
- **« Rapatrier »** : bouton `btn--sm` avec pictogramme nuage et flèche ; en tête de l'Historique, l'état avant le bouton ; au pied du bloc, après. Pendant la vérification : anneau fixe de 14 px (filet `border-strong`, deux quarts EN_COURS), libellé « Vérification… », `aria-busy` et `aria-disabled`, jamais `disabled`. L'état est un `role="status"` ; un échec de lancement passe en `role="alert"`, en PANNE, sous le bouton.
- **Page du run** : rangée « Exécution » avec le nuage de 15 px, précisions sous la valeur en `text-s` `text-muted` (`run-kv__note`).
- Tailles, espaces et bords en jetons ; seules les tailles de glyphe restent en px. Tout passe à 375 px sans défilement horizontal (`overflow-wrap: anywhere` dans le bloc).

### Puces de motif de refus (#42, D196)

Cinq puces à coins coupés (coupe `--cut-xs`, filet `border-strong`, fond `surface-hover`), une seule active : filet `accent`, fond `accent-soft`, libellé en gras ; un second clic la retire. 36 px de haut en bureau, 44 px sous 820 px. Elles passent à la ligne librement. Dessous, la précision : le champ commun `input--area` (3 lignes) et un compteur « n/2000 » en `text-faint` aligné à droite. Légende « Pourquoi refuser ? Facultatif. » en Oxanium 700. La zone s'ouvre au premier clic de « Tout refuser » ; le bouton devient « Confirmer le refus ».

### Jauges segmentées

Cases égales séparées de 3 px, inclinées de -18°, fond `surface-strong` éteintes, couleur du rôle allumées (EN_COURS pour le délai, sarcelle pour la recharge, TIMEOUT pour un signe en retard). Hauteurs : 20 px (run), 16 px (accueil), 12 à 14 px (instruments), 8 px (recharge). Une jauge dit toujours en clair ce qu'elle compte (« une case par 30 s, échelle 5 min ») et porte `aria-hidden` : sa valeur est écrite à côté.

### Squelettes de chargement (#78, ADR-0036)

La page dessinée avant ses données, aux mêmes places, pour que rien ne saute à leur arrivée. `web/src/components/Skeleton.tsx`, feuille `web/src/skeleton.css`.

- **Primitives** (classe `skeleton`, `aria-hidden`) : ligne de texte, bloc, pastille, cercle. La ligne prend la hauteur de ligne de son hôte (police, interligne) et y centre une barre de 0,62 em : aucune hauteur codée en dur. Le bloc sert aux cases d'objet, jauges, graphes et textes longs ; il peut porter une coupe. La pastille a la forme de la pastille de statut (24 px, coupe 6 px), sans libellé. Le cercle est le seul arrondi (iZy en attente, avatar) ; tout le reste a des coins coupés, jamais de pilule.
- **Gabarits** : un par écran, fait de primitives posées dans les vraies classes de mise en page de l'écran. Titres de zone, libellés fixes et boutons de structure s'affichent tels quels. Écart avec la page chargée : 3 px au plus, à 1440 et à 375 px.
- **Teinte** : `border` (1,66:1 en clair, 1,57:1 en sombre). Sur une plaque foncée (`plate`), l'encre de la plaque : `--skeleton-bg` y est redéfini en `on-plate` mêlée de transparence (`color-mix`). Aucune couleur en dur.
- **Pulsation** : opacité 1 → 0,55 → 1 sur 1,8 s, `ease-in-out`, en boucle tant que la zone charge. Toutes les primitives pulsent en phase. C'est la seule boucle du système (voir Motion). Fixe sous `prefers-reduced-motion`.
- **Jetons** : `--skeleton-bg` (teinte, `var(--color-border)`), `--skeleton-low` (0,55), `--skeleton-pulse-ms` (1800 ms), `--skeleton-band` (0,62 em, barre d'une ligne), dans `web/src/tokens.css`.
- **Quand** : premier chargement seulement (zone sans donnée), après 150 ms d'attente, puis 300 ms au moins une fois visible. Jamais sur un rechargement, jamais hors ligne. Une erreur remplace le squelette par le message d'erreur de l'écran, dans le même cadre : rien ne pulse sur un échec. La to-do n'a de squelette que si le registre a une action qui la fournit (`providesTodo`, D174) ; déclencheurs, encadrés santé et registre, carte des passages : aucun squelette.
- **Arrivée** : fondu croisé de 200 ms (`--motion-base`) vers le contenu, à la même place, une fois ; sec en mouvement réduit. iZy ne change pas de pose pendant un chargement.
- **Accessibilité** : l'enveloppe intérieure de la zone porte `aria-busy="true"`, le texte « Chargement de … » en `visually-hidden` avec `role="status"` est hors d'elle ; le squelette est masqué aux lecteurs d'écran.

### iZy

Robot à tête arrondie (galet 120×110 dans une boîte de 200×210), oreilles, visière `screen`, antenne à boule, deux bras, propulseur et sa flamme, ombre au sol. Contour de 4 px dans `--iz-rim` (couleur de l'état), yeux et boule dans `--iz-c` (`izy-glow-*`). Corps en `surface`. Un socle radial à 30 % de la sarcelle sous lui sur l'accueil.

**Six états, lisibles à la forme** (la couleur les double, sans jamais les porter seule ; décision d'Arnaud du 23 novembre 2026 : un dessin par mine, « à valider » et « hors ligne » compris) :

| État | Quand | Yeux | Bras et corps | Accessoires | Couleur |
|---|---|---|---|---|---|
| calme | rien à signaler | capsules horizontales, petit sourire | le long du corps | antenne droite | sarcelle |
| au travail | un run EN_COURS | hauts, sourcils droits | qui travaillent devant lui, corps penché de -4° | tablette qui affiche le dernier outil | EN_COURS |
| à vous | une proposition à valider | carrés tournés vers la pastille, sourcil gauche levé, bouche droite | main gauche levée vers le losange, l'autre au repos, corps penché de -8° | bulle « … » (à vous), losange A_VALIDER | A_VALIDER |
| inquiet | panne récente non lue | ronds cerclés, sourcils froncés, bouche ondulée | levés, corps penché de 6° | goutte de sueur, point d'exclamation, antenne tordue | PANNE |
| content | fin OK, inbox zero | en arcs heureux, grand sourire | levés au-dessus de la tête, corps soulevé de 8 px | trois étincelles | OK |
| hors ligne | serveur muet depuis 5 s | éteints, deux traits, pas de bouche | pendants, corps affaissé de 6 px | visière ternie, boule d'antenne vide, flamme coupée, prise débranchée ; aucun signe d'inquiétude | INCONNU (gris) |

Le nom de l'état est écrit sous iZy (« iZy · au travail », « iZy · à vous », « iZy · hors ligne ») et dans l'`aria-label` de la miniature, qui ajoute la mine en clair (« un compte rendu attend votre décision »). Les noms restent courts : la barre haute est serrée.

**Priorité** (première condition vraie) : hors ligne, panne, à valider, au travail (au moins un run démarré), content (« À relire » vide), calme. Panne et décision passent avant le travail parce qu'elles attendent un geste d'Arnaud ; ensuite, si un run tourne, iZy est au travail, même boîte vide (décision du 23 novembre 2026). Sur l'écran Run et dans les toasts, l'état suit le statut du run (A_VALIDER → à vous).

**Clignement au repos** : en calme et au travail, iZy ramène ses yeux à 10 % de hauteur pendant 140 ms, une fois toutes les 12 à 30 s (intervalle tiré au hasard) ; seulement onglet visible, bulle et menu d'iZy fermés. Au début d'une réplique, il cligne deux fois (tous les états sauf hors ligne). Une seule horloge pour la miniature, le grand iZy de l'accueil et la carte du run : ils clignent ensemble. Jamais sous `prefers-reduced-motion`.

**Tailles et place par écran** :

| Écran | Place | Taille |
|---|---|---|
| Accueil | panneau « En cours », à gauche de sa bulle | 236 px (> 1400), 220 px (≤ 1400), 146 px (≤ 820, ou carte de moins de 480 px de large intérieure ; au-dessus de sa bulle sous 400 px) |
| Run en direct | carte iZy sous la Fiche, avec une réplique | 88 px |
| Run terminé | bandeau « Run terminé », état du statut | 190×200 px (110 px ≤ 820) |
| Actions, Historique, Run | miniature dans la barre haute avec « iZy · état » (libellé masqué ≤ 820) ; un clic ramène à l'accueil | 44 px |
| Toasts | dans l'état de l'événement | 40 px (36 px dans la barre haute de l'accueil) |

Sur l'accueil la miniature est masquée : iZy y est déjà en grand.

**Bonnet de Noël** (`hatView.ts`, posé par la coquille des avatars `figureView.ts`, `hat.ts`, #82, ADR-0035 § 3) : en décembre, quand la tenue est active, un bonnet remplace l'antenne et sa boule dans les six états. Il est le dernier enfant de `iz-body` : il suit la pose du corps, sans mouvement propre, et passe sous les pastilles dessinées après lui. Cône en `--color-noel-red` (`--color-noel-red-off` pour « hors ligne »), liseré et pompon en `--color-noel-fur`, contour en `--iz-rim` comme la tête. Il se pose par une ancre de la boîte 200×210 : `x` 100, `y` 66, angle 4°, échelle 1 pour calme, au travail, à vous, content ; `y` 68 pour inquiet (enfoncé de 2 unités) ; angle 0 pour hors ligne. L'ancre sert à asseoir le bonnet, jamais à fuir une pastille.

**Avatars** (#83, ADR-0049, D265 à D270) : le robot ci-dessus est l'avatar par défaut ; iZy peut prendre les traits de quatre animaux, choisis dans le menu d'iZy ou la palette (préférence du navigateur `avatar`). Un module de corps par avatar (`web/src/izy/avatars/<clé>.ts`), une coquille commune (`figureView.ts` : ombre, pastilles, pastille de statut, bonnet, onde, confettis) et une feuille propre (`avatars.css`).

| Avatar | Dessin | Bonnet (échelle, `y` calme) |
|---|---|---|
| Robot | l'iZy ci-dessus, contour et lueur de l'état | 1, 66 |
| Renard | low poly façon papier plié : facettes à plat, quatre roux, trois blancs, pattes brunes à facettes ; aucun contour | 0,78, 64 |
| Ours | ours polaire : pelage crème bleuté, oreilles rondes rosées, museau clair, truffe d'encre, bras en capsule | 0,95, 58 |
| Claude | la mascotte de Claude Code en pixels : carré terre cuite, bande basse plus sombre, quatre pattes, moignons de bras qui changent de place, yeux en pixels | 0,9, 72 |
| Axolotl | tête large et plate, trois branchies à plumes de chaque côté, joues roses, queue à nageoire, bras en capsule | 0,9, 72 |

Règles des animaux :

- **Encre, pas d'état sur le dessin.** Contour de 4 px en `--color-avatar-ink` (sauf le renard), yeux naturels : ovales d'encre à reflet blanc, blanc cerclé et pupille en « inquiet », arcs en « content », traits fermés hors ligne. Le contour à la couleur de l'état et les yeux lumineux restent au robot (D266). L'état se lit aux yeux, à la bouche, aux bras, à la pose et aux pastilles. L'onde de fin de run garde la couleur de l'état.
- **Pastilles communes**, mêmes places que pour le robot ; la bulle « … » et les « z » en `--color-avatar-pip` (encre en clair, gris clair en sombre).
- **Hors ligne : ils dorment** (D267) : trois « z » de plus en plus grands en haut à droite à la place de la prise, corps désaturé (`saturate(0.25)`), yeux fermés et plus pâles.
- **Claude ne penche jamais** (D268) : sa pose passe par des décalages (au travail 3 px plus bas, à vous 4 px à gauche, inquiet 4 px à droite, content 8 px plus haut, hors ligne 6 px plus bas).
- **Couleurs** : jetons `--color-avatar-*` de `tokens.css` seulement, aucun dans les modules de corps ; aucune ne porte un statut.

**Vignettes du menu d'iZy** (D263, D269) : en tête du menu, cinq cases de 48 px à coins coupés (`--cut-slot`), la tête de l'avatar au calme et sans bonnet cadrée comme une photo de profil, fond `surface-hover`. Filet `border` autour, sarcelle de 3 px sur l'avatar choisi (élément actif), focus dessiné dans la case. Aucun texte visible : le nom est le libellé du radio et l'infobulle.

## Motion

Le mouvement dit « quelque chose vient de changer ici », une fois. Aucune animation n'a de boucle : aucune règle `infinite` dans la maquette, et le bloc de mouvement réduit force `animation-iteration-count: 1`. Seule exception de vie, le clignement d'iZy : un geste bref joué par un minuteur (toutes les 12 à 30 s), pas une animation CSS en boucle.

**Une exception écrite, une seule** (ADR-0036) : la pulsation du squelette de chargement. Elle tourne en boucle tant qu'une zone attend son premier chargement, et s'arrête avec l'attente. Elle vit sur la classe `.skeleton` de `skeleton.css` et nulle part ailleurs ; `test/skeleton-css.test.ts` refuse tout autre `infinite` dans `web/src`. Elle est fixe sous `prefers-reduced-motion`. Voir « Squelettes de chargement » plus bas.

| Geste | Quoi | Durée | Courbe | Où |
|---|---|---|---|---|
| changement d'état | le corps d'iZy pivote ou se soulève vers sa pose | 350 ms | `cubic-bezier(.2, .8, .2, 1)` | iZy, à chaque changement d'état |
| sursaut | iZy 0,92 → 1,04 → 1 | 500 ms | `cubic-bezier(.2, .9, .3, 1.4)` | iZy, changement d'état et panne |
| clignement | yeux d'iZy à 10 % de hauteur, puis rouverts | 140 ms (60 ms pour fermer, 60 ms pour rouvrir) | `--ease-out` | iZy calme ou au travail, toutes les 12 à 30 s ; double au début d'une réplique |
| onde | un anneau dans la couleur de l'état s'étend et s'éteint | 900 ms | ease-out | iZy, fin de run OK |
| confettis | losanges qui partent du centre | 1,1 s | `cubic-bezier(.15, .7, .3, 1)` | iZy, inbox zero, une fois par passage à zéro |
| neige | 30 flocons (20 sur 600 px de large ou moins), départs étalés sur 1,1 s, chute de 2,5 à 2,9 s, une fois ; en décembre seulement | 4 s au plus (`--motion-snow`) | `cubic-bezier(0.3, 0.15, 0.55, 1)` | accueil, inbox zero, à chaque affichage vide ; rien sous `prefers-reduced-motion` |
| parole | la bulle monte de 6 px et passe de 0,2 à 1 d'opacité | 350 ms | ease-out | nouvelle réplique imposée |
| entrée de toast | translation de 24 px vers le haut, opacité 0 → 1 | 350 ms | `cubic-bezier(.2, .8, .2, 1)` | toast |
| sortie de toast | translation de 24 px, opacité → 0 | 300 ms | ease-in | toast |
| vignette | halo `alarm-vignette` intérieur 0 → 1 → 0 | 1,4 s | ease-out | arrivée d'une panne |
| frais | fond et bord passent de la couleur de l'événement au repos | 1,2 s (dernière action, case d'outil, jour du relevé) | ease-out | élément qui vient d'arriver |
| étape | nouvelle étape glisse de -10 px | 450 ms | `cubic-bezier(.2, .8, .2, 1)` | journal du run |
| tampon | le tampon arrive à l'échelle 1,8 et se pose à 1, incliné de -3° | 450 ms | `cubic-bezier(.2, .9, .3, 1.3)` | « Run terminé », à l'ouverture |
| appui | translation de 1 px | 120 ms | ease-out | bouton |
| survol | fond ou bord | 150 ms | ease-out | lignes, boutons, tuiles |
| pulsation du squelette | opacité 1 → 0,55 → 1, en boucle tant que la zone charge (seule boucle permise, ADR-0036) | 1,8 s par cycle | `ease-in-out` | squelette d'un premier chargement lent ; fixe sous `prefers-reduced-motion` |
| arrivée des données | fondu croisé du squelette vers le contenu, à la même place | 200 ms (`--motion-base`) | ease-out | zone qui sort d'un squelette, une fois ; sec sous `prefers-reduced-motion` |

Jetons de portage : `--motion-fast` 120 ms, `--motion-blink` 60 ms, `--motion-base` 200 ms (fondu du mouvement réduit), `--motion-slow` 350 ms, `--motion-draw` 900 ms, `--motion-stamp` 450 ms, `--motion-fresh` 1200 ms, `--motion-alarm` 1400 ms, `--ease-out` `cubic-bezier(.2, .8, .2, 1)`, `--ease-pop` `cubic-bezier(.2, .9, .3, 1.3)`. Côté React, Motion sous `MotionConfig reducedMotion="user"`.

**Ce qui ne bouge jamais** : le texte d'un CR, les chiffres (pas de décompte animé : un chrono avance seconde par seconde, c'est une donnée), la mise en page au survol, le fond, la barre haute, les pastilles.

**`prefers-reduced-motion: reduce`** : toutes les durées d'animation et de transition tombent à 0,01 ms ; confettis, neige, onde et vignette sont supprimés ; le toast garde un fondu de 200 ms ; iZy change de pose sans transition et ne cligne pas ; le squelette de chargement ne pulse pas (`animation: none`) et cède sa place au contenu sans fondu ; le défilement vers un jour du relevé est instantané. Le jury l'a vérifié : après la panne, la fin de run, la saisie du pré-vol et l'ouverture de « Run terminé », il ne reste qu'un fondu de 200 ms.

**Son** : une sonnette synthétisée par Web Audio (sinusoïde 1318 Hz, volume 0,25, extinction en 0,9 s), à la fin d'un run et à l'arrivée d'une panne. **Coupée par défaut** (décision du 20 novembre 2026) ; Arnaud l'active par le bouton de la barre haute (`aria-pressed`, libellé « Son de fin de run : coupé » ou « activé ») ou par la palette. Le son n'est pas un mouvement : il ne dépend pas de `prefers-reduced-motion`.

## Text and tone

- **Interface** : français, phrases courtes ; verbes à l'infinitif pour les commandes (« Lancer », « Tout marquer lu », « Réinitialiser les filtres », « Voir les pannes »).
- **Vocabulaire** : « run » et « action » partout, titres compris ; le mot « mission » sort de l'interface (décision d'Arnaud du 23 novembre 2026). Les titres disent ce qu'ils montrent : « En cours », « Run terminé » (« Run arrêté »), « Lancement », « Compte rendu », « Aucun run en cours ». Les objets gardent leurs noms du vocabulaire fixe (PRD §5) : action, run, CR, statut, fournisseur, proposition.
- **Couche de jeu** : le monde prête sa langue visuelle (HUD, voyants, cases) et quelques titres qui ne nomment pas d'objet (« Secteur calme », « Panneau de commandes », « Alerte pannes »).
- **Durées et âges** : en clair et datés. « 4 min écoulées sur 45 · délai à 12:01 », « il y a 5 s », « dans 1 h 28 », « J+10 » au-delà du seuil de 3 jours. Heures au format 24 h « 12:45 ».
- **Ce que dit une jauge** : toujours son échelle en mots (« une case par 30 s, échelle 5 min », « recharge 42 % »).
- **Indisponible** : un bouton indisponible dit pourquoi, en une phrase, sous lui.
- **iZy** : vouvoie Arnaud. Jarvis par défaut (majordome compétent, flegme, légère ironie) ; veine GLaDOS sur les pannes et les CR oubliés. Répliques dans `persona`, jamais dans le code, jamais générées par un LLM (ADR-0008). Pas de voix. Une exception, validée par Arnaud le 10 décembre 2026 (D529) : les cartes du tour guidé (`web/src/tour/steps.ts`), textes d'interface fixes et ordonnés, pas des répliques tirées au sort sur un événement.
- **Jamais** de phrase qui compte une absence, qui reproche, qui presse ; pas de série, pas de score.

## Do's and Don'ts

### Do:

- **Do** accompagner chaque couleur de statut de son pictogramme ou de son libellé.
- **Do** couper les coins des panneaux, voyants, cases et boutons, et donner à l'angle haut gauche la couleur de la zone.
- **Do** n'allumer un voyant de l'annonciateur que s'il a quelque chose à dire ; « À relire » ne s'allume qu'au-delà de 3 jours d'attente.
- **Do** jouer chaque effet une fois par événement, et laisser un simple fondu de 200 ms sous `prefers-reduced-motion`.
- **Do** garder iZy visible sur tous les écrans, et rendre ses six états lisibles à la forme.
- **Do** passer en plaques sombres teintées en thème sombre (fond à 16 à 22 % de la couleur, alerte portée par le bord, le chiffre et le pictogramme).
- **Do** réserver le quadrillage aux graphes temporels (frise, enregistreur, carte des passages).
- **Do** dire en mots l'échelle d'une jauge et la raison d'un bouton indisponible.
- **Do** tester chaque écran à 700 et à 1920 px, en clair et en sombre, au clavier et en mouvement réduit.
- **Do** garder le son de fin de run coupé par défaut.
- **Do** dire « moins bien » en ocre (famille PARTIEL) et réserver le rouge aux pannes ; une tendance se lit par son mot, la flèche ne dit que le sens de la valeur.
- **Do** écrire la référence d'une tendance en texte (« 7 j : x ; d'habitude : y ») plutôt qu'en trait sur un graphe.
- **Do** dire « Pas encore de décision » plutôt que 0 % quand rien n'a été décidé.

### Don't:

- **Don't** mettre de capitales espacées ailleurs que dans une pastille de statut.
- **Don't** faire tourner, clignoter ou pulser quoi que ce soit en continu, ni animer un chiffre (le clignement d'iZy, 140 ms toutes les 12 à 30 s, est un geste, pas une boucle). Seule exception : la pulsation du squelette pendant un premier chargement lent (ADR-0036), qui s'arrête avec l'attente.
- **Don't** soulever un panneau, une ligne ou une tuile au survol (ni ombre, ni translation).
- **Don't** poser un aplat de couleur pleine sur une grande surface en thème sombre.
- **Don't** remettre le quadrillage sur le fond de page.
- **Don't** arrondir un panneau ou un bouton, ni utiliser de pilule.
- **Don't** charger une police depuis le réseau en production (CSP `font-src 'self'`).
- **Don't** placer un toast sur une commande, un compteur ou un graphe.
- **Don't** créer de série, de score ou de phrase qui culpabilise une absence ; les « récompenses » de fin de run sont un bilan, pas des points.
- **Don't** écrire « mission » dans l'interface : un run, une action.
- **Don't** passer un statut à la seule couleur, ni un filtre actif, ni une erreur.
- **Don't** colorer en verdict le temps machine (ni bien ni mal) ni le coût et le temps en général : la couleur reste aux statuts.
- **Don't** faire de « candidate à l'automatique » un bouton ou une promotion : c'est un repère.
- **Don't** laisser un axe d'un graphe à largeur fixe : il suit le nombre de barres.

## Portage : correspondance des jetons

Préfixe `--` omis dans la colonne de gauche. « Garde » : le nom de `tokens.css` reste et prend la nouvelle valeur. « Alias » : le nom reste, pointé vers un nouveau jeton, à supprimer quand plus aucune feuille ne l'emploie. « Retiré » : le rôle disparaît.

### Couleurs

| Jeton actuel (`tokens.css`) | Devient | Valeur ou nouveau jeton (maquette) |
|---|---|---|
| `color-bg` | Garde | `bg` (`--ground`) |
| `color-bg-glow` | Garde, nouveau rôle | la lueur sarcelle à 9 % du haut de page |
| `color-surface` | Garde | `surface` (`--panel`) |
| `color-surface-raised` | Alias de `color-surface` | la surélévation passe par l'ombre Panneau surélevé |
| `color-surface-hover` | Garde | `surface-hover` (`--panel-2`) |
| `color-border` | Garde | `border` (`--edge`) |
| `color-border-strong` | Garde | `border-strong` (`--edge-strong`) |
| `color-field-border` | Alias de `color-border-strong` | 3,9:1, conforme pour un contour |
| `color-text`, `-muted`, `-faint` | Garde | `text`, `text-muted`, `text-faint` (`--ink`, `--ink-2`, `--ink-3`) |
| `color-code-bg` | Alias de `color-surface-strong` | |
| `color-selection` | Alias de `color-accent-soft` | |
| `color-accent` | Garde | `accent` (`--brand`) |
| `color-accent-strong` | Garde | `accent-strong` (`--brand-ink`) |
| `color-accent-soft` | Garde | `accent-soft` (`--brand-soft`) |
| `color-on-accent` | Garde | `on-accent` (`--on-brand`) |
| `color-focus` | Garde | `focus` |
| `color-shell`, `color-on-shell`, `color-on-shell-muted`, `color-shell-active`, `color-shell-line`, `color-focus-on-shell` | Retirés | plus de bandeau laque : la barre haute est sur `bg` translucide ; alias temporaires vers `bg`, `text`, `text-muted`, `surface-hover`, `border`, `focus` |
| `color-laiton`, `color-laiton-deep` | Retirés | le laiton n'existe plus ; alias temporaires vers `accent` et `accent-strong` |
| `color-unread` | Alias de `color-accent` | losange de non-lu sarcelle |
| `color-zero-a`, `color-zero-b` | Alias de `color-status-ok` et `color-accent` | l'inbox zero est iZy content et ses confettis |
| `color-danger-bg`, `-border`, `-text` | Garde (alias PANNE) | |
| `color-status-*` et `-soft` (OK, PARTIEL, PANNE, A_VALIDER, INCONNU, EN_COURS, ECHEC, TIMEOUT, ARRETE) | Garde | valeurs du frontmatter (`--s-*`, `--s-*-bg`) |
| `color-status-queue`, `-soft` | Garde | réaccordé (décision de portage) |
| `color-live-*` | Garde (alias) | `live-tool` → `accent-strong`, `live-tool-soft` → `accent-soft`, `live-narrative` → `accent-soft` |
| `color-scrim` | Garde | `scrim`, et `blur-scrim` passe de 0 à 3 px |
| `color-accent-glow` | Garde | `transparent` |
| `color-kbd-bg`, `color-kbd-border` | Garde | `surface`, `border-strong` |
| `color-stop-*` | Garde (alias PANNE) | armé : fond `status-panne`, texte `surface` |
| — | Nouveau `color-surface-strong` | `--panel-3` |
| — | Nouveaux `color-plate`, `color-on-plate` | en-têtes de baie, Lancement en sombre |
| — | Nouveau `color-screen` | visière d'iZy |
| — | Nouveau `color-grid-line` | quadrillage des graphes |
| — | Nouveau `color-alarm-vignette` | vignette de panne |
| — | Nouveaux `color-izy-calme`, `-travail`, `-inquiet`, `-content`, puis `-a-valider` et `-hors-ligne` (23 novembre 2026) | `izy-glow-*` |

### Typographie

| Jeton actuel | Devient |
|---|---|
| `font-sans` | `Barlow, 'Segoe UI Variable Text', system-ui, sans-serif` |
| `font-display` | `Oxanium, Bahnschrift, system-ui, sans-serif` |
| `font-plate` | Alias de `font-display` |
| `font-mono` | `'JetBrains Mono', 'Cascadia Mono', Consolas, ui-monospace, monospace` |
| `display-stretch` | Retiré (Oxanium n'a pas d'axe de largeur) |
| `text-xs` 0.75rem, `text-s` 0.8125rem, `text-m` 0.9375rem | Gardés |
| `text-l` 1.25rem | Gardé (titre de zone) |
| `text-xl` 1.5rem | Gardé (heure de passage, 24 px) |
| `text-2xl` 2.5rem | 1.75rem (h1, 28 px) |
| `text-title` 2rem | 1.625rem (titre de run, 26 px) |
| `text-count` 2.25rem | 2.875rem (46 px) |
| `text-brand` 1.0625rem | 1.1875rem (19 px) |
| `text-tab` 0.875rem | 0.9375rem (15 px) |
| `text-input-l` 1.0625rem | 1.125rem (champ de la palette, 18 px) |
| `text-zero` 7.5rem | Retiré (plus de « 0 » géant) |
| `leading-*` | `leading-body` 1.6 → 1.45 ; `leading-display` 1.05 → 1 ; `leading-tight` 1.15, `leading-small` 1.45 → 1.4 |
| `weight-regular` 400 | 500 (Barlow) |
| `weight-medium` 560 | 600 |
| `weight-bold` 650 | 700 |
| `weight-plate` 600 | 700 (pastilles, titres) |
| `tracking-label` 0.06em | 0.07em, pastilles seulement |
| `tracking-display` -0.01em | 0.005em |
| — | Nouveaux `text-display` 3.5rem, `text-timer` 4rem, `text-value` 2.5rem, `text-report` 1.03125rem, `text-bubble` 1.0625rem, `weight-black` 800, `tracking-timer` -0.02em |

### Espace, formes, dimensions

| Jeton actuel | Devient |
|---|---|
| `space-1` à `space-8` | Gardés |
| `space-section` 2.5rem | 1.25rem (20 px, écart entre panneaux) |
| `gutter` | `clamp(16px, 2.4vw, 40px)` |
| `layout-width` 76rem | 115rem (1840 px) |
| `measure` 72ch | Gardé (compte rendu) |
| `measure-copy` 36ch | Gardé |
| `radius-s`, `radius-control`, `radius-m`, `radius-l` | 3 px (`kbd`), 2 px (champ), 0, 18 px (bulle) |
| `radius-pill` | Retiré (aucune pilule) |
| — | Nouveaux `cut-xl` 16px, `cut-l` 14px, `cut-m` 12px, `cut-s` 10px, `cut-btn` 9px, `cut-slot` 8px, `cut-xs` 6px, `cut-2xs` 5px ; `skew-gauge` -18deg, `skew-chip` -12deg |
| `border-width` 1px | Gardé ; nouveau `border-width-control` 1.5px |
| `focus-width` 3px, `focus-offset` 2px | 2px, 3px |
| `rule-width` 3px | Gardé (filet d'onglet, de segment, de sélection) |
| `rule-width-toast` 4px | 2px (bord du toast) |
| `tab-rule` 2px | 3px |
| `header-height` 3.5rem | 4rem |
| `tab-height` 2.25rem | Retiré (l'onglet prend la hauteur de la barre) |
| `plate-height` 1.375rem, `plate-compact` 1rem | 1.5rem, 2rem (pastille grande) |
| `glyph-size` 0.625rem | 0.9375rem (15 px) |
| `count-height` 1.25rem | Retiré (plus de pilule de compteur) |
| `lamp-size` 0.5rem | Gardé (losange de non-lu) |
| `chip-height` 1.75rem | 2rem |
| `control-height` 2.5rem | Gardé ; `control-height-s` 2.25rem → 2rem ; nouveau `control-height-l` 3.25rem |
| `control-height-seg` 2.125rem (34 px) | Nouveau (#101, D177) : segment, sélecteur, item de menu ; tous les 34 px passent par lui |
| `z-menu` 20 | Nouveau (#101, D177) : menu déroulant, panneau de filtres et menu d'iZy, sous l'en-tête (30) |
| `icon-s` 1.125rem | Gardé ; `icon-stroke` 1.75 → 2 (2.2 pour les pictogrammes de statut) |
| `disabled-opacity` 0.45 | Retiré (l'indisponible passe par les couleurs) |
| `stale-opacity` 0.55 | 0.5 (CR lu) ; nouveau `off-opacity` 0.16 (case hors filtre) |
| `row-height`, `col-lamp`, `col-status`, `col-date`, `col-duration`, `col-cost`, `col-queue` | Remplacés par les colonnes de l'Historique : `col-status` 118px, `col-provider` 150px, `col-date` 132px, `col-duration` 150px, `col-cost` 76px, `col-read` 72px |
| `casier-min` 10rem | Retiré (plus de casiers) |
| `zero-size`, `zero-stroke` | Retirés |
| `toast-width` 22rem | 32.5rem (520 px) |
| `bubble-width` 26rem | Retiré (la bulle prend sa colonne) |
| `izy-size` 2rem | 2.75rem (miniature 44 px) |
| `izy-size-hero` 10rem | 14.75rem (236 px) ; nouveaux `izy-size-run` 5.5rem, `izy-size-finale` 11.875rem, `izy-size-toast` 2.5rem |
| `izy-menu-width` 23rem | Gardé (menu absent de la maquette) |
| `palette-width` 41rem | 40rem ; `palette-top` → 12vh ; `palette-list-height` → 52vh |
| `palette-input-height`, `palette-item-height` | Gardés |
| `form-width`, `trigger-min`, `action-min`, `live-height`, `step-*`, `pill-dot`, `queue-ring` | Gardés tant que leurs écrans ne sont pas portés ; à revoir écran par écran |
| `stop-confirm` 4000ms | Gardé (la maquette arme aussi 4 s) |

### Ombres, empilement, mouvement

| Jeton actuel | Devient |
|---|---|
| `shadow-1` | Retiré (aucun bouton n'a d'ombre) |
| `shadow-2` | Ombre Toast (en `drop-shadow`) |
| `shadow-3` | Retiré (la palette n'a qu'un voile) |
| `shadow-overlay` | Alias de l'ombre Toast |
| `shadow-accent` | Retiré |
| — | Nouveaux `shadow-raised`, `shadow-bubble` |
| `z-header` 10 | 30 |
| `z-toast` 40 | 50 ; nouveau `z-vignette` 40 |
| `z-bubble`, `z-palette` | Retirés (bulle dans le flux, palette en `dialog`) |
| `motion-fast` 120ms | Gardé |
| `motion-base` 200ms | Gardé |
| `motion-slow` 360ms | 350ms |
| `motion-draw` 900ms | Gardé (onde d'iZy) |
| `motion-stamp` 280ms | 450ms |
| `motion-pulse` 1200ms | Retiré (plus aucune rotation continue) ; remplacé par `motion-fresh` 1200ms |
| `ease-out` | `cubic-bezier(.2, .8, .2, 1)` ; nouveau `ease-pop` `cubic-bezier(.2, .9, .3, 1.3)` |

## Écarts connus de la maquette

Ce que la maquette ne montre pas, ou fait mal, et que le portage doit régler.

1. **Toast entre 1400 et 1680 px sur l'accueil.** Il n'est logé dans la barre haute qu'à partir de 1680 px ; en dessous il retombe en bas à droite, où il peut couvrir « À venir », Pannes ou le pied d'« À relire ». Le jury n'a vérifié l'absence de recouvrement qu'à 1920 × 1080. Au portage : réserver dans la barre haute une place nommée pour le toast (grille), et vérifier 1400, 1500 et 1680.
2. **Position du toast codée en dur.** Dans la barre haute, il est placé à `left: 760px` : la place doit venir de la grille de la barre, pas d'une coordonnée.
3. **Run terminé ≠ run en cours.** Faute de données, l'onglet « Terminé, avec son CR » montre un autre run (`brief-etat` OK) que celui qui tourne (`refinement-council` sur IDT-15968). Le vrai passage EN_COURS → statut final sur la même page (tampon joué sous les yeux d'Arnaud) n'est pas montré.
4. **Fin d'un run sous les yeux.** La maquette ne montre ni l'enregistreur figé ni la bascule automatique vers « Terminé » quand le run suivi finit ; seuls l'arrêt manuel et la fin simulée sur l'accueil existent.
5. **Aucune proposition à valider.** Le voyant « À valider » et la case « Propositions à valider » restent à zéro ; l'écran des propositions (M3) et son voyant allumé ne sont pas dessinés. Ils suivent les règles du voyant et de la pastille A_VALIDER.
6. **Aucun run en file.** Pas de statut « En file » dans les données : valeurs et pictogramme décidés ici, à vérifier au rendu.
7. **Plusieurs runs en même temps.** Le voyant dit « 1/3 » mais « En cours » ne montre qu'un run ; la disposition à deux ou trois runs n'est pas dessinée. Portage : l'accueil liste les autres dans « Aussi en cours » ; l'écran Run pose au-dessus de la barre du run une rangée d'onglets « En cours », un par run en cours ou en file, dans l'ordre de lancement, le run affiché en EN_COURS avec le filet accent (issue #28).
8. **Pile de toasts.** Un seul toast est montré ; la limite de trois et l'ordre de la pile sont des décisions de portage.
9. **Capitales restantes.** Hors pastilles, des capitales espacées subsistent : « iZy » au-dessus de la bulle et devant la réplique de fin, libellé d'un champ du panneau Lancement, étiquette « simulée », groupe d'un élément de la palette. Ce sont des restes de la v1 : la règle des capitales s'applique au portage.
10. **Focus des champs.** Un champ au focus perd l'anneau (`outline: none`) et ne garde que le changement de filet. Au portage : anneau `focus` de 2 px décalé de 3 px comme partout.
11. **Bouton « Lu » caché.** Il n'apparaît qu'au survol ou au focus de la ligne ; au clavier il est atteint, mais sa présence ne se devine pas. À garder seulement si le focus de ligne reste visible.
12. **Règles mortes.** La feuille garde des règles de la v3 de C qui ne s'affichent plus (tuiles d'action qui se soulevaient de 2 px au survol, cartes de recharge, grille d'accueil à scène) : elles ne font pas partie du système.
13. **Barlow 400** est chargée sans être employée : ne pas l'embarquer.
14. **Vocabulaire.** La maquette emploie « mission » là où le PRD §5 fixe « action » ou « run » (« Lancer la mission », « n missions, n fournisseurs, n planifiées », « Mission et cause » en tête de colonne). Tranché par Arnaud le 23 novembre 2026 : « mission » sort de l'interface, titres compris (« En cours », « Run terminé », « Lancement », « Compte rendu ») ; les libellés d'objets et de commandes reprennent le vocabulaire fixe (« Lancer », « n actions », « Action et cause »).
15. **Contrastes sous `clip-path`.** Les mesures automatiques échouent sur les fonds dessinés en pseudo-éléments (plaques, boutons pleins) ; le jury les a vérifiés à l'œil. Les rapports de ce fichier sont calculés depuis les jetons ; au portage, les vérifier sur le rendu.
16. **Parcours clavier.** Le jury a contrôlé les 133 éléments focalisables et la tabulation de l'annonciateur, du toast et de la palette ; le parcours complet du panneau Lancement et du relevé n'a pas été refait à la main.
17. **Menu d'iZy et « Ce que j'ai dit ».** Absents de la maquette (la miniature ramène seulement à l'accueil) ; le réglage du son passe par la barre haute et la palette. Depuis #101 (D175, D206), le menu est un panneau à coins coupés de 12 px (même découpe que les toasts, cadre sans `overflow`, bord et fond dessinés en pseudo-éléments), sur `--z-menu` : l'en-tête reste fixe, seule la zone des réglages défile (région nommée, atteignable au clavier), et sous 44 rem (704 px) il s'accroche à la barre, marge de 16 px de chaque côté. Le son y reste réglable quand son bouton quitte la barre.
