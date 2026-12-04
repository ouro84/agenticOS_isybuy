# Contraintes et questions ouvertes

## 7. Contraintes

- Windows 11, PowerShell 5.1 pour les tâches planifiées, Node 24, Claude Code ≥ 2.1.
- Projet dans OneDrive : uniquement des fichiers texte, aucune base embarquée.
- Serveur sur `127.0.0.1`, lancé à l'ouverture de session par une tâche planifiée.

## 8. Questions ouvertes

- Un serveur local peut-il appeler `fire_trigger` sur un déclencheur claude.ai sans passer par une session Claude ? (spike V1.x)
- ~~Mesure du temps gagné : l'estimation manuelle `gain_minutes` par action suffit-elle pour les jauges V1.x ?~~ Tranchée par #42 (D199) : les jauges montrent le temps machine et le temps de décision, `gain_minutes` n'est pas affiché (R127).
- Forme visuelle d'iZy (orbe, œil, anneau) : décidée pendant la passe impeccable.

---
[Sommaire](../PRD.md)
