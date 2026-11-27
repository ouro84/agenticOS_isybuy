// Registre des enregistrements de brouillon (#30) : « Envoyer à… » doit partir avec le brouillon réellement enregistré, or la
// saisie des réponses (QuestionsPanel) l'écrit 800 ms après la dernière frappe. Elle s'enregistre ici par run ; l'envoi
// demande d'abord `flushDraft`.

const entries = new Map<string, () => Promise<boolean>>();

/** Enregistre la fonction d'enregistrement du brouillon d'un run ; rend le désenregistrement (sans effet si une autre l'a remplacée). */
export function registerDraftFlush(runId: string, fn: () => Promise<boolean>): () => void {
  entries.set(runId, fn);
  return () => {
    if (entries.get(runId) === fn) entries.delete(runId);
  };
}

/**
 * Écrit le brouillon du run puis relit le détail du run. L'enregistrement du brouillon n'émet aucun événement : sans relecture,
 * l'aperçu « avec brouillon » et le récapitulatif de « Envoyer à… » restent ceux du dernier chargement de la page. La relecture
 * a lieu même si l'écriture échoue (le détail dit alors ce qui est réellement enregistré). Rend le résultat de l'écriture.
 */
export async function flushThenReload(runId: string, reload: () => void): Promise<boolean> {
  const ok = await flushDraft(runId);
  reload();
  return ok;
}

/** Enregistre le brouillon du run : true s'il est à jour (ou sans saisie enregistrée), false si l'enregistrement a échoué. */
export async function flushDraft(runId: string): Promise<boolean> {
  const fn = entries.get(runId);
  if (fn === undefined) return true;
  try {
    return await fn();
  } catch {
    return false;
  }
}
