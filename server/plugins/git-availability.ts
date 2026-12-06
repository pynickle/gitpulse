import { resolveGitAvailability } from '../utils/git-availability';
import {
  cleanupStaleStackRebaseTempDirs,
  STACK_REBASE_TEMP_CLEANUP_INTERVAL_MS,
} from '../utils/pr-stack-rebase-utils';

export interface GitAvailabilityPluginOptions {
  resolveAvailability?: typeof resolveGitAvailability;
  cleanupStaleTempDirs?: () => Promise<void> | void;
}

export function registerGitAvailabilityPlugin(
  nitroApp: { hooks: { hook: (name: 'close', callback: () => void) => void } },
  options: GitAvailabilityPluginOptions = {}
): Promise<void> {
  const resolveAvailability = options.resolveAvailability ?? resolveGitAvailability;
  const cleanupStaleTempDirs = options.cleanupStaleTempDirs ?? cleanupStaleStackRebaseTempDirs;

  let closed = false;
  let cleanupTimer: ReturnType<typeof setInterval> | null = null;

  nitroApp.hooks.hook('close', () => {
    closed = true;
    if (cleanupTimer !== null) {
      clearInterval(cleanupTimer);
      cleanupTimer = null;
    }
  });

  return (async () => {
    // One probe per process. A deployment that switched Git off spawns nothing.
    const availability = await resolveAvailability();
    void cleanupStaleTempDirs();
    if (closed || !availability.available) {
      return;
    }
    cleanupTimer = setInterval(() => {
      void cleanupStaleTempDirs();
    }, STACK_REBASE_TEMP_CLEANUP_INTERVAL_MS);
    cleanupTimer.unref?.();
  })();
}

// Nitro does not await a plugin's return value, so declare it sync and let the
// async work be an explicitly detached task.
export default defineNitroPlugin((nitroApp) => {
  if (import.meta.prerender) {
    return;
  }

  void registerGitAvailabilityPlugin(nitroApp);
});
