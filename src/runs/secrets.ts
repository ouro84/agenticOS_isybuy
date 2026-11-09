// Masquage des secrets reconnaissables dans un texte affiché (étapes du panneau « En direct », cause d'un run).
// Partagé par le serveur (steps.ts) et le worker (cause lue sur stderr) : aucune dépendance vers src/server.

const MASK = '••••';

const QUOTED_OR_WORD = String.raw`(?:"[^"]*"|'[^']*'|\S+)`;

/** Motifs de secrets reconnaissables : le panneau peut s'afficher en partage d'écran. */
const SECRET_PATTERNS: Array<[RegExp, string]> = [
  [/(\bAuthorization\s*:\s*)(?:(?:Bearer|Basic|Token)\s+)?[^\s"']+/gi, `$1${MASK}`],
  [/(\bBearer\s+)[^\s"']+/gi, `$1${MASK}`],
  // Quantificateurs bornés : un motif non borné devient quadratique sur un long « x-x-x-… » (ReDoS).
  [new RegExp(String.raw`((?<![\w-])[\w-]{0,40}?(?:token|password|passwd|pwd|secret|api[_-]?key|client_secret)["']?\s*[=:]\s*)${QUOTED_OR_WORD}`, 'gi'), `$1${MASK}`],
  [new RegExp(String.raw`(-Password\s+)${QUOTED_OR_WORD}`, 'gi'), `$1${MASK}`],
  [new RegExp(String.raw`(ConvertTo-SecureString\s+(?:-String\s+)?)${QUOTED_OR_WORD}`, 'gi'), `$1${MASK}`],
  [/(\b[a-z][a-z0-9+.-]{0,30}:\/\/)[^\s/@:]+:[^\s/@]+@/gi, `$1${MASK}@`],
  // Jeton seul avant l'arobase : https://ghp_x@host
  [/(\b[a-z][a-z0-9+.-]{0,30}:\/\/)[^\s/@:]+@/gi, `$1${MASK}@`],
  // curl -u user:pass, curl --user user:pass
  [new RegExp(String.raw`((?<!\S)(?:-u|--user)\s+)(?:"[^"]*"|'[^']*'|[^\s:"']+:\S*)`, 'g'), `$1${MASK}`],
  // --token X, --password X (valeur séparée par une espace ; `--token=X` est déjà couvert plus haut)
  [new RegExp(String.raw`((?<!\S)--[\w-]{0,40}?(?:token|password|passwd|pwd|secret|api[_-]?key|client[_-]secret)\s+)(?!-)${QUOTED_OR_WORD}`, 'gi'), `$1${MASK}`],
  // mysql -pMotDePasse (collé, sans espace)
  [/(\bmysql\w*\s(?:[^\n]{0,200}?\s)?-p)(?!\s)\S+/g, `$1${MASK}`],
];

/** Fenêtre de texte réellement masquée : 4 × la limite de troncature du champ affiché. */
const MASK_WINDOW_FACTOR = 4;

/** Retire une éventuelle moitié de paire de substitution laissée par un découpage en unités UTF-16. */
function dropLoneSurrogate(text: string, atEnd: boolean): string {
  if (text.length === 0) return text;
  if (atEnd) {
    const last = text.charCodeAt(text.length - 1);
    return last >= 0xd800 && last <= 0xdbff ? text.slice(0, -1) : text;
  }
  const first = text.charCodeAt(0);
  return first >= 0xdc00 && first <= 0xdfff ? text.slice(1) : text;
}

/**
 * Masque les secrets reconnaissables. Avec `max` (limite de troncature du champ affiché), seul un préfixe
 * borné (4 × max) est examiné : le reste sera de toute façon tronqué, et le coût reste borné quelle que soit
 * la taille du texte. Avec `fromEnd`, c'est le suffixe qui est examiné (affichage tronqué par le début).
 */
export function maskSecrets(text: string, max?: number, fromEnd = false): string {
  let masked = text;
  if (max !== undefined) {
    const window = max * MASK_WINDOW_FACTOR;
    if (masked.length > window) {
      masked = fromEnd ? dropLoneSurrogate(masked.slice(masked.length - window), false) : dropLoneSurrogate(masked.slice(0, window), true);
    }
  }
  for (const [pattern, replacement] of SECRET_PATTERNS) masked = masked.replace(pattern, replacement);
  return masked;
}
