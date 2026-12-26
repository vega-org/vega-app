let applyingDepth = 0;
let rebaseHook: (() => void) | undefined;

export function isApplyingCloudSync(): boolean {
  return applyingDepth > 0;
}

export function runWithCloudSyncGuard<T>(fn: () => T): T {
  applyingDepth += 1;
  try {
    return fn();
  } finally {
    applyingDepth -= 1;
  }
}

export function registerFolderSyncRebaseHook(hook: (() => void) | undefined): void {
  rebaseHook = hook;
}

export function notifyFolderSyncRebase(): void {
  try {
    rebaseHook?.();
  } catch (err) {
    console.warn('[AccountSync] Folder sync rebase failed:', err);
  }
}
