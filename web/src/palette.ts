// État d'ouverture de la palette Ctrl+K : un petit magasin de module, pour que le bouton de l'en-tête
// et le raccourci clavier pilotent la même palette sans passer par un contexte.
import { useSyncExternalStore } from 'react';
import { EMPTY_FILTERS, periodPatch, toSearch } from './filters.ts';
import { AVATAR_IDS, AVATAR_NAMES, AVATAR_TRAITS } from './izy/avatar.ts';
import type { AvatarId } from './izy/avatar.ts';
import { BUBBLE_LEVELS } from './prefs.ts';
import type { BubbleLevel, Prefs } from './prefs.ts';
import { decidePath } from './decideModel.ts';
import { actionsPath, homePath, qualityPath, runPath, runsPath, subjectsPath } from './routes.ts';
import { providerLabel } from './provider.ts';
import { normalizeText } from './text.ts';
import { updateCommand } from './updateModel.ts';
import type { ActionSummary as ActionView } from './api.ts';

let opened = false;
/** Élément qui avait le focus à l'ouverture : Radix n'a pas de déclencheur à qui le rendre, on le garde ici. */
let origin: HTMLElement | null = null;
const listeners = new Set<() => void>();

function set(next: boolean): void {
  if (opened === next) return;
  if (next) origin = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  opened = next;
  for (const listener of listeners) listener();
}

export const openPalette = (): void => set(true);
export const closePalette = (): void => set(false);
export const togglePalette = (): void => set(!opened);

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Rend le focus à l'élément d'origine s'il est toujours dans la page. */
export function restoreOriginFocus(): void {
  if (origin?.isConnected) origin.focus({ preventScroll: true });
  origin = null;
}

export const usePaletteOpen = (): boolean => useSyncExternalStore(subscribe, () => opened, () => false);

/** Libellé du raccourci selon la plateforme : « Ctrl K » ou « ⌘K ». */
export function shortcutHint(): { keys: string[]; label: string } {
  const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent);
  return mac ? { keys: ['⌘', 'K'], label: 'Cmd+K' } : { keys: ['Ctrl', 'K'], label: 'Ctrl+K' };
}

// ---------- Commandes de préférences (M4, lot F) ----------
// Le groupe « Réglages » de la palette : son, tenue de Noël, bulles et avatar d'iZy, thème. Les libellés reflètent l'état courant des préférences ;
// choisir une commande change `prefs` (setSound, setBubbles), la palette se ferme ensuite comme pour toute commande.

export interface PaletteCommand {
  id: string;
  label: string;
  /** Texte de la deuxième ligne. */
  meta: string;
  /** Mots qui retrouvent la commande à la recherche, en plus de son libellé. */
  keywords: string;
  /** Réglage actuellement en vigueur (niveau de bulles choisi) : la palette le marque. */
  current: boolean;
  run: () => void;
}

const BUBBLE_META: Record<BubbleLevel, string> = {
  toutes: 'Afficher toutes les bulles',
  importantes: 'Seulement les bulles importantes',
  aucune: 'Ne plus afficher de bulle',
};

/** Les commandes de préférences pour l'état `prefs` donné (pur : testable sans navigateur). */
export interface ThemeState {
  /** Thème forcé, ou null quand la page suit le système. */
  choice: 'light' | 'dark' | null;
  /** Thème effectif. */
  scheme: 'light' | 'dark';
  setTheme: (choice: 'light' | 'dark' | null) => void;
}

const SCHEME_NAME = { light: 'clair', dark: 'sombre' } as const;

