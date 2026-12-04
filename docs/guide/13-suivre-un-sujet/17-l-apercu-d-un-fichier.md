# L'aperçu d'un fichier

Un clic sur le nom d'un `.md`, `.txt` ou `.json` ouvre l'aperçu à droite de la page. C'est un panneau de 680 px qui ne couvre pas la page : je peux continuer à lire ou à cliquer à gauche. Sous 820 px de large, il prend tout l'écran. En haut : le nom, le dossier, le run (statut et date, avec un lien), l'étape, et « 3 versions, celle-ci est la dernière » s'il y en a plusieurs. Les deux mêmes gestes sont juste en dessous.

- **Markdown** : rendu comme un compte rendu, sans HTML brut : une balise écrite dans le fichier ne s'affiche pas. Une image ne se charge jamais ; son texte alternatif apparaît entre crochets, par exemple `[schéma]`. Un lien relatif (`./autre.md`) s'affiche en texte et ne navigue pas dans iZy OS ; un lien `http` ou `https` s'ouvre dans un nouvel onglet ; un lien `javascript:` est neutralisé. Le titre principal est plus grand que les sous-titres, dans l'aperçu seulement.
- **Texte** : affiché tel quel, en police à chasse fixe.
- **JSON** : réindenté sur deux espaces s'il est valide ; sinon affiché tel quel. Jamais exécuté.

Échap, ou le bouton « Fermer », referme le panneau et rend le focus au nom du fichier. Le pied de l'aperçu dit : « Aperçu en lecture seule : le fichier sur le disque fait foi. »

L'aperçu ne va pas au-delà de 1 Mo (1 048 576 octets). Au-delà, ou pour un texte qui n'est pas de l'UTF-8 (un octet nul compris), il dit : « Ce fichier n'est pas un texte lisible : l'ouvrir dans l'application. » ; un fichier retiré ou refusé donne sa raison, comme sur la ligne.

---
[Sommaire](../../guide-utilisateur.md)
