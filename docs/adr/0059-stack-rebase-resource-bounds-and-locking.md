# Bound Stack Rebase with blobless partial clones, shared deadlines, and Redis Stack locks

Server-side Stack Rebase (ADR 0054) fetches through a named `origin` promisor remote with `--filter=blob:none` so large untouched history stays off `/tmp`. Because 3-way merges lazily fetch only the blobs modified on both sides, `git replay` and `git merge-tree` deliberately receive the same restricted HTTPS transport environment and GitHub credentials as `fetch` and `push`. Each rebase shares one wall-clock deadline across all Git subprocesses and checks for a minimum free-space floor on `tmpdir()` before starting (failing open when `statfs` is unavailable).

Per-Stack mutual exclusion reuses the deployment's configured `redis` or `upstash` backend with a fixed lock TTL that exceeds the shared rebase deadline—avoiding heartbeat renewal timers—and owner-token Lua release, falling back to the in-process lock on transient Redis errors while remote `--force-with-lease` still prevents silent overwrites. The concurrency cap remains strictly per-process because it protects each replica's own CPU and `/tmp`. Stale scratch workspaces are swept both at startup and on a periodic `.unref()` interval cleared on Nitro shutdown so long-running processes reclaim crash remnants.

## Considered options

- **`--filter=tree:0` or `--depth` shallow fetches.** Treeless clones add extra network round trips on every rebase even for disjoint files; shallow fetches break `merge-base` fork-point detection.
- **Polling scratch disk usage to kill `git` mid-fetch.** Rejected to avoid cross-platform process-tree termination complexity when blobless partial clones and a pre-flight space floor already cover typical self-hosted repositories.
- **Global concurrency limits or fail-closed Redis locking.** A shared concurrency cap across replicas would throttle healthy nodes; failing closed would turn transient Redis blips into Stack Rebase outages even though `--force-with-lease` preserves branch safety.