/** Commandes de thème : basculer vers l'autre thème, et revenir au système quand un thème est forcé. */
function themeCommands(theme: ThemeState): PaletteCommand[] {
  const other = theme.scheme === 'dark' ? 'light' : 'dark';
  const list: PaletteCommand[] = [
    {
      id: 'cmd:theme',
      label: `Passer au thème ${SCHEME_NAME[other]}`,
      meta: theme.choice ? `Thème choisi : ${SCHEME_NAME[theme.scheme]}` : `Thème du système : ${SCHEME_NAME[theme.scheme]}`,
      keywords: 'theme clair sombre nuit jour couleurs apparence reglages preferences',
      current: false,
      run: () => theme.setTheme(other),
    },
  ];
  if (theme.choice) {
    list.push({
      id: 'cmd:theme:systeme',
      label: 'Thème : suivre le système',
      meta: 'Clair ou sombre selon Windows',
      keywords: 'theme systeme windows automatique clair sombre reglages preferences',
      current: false,
      run: () => theme.setTheme(null),
    });
  }
  return list;
}

/** « Tenue de Noël » (#82, ADR-0035) : une seule commande pour le bonnet, la guirlande, la neige et les répliques de saison. */
function seasonCommand(prefs: Prefs, setSeason: (saison: boolean) => void): PaletteCommand {
  const active = prefs.saison;
  return {
    id: 'cmd:saison',
    label: active ? 'Ranger la tenue de Noël' : 'Mettre la tenue de Noël',
    meta: active ? 'iZy porte sa tenue de Noël · jusqu’au 31 décembre' : 'La tenue de Noël est rangée',
    keywords: 'noel bonnet neige saison tenue fetes',
    current: false,
    run: () => setSeason(!active),
  };
}

/** Avatars d'iZy (#83, ADR-0049, D264 et D269) : une commande par avatar ; l'avatar en vigueur porte l'étiquette « Actuel ». */
function avatarCommands(prefs: Prefs, setAvatar: (avatar: AvatarId) => void): PaletteCommand[] {
  return AVATAR_IDS.map((id) => ({
    id: `cmd:avatar:${id}`,
    label: `Avatar d’iZy : ${AVATAR_NAMES[id]}`,
    meta: prefs.avatar === id ? `iZy a les traits ${AVATAR_TRAITS[id]}` : `iZy prend les traits ${AVATAR_TRAITS[id]}`,
    keywords: `avatar apparence izy reglages preferences ${id}`,
    current: prefs.avatar === id,
    run: () => setAvatar(id),
  }));
}

/** « Tour guidé » (#226, D522) : rejoue le tour du premier lancement, qu'il ait été vu, passé ou refusé. */
function tourCommand(startTour: () => void): PaletteCommand {
  return {
    id: 'cmd:tour',
    label: 'Tour guidé',
    meta: 'Les écrans d’iZy OS en neuf arrêts',
    keywords: 'tour guide visite aide decouvrir premiers pas presentation ecrans',
    current: false,
    run: startTour,
  };
}

/** `inSeason` (défaut faux) : la commande « Tenue de Noël » n'existe qu'en décembre, date simulée comprise. */
export function buildCommands(
  prefs: Prefs,
  actions: {
    setSound: (actif: boolean) => void;
    setBubbles: (level: BubbleLevel) => void;
    setSeason: (saison: boolean) => void;
    setAvatar: (avatar: AvatarId) => void;
    /** Lance le tour guidé (#226, D522) ; absent : pas de commande « Tour guidé ». */
    startTour?: () => void;
    /** Ouvre l'avis de mise à jour et lance une vérification (#225, D536) ; absent : pas de commande. */
    checkUpdates?: () => void;
  },
  theme?: ThemeState,
  inSeason = false,
): PaletteCommand[] {
  const sound = prefs.son.actif;
  return [
    {
      id: 'cmd:son',
      label: sound ? 'Couper le son de fin de run' : 'Activer le son de fin de run',
      meta: sound ? 'Le son de fin de run est actif' : 'Le son de fin de run est coupé',
      keywords: 'son sonnerie audio muet silence reglages preferences',
      current: false,
      run: () => actions.setSound(!sound),
    },
    ...(actions.startTour ? [tourCommand(actions.startTour)] : []),
    ...(actions.checkUpdates ? [updateCommand(actions.checkUpdates)] : []),
    ...(inSeason ? [seasonCommand(prefs, actions.setSeason)] : []),
    ...BUBBLE_LEVELS.map(
      (level): PaletteCommand => ({
        id: `cmd:bulles:${level}`,
        label: `Bulles d’iZy : ${level}`,
        meta: BUBBLE_META[level],
        keywords: 'bulles bulle izy messages reglages preferences',
        current: prefs.bulles === level,
        run: () => actions.setBubbles(level),
      }),
    ),
    ...avatarCommands(prefs, actions.setAvatar),
    ...(theme ? themeCommands(theme) : []),
  ];
}

