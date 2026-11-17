# M3 « Décider » — SUMMARY

17 novembre 2026 · issue #17 · commits `5a36e2d` (lots A à C) et `a7029f1` (lots D à F, correctifs de sécurité) · AgentPO `cf7e715`

Livré hors cérémonie PAUL (carte blanche d'Arnaud). Plan : `04-plan-m3.md`. Décisions : ADR-0015. Sept sous-agents (un architecte en lecture seule, cinq implémenteurs, un relecteur de sécurité, un correcteur), orchestrés et vérifiés par la session principale.

## Ce qui est livré

- **Contrat** : `prompts/_statut.md` enseigne `A_VALIDER` et le bloc `propositions` ; le runner ajoute la ligne « Outils proposables ».
- **Manifeste** : `proposable_tools` (noms MCP complets, 20 au plus).
- **Analyse** : `src/runs/proposals.ts` (un seul bloc, plafonds, grammaire stricte des noms d'outil, caractères invisibles et bidirectionnels retirés, empreinte).
- **Worker** : `proposals`, `proposalsError` dans `meta.json` ; CR plafonné à 1 Mo.
- **CLI** : `agenticos continue <id> --allow 1,3 --expect <empreinte>` ; consigne générée ; refus en code 2 sans run créé ; contrôle « déjà autorisé » sous le verrou.
- **Serveur** : `POST /api/runs/:id/authorize`, `POST` et `DELETE /api/runs/:id/decision` ; refus dans `marks.json`, autorisation dans le `meta.json` de la suite ; un `A_VALIDER` à propositions reste en boîte jusqu'à sa décision ; `grantedCalls` sur une suite autorisée.
- **Écran** : cartes de propositions, « Autoriser et continuer », « Tout refuser », panneau de décision, appels réellement faits.
- **Fournisseur** : règle dans le `CLAUDE.md` d'AgentPO (déclarer les actions, proposer au lieu de tenter).
- **Constats différés traités** : modèle et délai d'une suite pris au registre ; corps de `POST /api/runs` en UTF-8 strict ; CR plafonné.

## Preuves

- 794 tests verts sur machine au calme.
- Revue de sécurité indépendante (Opus) : 2 constats moyens, 5 faibles, tous corrigés (outil ou modèle en forme d'option dans un instantané relu ; accord non lié à l'affichage ; balayage sensible au changement d'heure ; refus non relu sous verrou ; aperçu sans délimiteur fort ; vue sans revalidation ; chemins absolus dans des erreurs).
- Parcours de bout en bout à l'écran, sur le faux claude : proposition 1 cochée sur 3 → suite ouverte en direct ; claude a reçu `--resume <sid> --fork-session --allowedTools Read mcp__claude_ai_Atlassian_MCP__editJiraIssue` ; parent « autorisé », plus autorisable.

## Ce qui n'est pas prouvé

- **Aucun run claude réel** (budget de la session : trois runs, consommés par 03-05). Le critère de sortie de M3, une écriture Jira validée et exécutée depuis le dashboard, reste la recette d'Arnaud.
- Le comportement d'un vrai agent face au préambule `A_VALIDER` (respect du format, du plafond, de « ne tente pas »).

## Ce qu'il faut pour la recette

1. Choisir l'action et l'outil. Les routines d'AgentPO tournent sans connecteur depuis le 28 octobre ; les candidats naturels sont `refinement-council` (commentaire de synthèse) et `product-spec` (création de ticket).
2. Dans `AgentPO/.agenticos/actions.yaml`, ajouter à l'action `proposable_tools: [mcp__claude_ai_Atlassian_MCP__addOrEditJiraIssueComment]` (ou l'outil voulu).
3. Dans `AgentPO/.claude/settings.json`, retirer cet outil de `ask` : Claude Code évalue deny, puis ask, puis allow, donc un outil en `ask` reste refusé en `-p` malgré l'accord. Non listé, il reste refusé en `-p` et demandé en session interactive.
4. Lancer l'action depuis le dashboard, cocher, « Autoriser et continuer », puis lire « Appels faits avec ces outils » dans le CR de la suite.

## Différés

- `checkContinuable` cite encore des chemins absolus dans ses raisons (`continuable`, `authorizable`) ; l'index et le journal hérité aussi. Local et mono-utilisateur : faible.
- Borne de 500 runs par action pour le balayage « déjà autorisé » : au-delà, Autoriser est refusé. À rendre glissante quand une action approchera ce nombre.
- Granularité outil, pas cible (risque accepté par ADR-0006 et ADR-0015) : un hook PreToolUse de contrôle des cibles pourra suivre.
- Bash et PowerShell non proposables.
- Pas de ligne sur `A_VALIDER` dans `prompts/_skill.md` : le préambule suffit, à revoir après le premier run réel.
