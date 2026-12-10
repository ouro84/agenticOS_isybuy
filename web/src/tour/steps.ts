// Tour guidé du premier lancement (#226) : les neuf arrêts (D520), dans l'ordre de la boucle.
//
// Chaque arrêt dit l'écran où il se joue, l'élément qu'il détoure (`data-tour` posé dans le composant de l'écran) et sa
// carte : une phrase d'iZy, sobre (majordome, flegme, jamais de veine GLaDOS : D525), puis le geste en clair. Quand
// l'élément manque sur ce poste (aucun sujet, pas d'agenda chez le fournisseur), la carte se centre et dit ce qui
// apparaîtra là (`absent`, D524).
//
// Ces textes vivent dans le code, à côté des écrans qu'ils décrivent (D529) : ce sont des textes d'interface fixes et
// ordonnés, pas des répliques tirées au sort sur un événement ; ADR-0008 (`persona.yaml`) vaut pour tout le reste.
// Espaces insécables ( ) avant « ; : ! ? » et dans les guillemets.
import { actionsPath, homePath, runsPath, subjectsPath } from '../routes.ts';

export interface TourStep {
  id: string;
  /** Écran de l'arrêt. */
  path: string;
  /** Valeur de `data-tour` de l'élément détouré ; null : carte centrée, sans détourage. */
  target: string | null;
  title: string;
  izy: string;
  geste: string;
  /** Ce que dit la carte quand l'élément manque. */
  absent?: string;
}

export const TOUR_STEPS: readonly TourStep[] = [
  {
    id: 'bienvenue',
    path: homePath(),
    target: null,
    title: 'Bienvenue au QG',
    izy: 'Je suis iZy. Je garde un œil sur vos agents pendant qu’ils travaillent, et je vous dis quand ils ont fini.',
    geste: 'Tout tient en une boucle : lancer une action, suivre le run, relire le compte rendu, décider. Huit arrêts suivent, deux minutes à peine.',
  },
  {
    id: 'onglets',
    path: homePath(),
    target: 'onglets',
    title: 'Quatre onglets',
    izy: 'Quatre pièces en tout : difficile de s’y perdre.',
    geste: 'Accueil pour ce qui vous attend, Lancer pour les actions, Runs pour tout ce qui a tourné, Sujets pour les dossiers suivis.',
    absent: 'La barre haute porte les quatre onglets : Accueil, Lancer, Runs et Sujets.',
  },
  {
    id: 'bloque',
    path: homePath(),
    target: 'bloque',
    title: 'Ce qui bloque',
    izy: 'Ce qui coince, je le range tout en haut, là où vous ne pourrez pas le manquer.',
    geste: 'Les problèmes du poste et leur réparation, les runs en panne et les décisions en attente s’affichent ici. Quand tout va bien, il ne reste qu’une ligne.',
    absent: 'Ici s’afficheront les problèmes du poste, les runs en panne et les décisions en attente.',
  },
  {
    id: 'relire',
    path: homePath(),
    target: 'relire',
    title: 'À relire',
    izy: 'Les comptes rendus finis vous attendent ici. Ils ne sont pas pressés, moi non plus.',
    geste: 'Le plus ancien d’abord. Ouvrir un CR le marque lu. Au-delà de trois jours d’attente, la ligne passe en retard.',
    absent: 'Les comptes rendus de vos runs arriveront ici, à relire.',
  },
  {
    id: 'agenda',
    path: homePath(),
    target: 'agenda',
    title: 'Agenda et Ensuite',
    izy: 'Votre journée, puis ce qui peut attendre.',
    geste: 'Les réunions du jour, avec le support quand une action le prépare. Dessous, les endroits où l’on attend votre réponse hors d’iZy OS.',
    absent: 'Ces blocs s’affichent quand un fournisseur lit votre agenda et vos attentes. Rien de tel sur ce poste pour l’instant.',
  },
  {
    id: 'lancer',
    path: actionsPath(),
    target: 'lancer',
    title: 'Lancer une action',
    izy: 'Le panneau de commandes. Vous choisissez, je m’occupe du reste.',
    geste: 'Chaque action ouvre sa fiche : paramètres, modèle, puis « Lancer ». La même fiche planifie l’action à heure fixe.',
    absent: 'Les actions de vos fournisseurs s’afficheront ici, dès qu’un fournisseur sera accepté.',
  },
  {
    id: 'runs',
    path: runsPath(),
    target: 'runs-filtres',
    title: 'Runs et « À décider »',
    izy: 'Tout ce qui a tourné, et ce qui attend votre accord.',
    geste: 'Les filtres trient la liste. « À décider » réunit ce qui attend votre geste. Dans la barre, l’onglet Runs compte les runs en cours et les décisions.',
    absent: 'La liste des runs s’affichera ici, avec ses filtres et la file « À décider ».',
  },
  {
    id: 'sujets',
    path: subjectsPath(),
    target: 'sujets',
    title: 'Sujets',
    izy: 'Pour suivre un dossier de bout en bout, de la demande à la livraison.',
    geste: 'Un sujet réunit ses runs, ses documents et ses étapes. « Nouveau sujet » en crée un.',
    absent: 'Vos sujets s’afficheront ici. « Nouveau sujet » en crée un.',
  },
  {
    id: 'commandes',
    path: homePath(),
    target: 'commandes',
    title: 'Ctrl K et mon menu',
    izy: 'Dernière chose : personne ne vous demande de tout retenir.',
    geste: 'Ctrl K trouve une action, un CR ou un réglage en quelques lettres. Mon menu règle le son, le thème et mon avatar. Ce tour s’y rejoue, comme dans la palette.',
    absent: 'Ctrl K ouvre la palette. Le menu d’iZy, dans la barre haute, règle le son, le thème et rejoue ce tour.',
  },
];

/** Sélecteur CSS de l'élément détouré ; null pour une carte centrée. */
export const tourTarget = (step: TourStep): string | null => (step.target ? `[data-tour="${step.target}"]` : null);

/** Proposition du tour dans la bulle de l'Accueil (D522). */
export const TOUR_PROPOSAL = 'Première visite\u00a0? Je vous fais faire le tour du QG\u00a0: neuf arrêts, deux minutes.';

/** Mot de la bulle quand la proposition ne reviendra plus : refus, troisième « Plus tard », tour fini ou passé (D522, D527). */
export const TOUR_NOTICE = 'Le tour reste à portée\u00a0: «\u00a0Tour guidé\u00a0» dans la palette (Ctrl K), ou dans mon menu.';