/** Même règle que le groupe « Lancer » : chaque mot tapé doit se trouver dans le libellé ou les mots-clés, sans accents ni casse. */
export function matchCommands<T extends { label: string; keywords: string }>(commands: T[], query: string): T[] {
  const terms = normalizeText(query).split(/\s+/).filter(Boolean);
  if (terms.length === 0) return commands;
  return commands.filter((command) => {
    const haystack = normalizeText(`${command.label} ${command.keywords}`);
    return terms.every((term) => haystack.includes(term));
  });
}

// ---------- Groupe « Lancer » : description des actions (#79, ADR-0034 §2 et §5) ----------

/**
 * Description d'une action, en texte brut, ou null : absente d'un ancien serveur, nulle, vide ou non textuelle.
 * Jamais interprétée (ni Markdown, ni HTML, ni lien) : la palette l'écrit comme nœud texte.
 */
export function actionDescription(action: ActionView): string | null {
  const text = typeof action.description === 'string' ? action.description.trim() : '';
  return text === '' ? null : text;
}

/**
 * Le groupe « Lancer » se filtre ici : chaque mot tapé doit se trouver dans le libellé, l'id, le fournisseur
 * ou la description, sans accents ni casse.
 */
export function matchActions<A extends ActionView>(actions: readonly A[], query: string): A[] {
  const terms = normalizeText(query).split(/\s+/).filter(Boolean);
  if (terms.length === 0) return [...actions];
  return actions.filter((action) => {
    const haystack = normalizeText(
      `${action.label} ${action.id} ${action.provider} ${providerLabel(action.provider)} ${actionDescription(action) ?? ''}`,
    );
    return terms.every((term) => haystack.includes(term));
  });
}

// ---------- Groupe « Runs » : raccourcis vers la liste des runs déjà filtrée (#79, ADR-0034 §5 ; ex-« Historique », ADR-0059) ----------

export interface HistoryShortcut {
  /** Valeur cmdk de la ligne, `history:…` : ne heurte aucune autre ligne de la palette. */
  id: string;
  label: string;
  /** Texte de la deuxième ligne. */
  meta: string;
  /** Mots qui retrouvent le raccourci à la recherche, en plus de son libellé. */
  keywords: string;
  /** Query string de `/runs` (sans « ? »), écrite par `toSearch` : la page la relit par `parseFilters`. */
  search: string;
}

/**
 * Les raccourcis de la liste des runs. `now` fixe la borne de « 7 derniers jours » : la palette le lit à son ouverture
 * (le contenu est monté à l'ouverture seulement), le test le passe en paramètre.
 */
export function historyShortcuts(now: Date): HistoryShortcut[] {
  const word = 'runs historique comptes rendus filtre';
  return [
    {
      id: 'history:pannes-7j',
      label: 'Pannes des 7 derniers jours',
      meta: 'Runs · échecs, délais dépassés, arrêts, pannes',
      keywords: `${word} pannes panne echec echecs erreur erreurs timeout arret semaine 7 jours`,
      search: toSearch({ ...EMPTY_FILTERS, groups: ['pannes'], ...periodPatch('7d', now) }),
    },
    {
      id: 'history:non-lus',
      label: 'CR non lus',
      meta: 'Runs · comptes rendus pas encore ouverts',
      keywords: `${word} non lus lu ouverts nouveaux`,
      search: toSearch({ ...EMPTY_FILTERS, unread: true }),
    },
    {
      id: 'history:en-cours',
      label: 'En cours',
      meta: 'Runs · runs en cours ou en file',
      keywords: `${word} en cours file attente actifs`,
      search: toSearch({ ...EMPTY_FILTERS, groups: ['en-cours'] }),
    },
  ];
}

