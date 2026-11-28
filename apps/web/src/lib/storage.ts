/**
 * localStorage / sessionStorage that never throws (private mode, blocked
 * storage). Only for conveniences such as the theme or the last workspace.
 */
function safe(kind: 'local' | 'session') {
  const store = () => (kind === 'local' ? window.localStorage : window.sessionStorage);
  return {
    get(key: string): string | null {
      try {
        return store().getItem(key);
      } catch {
        return null;
      }
    },
    set(key: string, value: string): void {
      try {
        store().setItem(key, value);
      } catch {
        // ignore
      }
    },
    remove(key: string): void {
      try {
        store().removeItem(key);
      } catch {
        // ignore
      }
    },
  };
}

export const local = safe('local');
export const session = safe('session');

export const STORAGE_KEYS = {
  theme: 'devflow.theme',
  lastWorkspace: 'devflow.lastWorkspace',
  pendingInvite: 'devflow.pendingInvite',
} as const;
