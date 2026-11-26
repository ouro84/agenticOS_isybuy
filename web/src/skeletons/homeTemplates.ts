// Gabarits de l'accueil, de la boîte et de la to-do (#78, lot 4). Pour chaque gabarit, les classes de mise en page de
// l'application qu'il réutilise : test/skeleton-templates-home.test.ts vérifie qu'elles existent encore dans les
// feuilles de style (un gabarit qui dérive de la vraie page ferait sauter l'écran à l'arrivée des données).

export interface HomeTemplate {
  classes: string[];
}

export const HOME_TEMPLATES = {
  /** Corps de « À relire » : jauge, urgence, propositions, groupes de lignes, pied. */
  inbox: {
    classes: ['loot', 'urgency', 'props', 'ingroup', 'ingroup__head', 'ingroup__rows', 'inrow', 'inrow__main', 'inrow__label', 'inrow__meta', 'inrow__age', 'inrow__read', 'num', 'zone-foot', 'zone-foot__note'],
  },
  /** Bande « Sujets récents » de l'accueil : tête, quatre tuiles, pied. */
  subjectsBand: {
    classes: ['sj-band', 'sj-band__head', 'sj-band__lede', 'sj-band__list', 'sj-band__go', 'sj-band__count', 'sj-tile', 'sj-tile__top', 'sj-tile__title', 'sj-tile__last', 'sj-tile__step', 'sj-tile__next', 'sj-tile__k', 'num'],
  },
  /** Bande « To-do Notion » de l'accueil. */
  todoStrip: {
    classes: ['td-strip', 'td-strip__head', 'td-strip__count', 'td-strip__now', 'td-strip__item', 'td-strip__others-li', 'td-strip__others', 'td-strip__go', 'td-state', 'td-nstat', 'num'],
  },
  /** Section « À faire dans Notion » de /sujets : bandeau d'état et trois couloirs. */
  todoBand: {
    classes: [
      'td-b',
      'td-b__band',
      'td-b__head',
      'td-b__lede',
      'td-b__split',
      'td-b__splitbar',
      'td-b__splitlegend',
      'td-b__read',
      'td-b__read-k',
      'td-b__read-v',
      'td-b__read-s',
      'td-b__go',
      'td-b__lanes',
      'td-b__lane',
      'td-b__cards',
      'td-b__card',
      'td-b__ctitle',
      'td-b__cmeta',
      'td-b__cfoot',
      'zone-head',
      'zone-head__title',
      'zone-head__count',
      'zone-head__unit',
      'num',
    ],
  },
} satisfies Record<string, HomeTemplate>;

// Zone facultative (D173) : la to-do n'existe que si une action du registre la fournit, et le client ne le sait qu'à la
// première réponse. Un squelette posé à chaque premier chargement apparaîtrait puis disparaîtrait quand la zone est
// absente. On retient donc, pour la session de l'onglet, ce que la dernière lecture a montré : squelette seulement si
// la zone était là, sinon rien (elle arrive d'un coup).

const ZONE_PREFIX = 'agenticos.zone.';
type ZoneStore = Pick<Storage, 'getItem' | 'setItem'>;

function sessionStore(): ZoneStore | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage;
  } catch {
    return null;
  }
}

/** Vrai si la dernière lecture de cette session a montré la zone. Inconnu ou stockage bloqué : faux. */
export function zoneWasPresent(zone: string, store: ZoneStore | null = sessionStore()): boolean {
  try {
    return store?.getItem(ZONE_PREFIX + zone) === '1';
  } catch {
    return false;
  }
}

export function rememberZone(zone: string, present: boolean, store: ZoneStore | null = sessionStore()): void {
  try {
    store?.setItem(ZONE_PREFIX + zone, present ? '1' : '0');
  } catch {
    // Stockage bloqué (fenêtre privée, données effacées) : l'écran marche sans mémoire.
  }
}