// ---------- Création d'un sujet (#38, ADR-0037) ----------
// Le dialogue « Nouveau sujet » est monté une fois (App) ; le bouton de `/sujets` et la palette l'ouvrent par ce magasin,
// comme la palette elle-même.

let createOpened = false;
const createListeners = new Set<() => void>();

/** Élément à qui rendre le focus à la fermeture : le bouton de `/sujets`, ou l'origine de la palette quand elle a ouvert le dialogue. */
let createOpener: HTMLElement | null = null;

function setCreate(next: boolean): void {
  if (createOpened === next) return;
  if (next) {
    const active = document.activeElement;
    createOpener = origin?.isConnected ? origin : active instanceof HTMLElement && active !== document.body ? active : null;
    origin = null;
  }
  createOpened = next;
  for (const listener of createListeners) listener();
}

/** Fermeture sans création : le focus revient à l'élément qui a ouvert le dialogue, s'il est toujours dans la page (Radix n'a pas de déclencheur). */
export function restoreCreateOpener(): void {
  if (createOpener?.isConnected) createOpener.focus({ preventScroll: true });
  createOpener = null;
}

export const openCreateSubject = (): void => setCreate(true);
export const setCreateSubjectOpen = (open: boolean): void => setCreate(open);

function subscribeCreate(listener: () => void): () => void {
  createListeners.add(listener);
  return () => createListeners.delete(listener);
}

export const useCreateSubjectOpen = (): boolean => useSyncExternalStore(subscribeCreate, () => createOpened, () => false);

export interface SubjectCommand {
  id: 'cmd:subject:create' | 'cmd:subject:propose';
  kind: 'create' | 'propose';
  label: string;
  /** Texte de la deuxième ligne. */
  meta: string;
  keywords: string;
}

/** Le sujet dont la page est ouverte, tel que la palette le connaît : son titre et l'état de son panneau Notion. */
export interface PaletteSubject {
  id: string;
  title: string;
  /** `notionLink.kind` du serveur ; absent d'un serveur plus ancien que le front. */
  linkKind: string | undefined;
}

/**
 * Commandes de sujet : « Créer un sujet » partout, « Proposer dans Notion : <titre> » sur la page d'un sujet proposable
 * (état `proposable` : actif, sans lien Notion, aucun run en cours ni proposition à décider).
 */
export function subjectCommands(subject: PaletteSubject | null): SubjectCommand[] {
  const commands: SubjectCommand[] = [
    {
      id: 'cmd:subject:create',
      kind: 'create',
      label: 'Créer un sujet',
      meta: 'Un titre, un parcours ; il reste local tant qu’il n’est pas proposé dans Notion',
      keywords: 'creer nouveau nouvelle sujet ajouter dossier travail',
    },
  ];
  if (subject && subject.linkKind === 'proposable') {
    commands.push({
      id: 'cmd:subject:propose',
      kind: 'propose',
      label: `Proposer dans Notion : ${subject.title}`,
      meta: 'Lance un run en lecture seule ; rien n’est écrit avant votre décision',
      keywords: 'proposer notion roadmap item pousser sujet creer todo',
    });
  }
  return commands;
}

// ---------- Groupe « Écran » : les quatre onglets, « À décider » et le run en cours (#41, ADR-0038, ADR-0059) ----------

export interface DecideCommand {
  id: 'cmd:decide' | 'cmd:live' | `cmd:screen:${string}`;
  label: string;
  /** Texte de la deuxième ligne : le compte de la file. */
  meta: string;
  keywords: string;
  /** Route de l'écran ; nulle quand il n'y a rien à ouvrir (aucun run en cours). */
  path: string | null;
}

/**
 * Les quatre onglets de la barre haute (ADR-0059), pour y aller au clavier : Accueil, Lancer, Runs, Sujets. Le libellé est
 * celui de l'onglet, la deuxième ligne dit ce qu'on y trouve.
 */
