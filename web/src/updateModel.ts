// Avis de mise à jour du dashboard (#225, ADR-0069) : forme de `GET /api/mise-a-jour`, pastille de la barre haute et
// lignes du panneau. Module sans JSX, chargé par `node --test`. Titres, résumés et migrations viennent des CHANGELOG
// distants : ce sont des données, affichées en texte, jamais en HTML (ADR-0015).
import { formatAgo } from './format.ts';
import type { PaletteCommand } from './palette.ts';

export type DepotEtat = 'a-jour' | 'disponible' | 'redemarrage' | 'en-avance' | 'sans-amont' | 'pas-un-clone' | 'illisible';
export type AvisEtat = 'coupe' | 'inconnu' | 'a-jour' | 'disponible' | 'redemarrage';

export interface UpdateDepot {
  nom: string;
  etat: DepotEtat;
  amont: string | null;
  commitInstalle: string | null;
  commitDistant: string | null;
  enRetard: number;
  enAvance: number;
  nbModifications: number;
  fetchErreur: string | null;
  /** `redemarrage` : `redemarrer` (le serveur sert l'ancien commit) ou `finir` (servi, procédure pas close). */
  attente: 'redemarrer' | 'finir' | null;
  entrees: { titre: string; resume: string }[];
  migrations: { titre: string; texte: string }[];
}

export interface UpdateView {
  etat: AvisEtat;
  migration: boolean;
  depots: UpdateDepot[];
  verifieLe: string | null;
  essaiLe: string | null;
  enCours: boolean;
  phrase: string;
}

export interface UpdatePill {
  /** `migration` : une rubrique « Migration » est annoncée, seul cas où la pastille prend l'accent d'alerte (D538). */
  tone: 'calme' | 'migration';
  label: string;
  /** Infobulle et nom accessible. */
  title: string;
}

/** Dépôts dont la mise à jour reste à faire (à tirer, ou tirée pas encore servie). */
export const pendingDepots = (view: UpdateView): UpdateDepot[] =>
  view.depots.filter((depot) => depot.etat === 'disponible' || depot.etat === 'redemarrage');

/** Mise à jour tirée que le serveur sert déjà, mais que la procédure n'a pas close (migrations, puis `redemarrer`). */
export function resteAFinir(view: UpdateView): boolean {
  const waiting = view.depots.filter((depot) => depot.etat === 'redemarrage');
  return view.etat === 'redemarrage' && waiting.length > 0 && waiting.every((depot) => depot.attente === 'finir');
}

/** Pastille de la barre haute, ou null : seules une mise à jour disponible et un redémarrage en attente l'allument (D537). */
export function pillOf(view: UpdateView | null): UpdatePill | null {
  if (view === null || (view.etat !== 'disponible' && view.etat !== 'redemarrage')) return null;
  const tone = view.migration ? 'migration' : 'calme';
  const suffix = view.migration ? ' ; migration annoncée' : '';
  if (view.etat === 'redemarrage') {
    return resteAFinir(view)
      ? { tone, label: 'À finir', title: `Mise à jour servie, pas terminée${suffix}` }
      : { tone, label: 'Redémarrage', title: `Mise à jour tirée, redémarrage en attente${suffix}` };
  }
  const names = view.depots.filter((depot) => depot.etat === 'disponible').map((depot) => depot.nom).join(', ');
  return { tone, label: 'Mise à jour', title: `Mise à jour disponible : ${names}${suffix}` };
}

const TITLES: Record<AvisEtat, string> = {
  disponible: 'Mise à jour disponible',
  redemarrage: 'Redémarrage en attente',
  'a-jour': 'Tout est à jour',
  inconnu: 'Pas encore vérifié',
  coupe: 'Avis de mise à jour coupé',
};

export const panelTitle = (view: UpdateView): string => (resteAFinir(view) ? 'Mise à jour à finir' : TITLES[view.etat]);

export const shortSha = (commit: string | null): string => (commit === null ? '—' : commit.slice(0, 7));

const HEADLINES: Record<Exclude<DepotEtat, 'disponible'>, string> = {
  'a-jour': 'À jour',
  redemarrage: 'Tirée, pas encore servie',
  'en-avance': 'En avance sur l’amont',
  'sans-amont': 'Branche sans amont',
  'pas-un-clone': 'Pas un clone git',
  illisible: 'Dépôt illisible',
};

export function depotHeadline(depot: UpdateDepot): string {
  if (depot.etat === 'redemarrage' && depot.attente === 'finir') return 'Servie, pas terminée';
  if (depot.etat !== 'disponible') return HEADLINES[depot.etat];
  return `${depot.enRetard} commit${depot.enRetard > 1 ? 's' : ''} à tirer`;
}

/** Phrases sous la tête d'un dépôt : ce que la procédure fera, ou pourquoi il n'y a pas d'avis. */
export function depotDetail(depot: UpdateDepot): string[] {
  const lines: string[] = [];
  if (depot.etat === 'disponible' && depot.nbModifications > 0) {
    lines.push(`${depot.nbModifications} modification${depot.nbModifications > 1 ? 's' : ''} locale${depot.nbModifications > 1 ? 's' : ''} : la procédure s’arrêtera pour demander quoi en faire.`);
  }
  if (depot.etat === 'redemarrage') {
    lines.push(depot.attente === 'finir'
      ? 'Le serveur sert la nouvelle version, mais la procédure n’a pas fini : elle reprend les migrations, puis le redémarrage la clôt.'
      : 'La procédure de mise à jour finit les migrations, puis redémarre le serveur.');
  }
  if (depot.etat === 'en-avance') lines.push('Des commits locaux que l’amont n’a pas (dossier de développement) : pas d’avis.');
  if (depot.etat === 'sans-amont') lines.push('La branche ne suit aucune branche distante : rien à comparer.');
  if (depot.etat === 'pas-un-clone') lines.push('Ce dossier n’est pas un clone git : la mise à jour ne le voit pas.');
  if (depot.etat === 'illisible') lines.push('Une commande git a échoué : rien ne se juge sur ce dépôt.');
  if (depot.fetchErreur !== null && depot.etat !== 'sans-amont') lines.push(`Dernier essai en échec : ${depot.fetchErreur}`);
  return lines;
}

/** Date de la dernière vérification réussie (FETCH_HEAD d'iZy OS, D535). */
export function checkedLine(view: UpdateView, now: number = Date.now()): string {
  if (view.enCours) return 'Vérification en cours…';
  if (view.verifieLe === null) return 'Jamais vérifié';
  return `Vérifié ${formatAgo(view.verifieLe, now)}`;
}

/** « Vérifier les mises à jour » (D536) : ouvre le panneau et lance une vérification. */
export function updateCommand(run: () => void): PaletteCommand {
  return {
    id: 'cmd:mise-a-jour',
    label: 'Vérifier les mises à jour',
    meta: 'iZy OS et ses fournisseurs, par git fetch',
    keywords: 'mise a jour version nouveaute changelog journal fetch git installer mettre',
    current: false,
    run,
  };
}
