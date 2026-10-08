# ADR-0007 — Stack : Node 24 + Hono, React + Vite + Motion + cmdk + Radix

Statut : Acceptée · 8 octobre 2026

## Contexte

Le dashboard doit être soigné et vivant : Arnaud a un TDAH, et un outil terne est abandonné. La direction visuelle passera par le skill impeccable. Il faut des transitions d'état, des listes animées, une palette de commandes, des toasts et le suivi en direct de plusieurs runs. Node 24 et Python 3.12 sont installés ; specsReader est déjà en Node.

Options écartées :
- HTML rendu par le serveur + htmx : léger, mais chaque micro-interaction se code à la main et l'état client (runs en direct, filtres, palette) se disperse.
- Svelte : transitions natives élégantes, mais moins de composants prêts et une génération de code moins fiable.
- Python + FastAPI : le front est le cœur du produit, un backend Python n'apporte rien.

## Décision

- Backend : Node 24 + TypeScript, types retirés nativement (pas de build serveur), Hono pour l'API et le SSE. Le même code fournit le CLI `agenticos`.
- Front : React + Vite, Motion (animations de layout, ressorts, entrées et sorties), cmdk (palette `Ctrl+K`), Radix (composants accessibles, style entièrement repris).
- Le serveur sert le build statique `dist/` du front.

## Conséquences

- Un build front, uniquement en développement.
- Une dizaine de dépendances front, à tenir à jour.
- Le TypeScript serveur doit rester compatible avec le retrait natif des types de Node (pas d'`enum`, pas de `namespace`, imports avec extension).
