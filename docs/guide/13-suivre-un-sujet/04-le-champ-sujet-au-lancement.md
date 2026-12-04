# Le champ « Sujet » au lancement

Choisir un sujet préremplit les paramètres de l'action quand elle est une étape de son parcours : le formulaire dit « Prérempli depuis l'étape … », et je peux corriger chaque valeur avant de lancer. Un paramètre que le manifeste de l'action rattache à la clé Jira (`from_subject: jira`, par exemple la clé ou la campagne) est prérempli aussi, même hors parcours : le formulaire dit « Prérempli depuis la clé Jira du sujet » et la valeur reste modifiable. Un sujet sans ticket ne préremplit rien. Si l'action n'appartient pas au parcours du sujet et n'a pas de tel paramètre, le champ dit que rien n'est prérempli, et le run est rattaché quand même. Rien ne part sans « Lancer » : les valeurs tirées du sujet repassent les mêmes contrôles qu'une saisie. Si le sujet est modifié à la main pendant que le formulaire est ouvert (titre, clé Jira), les valeurs proposées suivent, sauf celles que j'ai corrigées. Si le sujet choisi est clos ou retiré entre-temps, le champ se vide, une note dit « le sujet … n'est plus actif », et le run part sans rattachement.

---
[Sommaire](../../guide-utilisateur.md)
