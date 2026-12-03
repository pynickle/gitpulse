import { resolveGitAvailability } from '../utils/git-availability';
import {
  cleanupStaleStackRebaseTempDirs,
  STACK_REBASE_TEMP_CLEANUP_INTERVAL_MS,
} from '../utils/pr-stack-rebase-utils';

// Nitro does not await a plugin's return value, so declare it sync and let the
// async work be an explicitly detached task.
export default defineNitroPlugin((nitroApp) => {
  if (import.meta.prerender) {
    return;
  }

  let closed = false;
  let cleanupTimer: ReturnType<typeof setInterval> | null = null;

  nitroApp.hooks.hook('close', () => {
    closed = true;
    if (cleanupTimer !== null) {
      clearInterval(cleanupTimer);
      cleanupTimer = null;
    }
  });

  void (async () => {
    // One probe per process. A deployment that switched Git off spawns nothing.
    const availability = await resolveGitAvailability();
    void cleanupStaleStackRebaseTempDirs();
    if (closed || !availability.available) {
      return;
    }
    cleanupTimer = setInterval(() => {
      void cleanupStaleStackRebaseTempDirs();
    }, STACK_REBASE_TEMP_CLEANUP_INTERVAL_MS);
    cleanupTimer.unref?.();
  })();
});
