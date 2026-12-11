/** Small typed wrappers around localStorage. */

export const KEYS = {
  config: 'labplanner.config',
  draft: 'labplanner.draft',
  activeScenario: 'labplanner.activeScenario',
  itemsView: 'labplanner.itemsView',
} as const;

export function readJSON<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function writeJSON(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function remove(key: string) {
  try {
    localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}