export function screenCommands(): DecideCommand[] {
  return [
    { id: 'cmd:screen:accueil', label: 'Accueil', meta: 'Ce qui bloque, en cours, à relire, sujets récents', keywords: 'accueil aujourd hui dashboard tableau de bord maison', path: homePath() },
    { id: 'cmd:screen:lancer', label: 'Lancer', meta: 'La liste des actions à lancer', keywords: 'lancer actions liste catalogue', path: actionsPath() },
    { id: 'cmd:screen:runs', label: 'Runs', meta: 'Tous les runs, en cours épinglés en tête', keywords: 'runs historique liste comptes rendus cr', path: runsPath() },
    { id: 'cmd:screen:sujets', label: 'Sujets', meta: 'Les sujets suivis, actifs en tête', keywords: 'sujets dossiers parcours', path: subjectsPath() },
  ];
}

/** Entrée « À décider » : ouvre la file des décisions. `total` nul tant que la file n'a pas répondu. */
export function decideCommand(total: number | null): DecideCommand {
  const meta =
    total === null
      ? 'La file des éléments qui attendent votre décision'
      : total === 0
        ? 'Rien à décider, la file est vide'
        : `${total} élément${total > 1 ? 's' : ''} dans la file · questions, propositions, révisions, recettes, brouillons`;
  return {
    id: 'cmd:decide',
    label: 'À décider',
    meta,
    keywords: 'a decider file decision decisions attente questions propositions revisions recettes brouillons valider repondre',
    path: decidePath(),
  };
}

/**
 * Entrée « Run en cours » : ouvre le run qui tourne, étape par étape (l'onglet « Run en direct » a quitté la barre, ADR-0059).
 * `runId` nul : aucun run ne tourne, la ligne le dit et n'ouvre rien.
 */
export function liveCommand(runId: string | null): DecideCommand {
  return {
    id: 'cmd:live',
    label: 'Run en cours',
    meta: runId === null ? 'Aucun run ne tourne pour l’instant' : 'Ouvre le run en cours, étape par étape',
    keywords: 'run direct en cours live suivre agent',
    path: runId === null ? null : runPath(runId),
  };
}

// ---------- Écran « Qualité » (#42, lot 10) ----------

export interface QualityCommand {
  id: string;
  label: string;
  meta: string;
  keywords: string;
  path: string;
}

/** Entrée « Qualité » du groupe Écran : l'écran des décisions mesurées par action. */
export function qualityCommand(): QualityCommand {
  return {
    id: 'cmd:quality',
    label: 'Qualité',
    meta: 'Vos décisions par action : tel quel, retouché, rejeté, et si ça s’améliore',
    keywords: 'qualite mesure actions decisions tel quel retouche rejete taux tendance jauges',
    path: qualityPath(),
  };
}

/**
 * « Qualité · <action> » : proposée quand la saisie porte un mot qui commence « qualité » (au moins « qua ») et au moins un
 * autre mot, tous les autres mots se trouvant dans le libellé, l'id ou le fournisseur de l'action. Ouvre l'écran avec l'action dépliée.
 */
export function qualityActionCommands(actions: readonly ActionView[], query: string): QualityCommand[] {
  const terms = normalizeText(query).split(/\s+/).filter(Boolean);
  const at = terms.findIndex((term) => term.length >= 3 && 'qualite'.startsWith(term));
  if (at < 0) return [];
  const rest = terms.filter((_, i) => i !== at);
  if (rest.length === 0) return [];
  return actions
    .filter((action) => {
      const haystack = normalizeText(`${action.label} ${action.id} ${providerLabel(action.provider)}`);
      return rest.every((term) => haystack.includes(term));
    })
    .map((action) => ({
      id: `cmd:quality:${action.id}`,
      label: `Qualité · ${action.label}`,
      meta: 'Ouvre l’écran Qualité sur cette action, dépliée',
      keywords: `qualite ${action.id}`,
      path: qualityPath(action.id),
    }));
}
