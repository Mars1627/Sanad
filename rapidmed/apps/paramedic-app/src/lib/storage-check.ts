/**
 * The browser may clear the app's store when the tablet runs short of space, and
 * unsent entries would go with it (SAD A-3). At start the app asks the browser to
 * keep its store ("persistent storage") and checks how much space is left, so the
 * crew is warned before that can happen.
 */
export interface StorageHealth {
  /** The browser promised not to clear the store by itself. */
  persisted: boolean;
  /** Free space for this app in MB, when the browser says. */
  freeMb: number | null;
  /** A warning to show the crew, or null. */
  warning: string | null;
}

/** Warn below this much free space. One entry takes well under 1 KB. */
export const LOW_SPACE_MB = 20;

export async function checkStorage(storage: StorageManager | undefined = globalThis.navigator?.storage): Promise<StorageHealth> {
  if (!storage) return { persisted: false, freeMb: null, warning: 'This browser cannot keep entries safely. Use the tablet’s Chrome browser.' };
  let persisted = (await storage.persisted?.()) ?? false;
  if (!persisted) persisted = (await storage.persist?.().catch(() => false)) ?? false;
  const estimate = await storage.estimate?.().catch(() => undefined);
  const freeMb = estimate?.quota !== undefined ? Math.round((estimate.quota - (estimate.usage ?? 0)) / 1_048_576) : null;

  let warning: string | null = null;
  if (freeMb !== null && freeMb < LOW_SPACE_MB) warning = `The tablet is nearly full (${freeMb} MB left). New entries may not save.`;
  else if (!persisted) warning = 'Install the app (Add to Home screen) so the browser keeps unsent entries when space runs low.';
  return { persisted, freeMb, warning };
}
