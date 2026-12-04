# 6.18 Le résultat d'un run en une phrase, et le ton d'iZy (M8)

- R136. **Une phrase de résultat.** Sous sa ligne `STATUT:`, l'agent écrit `RESUME: <le résultat en une phrase>` : ce que le run a produit ou trouvé, en 160 caractères au plus, en texte simple. Le préambule `prompts/_statut.md` est la seule définition de ce format ; aucun appel LLM de plus (ADR-0048, issue #9).
- R137. **Une phrase gardée.** Le worker relit la phrase, refuse ce qui n'est pas du texte simple (caractères de contrôle, balise, lien, Markdown, fausse ligne `STATUT:`) et coupe ce qui dépasse, puis l'écrit dans `meta.json` (`resume`). Une phrase refusée n'arrive jamais à l'écran ni dans un toast ; un run sans phrase s'affiche comme avant.
- R138. **Où je la lis.** Dans la bulle d'iZy (accueil et page du run), en ligne secondaire de la boîte CR, de la file « À décider » et de l'historique, dans le toast du navigateur et dans le toast Windows (R25), et en tête du compte rendu affiché.
- R139. **Un ton selon l'historique.** iZy choisit ses répliques parmi trois tons, confiant, neutre ou prudent, calculés à la lecture : d'abord sur l'historique de l'action (pannes des 7 derniers jours, dernières décisions mesurées), sinon sur celui de la semaine. Seul le texte change : aucune série, aucun compteur n'apparaît.
- R140. **Les tons s'écrivent dans `persona.yaml`.** Sous-blocs `confiant` et `prudent` sur les fins de run, le début de journée et l'inactivité ; variable `{resume}` sur les fins de run. Le neutre garde les banques actuelles.

---
[Sommaire](../PRD.md)
