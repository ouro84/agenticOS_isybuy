# Ce qu'un run a le droit de faire

Un run hérite du `.claude/settings.json` de son dossier de travail. Son action y ajoute ses `allowedTools` et ses `add_dirs` (ADR-0006, ADR-0014). Sans `mcp: claudeai`, il n'a aucun serveur MCP (ADR-0020). Sans `hooks: keep`, aucun hook ne tourne, ceux du projet compris (ADR-0033). Sous une fiche d'agent, il n'a que les outils de la fiche, et `allowedTools` ne peut pas en ajouter (ADR-0021). Une suite autorisée part sans fiche (ADR-0023). Le chargeur avertit quand le dossier de travail d'une action claude (ou un de ses `add_dirs`) contient `state/` ou `runs/` et que l'action déclare une écriture sans borne (`Edit`, `Write` sans chemin, `Bash` ou `PowerShell` nus) : l'agent pourrait réécrire `autonomie.json` ou des marques. Une suite automatique (ADR-0047) a les mêmes droits que la suite qu'aurait lancée mon clic : un outil d'écriture externe n'y est accordé que si `state/autonomie.json` porte mon accord pour cette action et cet outil, et qu'il est proposable au manifeste. Tout ce qu'une action peut faire en plus se lit donc dans son manifeste et dans sa fiche. iZy OS ne passe aucune option de permission : `bypassPermissions` et `--dangerously-skip-permissions` n'existent pas dans le code.

Règles de Claude Code à connaître pour écrire un manifeste (vérifiées dans sa documentation et sur des runs réels) :

- une écriture limitée à un dossier s'écrit `Edit(specs/**)`. `Write(specs/**)` est ignorée ;
- sous Windows, l'agent passe par l'outil `Bash` ou par `PowerShell`, et une règle `Bash(...)` ne couvre pas `PowerShell` ;
- une règle de commande couvre une commande seule. Une commande composée (`$d = …; …`, `cd x && …`, `Set-Location …; …`) est découpée, et chaque morceau doit être couvert. Vu le 18 novembre 2026 : `cd "<cwd>" && powershell -NoProfile -File scripts/X.ps1 …` passe dans `Bash` avec la règle `Bash(powershell -NoProfile -File scripts/X.ps1 *)`, alors que l'outil `PowerShell` refuse toujours `powershell -File …` (« Command spawns a nested PowerShell process which cannot be validated »), quelle que soit la règle. La consigne de la skill doit donc donner la forme exacte de la commande, et le manifeste la même forme ;
- une règle `ask` du `settings.json` passe avant tout accord, et un `ask` sans réponse est refusé en `claude -p`.

Côté serveur : il n'écoute que sur 127.0.0.1, refuse tout autre en-tête `Host`, refuse les écritures venues d'une autre origine, refuse toute requête de l'API que le navigateur annonce venue d'un autre site (`Sec-Fetch-Site` autre que `same-origin` ou `none`), et ne sort aucun chemin absolu par l'API des actions. Les secrets (en-têtes `Authorization`, clés `token`, `password`, `secret`, `api_key`, identifiants dans une URL) sont masqués dans les étapes en direct et dans la cause d'un run. Le transcript brut et le CR ne sont pas masqués.

---
[Sommaire](../guide-utilisateur.md)
