import { resolveGitAvailability } from '../utils/git-availability';
import { cleanupStaleStackRebaseTempDirs } from '../utils/pr-stack-rebase-utils';

// Nitro does not await a plugin's return value, so declare it sync and let the
// async work be an explicitly detached task.
export default defineNitroPlugin(() => {
  if (import.meta.prerender) {
    return;
  }

  void (async () => {
    // One probe per process. A deployment that switched Git off spawns nothing.
    await resolveGitAvailability();
    void cleanupStaleStackRebaseTempDirs();
  })();
});
