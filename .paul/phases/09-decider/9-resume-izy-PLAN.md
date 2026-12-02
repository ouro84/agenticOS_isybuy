# #9 — iZy : résumé d'un CR en une phrase, ton modulé selon l'historique : plan court

**But :** chaque run dit en une phrase ce qu'il a produit, dans la bulle d'iZy, la boîte CR, « À décider », l'historique et le toast ; iZy adapte son ton à l'historique de l'action et de la semaine, sans rien compter à l'écran.

**Spec :** ADR-0048 (D247 à D258, grilling du 2 décembre 2026) ; ADR-0005, ADR-0025 (contrat de CR) ; ADR-0008, ADR-0016, ADR-0035 (iZy) ; ADR-0039 (marques `qualite`) ; ADR-0017 (toast).

**Branches :** AgenticOS `feat/9-resume-izy` (worktree `C:\dev\agenticos-9`, tiré d'`origin/main` 5c3642d). AgentPO `feat/9-resume-ligne` (worktree `C:\dev\agentpo-9`, tiré d'`origin/master` 72e0999) : `scripts/consignes/_extraction.md` seulement.

## Lots (tests d'abord)

1. **Garde, pure** — `src/runs/resume.ts` : `parseResume(text)` (nettoyage, refus, coupe à 160) et `resumeAfterStatus(lines, maxLines)` (première ligne non vide après `STATUT:`). **Tests de garde** : contrôles, balise, Markdown, URL, fausse ligne `STATUT:`, `RESUME:` imbriqué, secret, longueur aux bords, emojis et paires de substitution, ligne absente, `RESUME` hors de la 2e ligne.
2. **Worker et relecture** — `src/runs/worker.ts` (issue `claude` et `script` : résumé lu avec le statut, ligne de transcript sur refus, `meta.resume` écrit à la fin), `src/runs/store.ts` (`normalizeMeta` repasse la garde), `src/server/view.ts` (`resume` du résumé de run), export. **Tests de garde** : un run sans résumé a un `meta.json` sans clé `resume` ; un `meta.json` forgé ne fait rien passer.
3. **Préambule** — `prompts/_statut.md` ; empreintes `test/fixtures/m5/` régénérées, diff limité au préambule.
4. **Toast** — `src/runs/toast.ts` (`OK` avec résumé, `AGENTICOS_TOAST_RESUME`), `scripts/Show-Toast.ps1` (revalidation, « Terminé », 3e ligne ; ASCII seul). Tests : `planToast`, `-DryRun` du script (XML échappé, saut de ligne final refusé).
5. **Ton** — `src/izy/tone.ts` (pur, horloge injectée : ton d'une action, de la semaine) et `GET /api/izy/ton`. Tests aux seuils.
6. **Persona** — `src/server/persona.ts` (sous-blocs `confiant` et `prudent` permis sur 7 événements, 5 répliques par voix ; `{resume}` permis sur les fins de run), `web/src/izy/persona.ts` (tirage : ton, puis Noël, puis ordinaire ; préférence aux répliques à `{resume}`), `persona.yaml` (répliques passées par `ecrire-comme-arnaud`). Tests du tirage et du schéma.
7. **Interface** (maquette validée d'abord, `/impeccable:impeccable`) — bulle de l'accueil, carte iZy du run, ligne secondaire de la boîte CR, d'« À décider » et de l'historique ; ton relu au chargement et à chaque fin de run.
8. **Docs** — guide utilisateur (écran par écran, format du préambule, toast, `persona.yaml`), PRD (R136 et suivantes, R25 précisé), en-tête de `persona.yaml`, `.paul/STATE.md`, roadmap.

## Fin

Revue indépendante du diff (opus), corrections dans le même lot, un seul `npm run ci` lancé seul, veille bloquée, puis push et une PR par dépôt. Preuve réelle (Arnaud lance) : un CR dont la phrase s'affiche dans la bulle et le toast ; un run d'une action dont l'historique change le ton. Livraison après accord : `pull --ff-only` des copies OneDrive, `npm run build`, redémarrage de `\AgenticOS\serveur` sans run `EN_COURS` et hors des créneaux `\AgentPO\`.
