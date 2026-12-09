## Quick Start

We use **Bun** as our package manager. Build the project.

```bash
bun install
bun run build
```

---

## Docker Images

Pre-built Docker images are published to GitHub Container Registry and Docker Hub with every release:

- `ghcr.io/pynickle/gitpulse:latest`
- `docker.io/enceuphony/gitpulse:latest`

The running container needs `NUXT_SITE_URL`. The image build leaves it unset.

Stack Rebase uses Git (2.40 or newer) on the server. The Docker images include it. For deployments that run GitPulse directly, install Git 2.40+ and make it available on the server's `PATH`.

---

## Configuration

GitPulse has two deployment modes, controlled by environment variables. At least one must be enabled, or the app refuses to start.

Both modes seal the login session with `NUXT_APP_SECRET`, at least 32 characters (`openssl rand -base64 32`). Nuxt generates one automatically in development; a production build never does, so set it there.

### Canonical origin

Each deployment has one canonical origin: the absolute `http` or `https` origin of this instance, with no path, query, or hash. Canonical links, Open Graph URLs, and locale alternates (`hreflang`, including `x-default`) use it.

Set `NUXT_SITE_URL` on the process that serves the app. A build does not bake it. Development warns when it is missing and continues; production refuses to start.

| Environment Variable | Required              | Default | Description                                                 |
| -------------------- | --------------------- | ------- | ----------------------------------------------------------- |
| `NUXT_SITE_URL`      | **Yes** in production | —       | This deployment's origin, for example `https://example.com` |

`NUXT_PUBLIC_SITE_URL` is not read. Production also refuses to start when that name is set.

### Git

GitPulse probes for Git once at startup and keeps the answer for the life of the process. A deployment with Git offers Stack Rebase; one without keeps the action on screen, disabled, with the reason. Installing Git afterwards takes effect on the next restart.

When `redis` or `upstash` storage is configured, per-stack rebase locks are shared across instances (with automatic TTL expiry and in-memory fallback if Redis is transiently unreachable), while each instance still enforces its own local concurrency limit.

| Environment Variable        | Required | Default | Description                                                                       |
| --------------------------- | -------- | ------- | --------------------------------------------------------------------------------- |
| `NUXT_GITPULSE_GIT_ENABLED` | No       | `true`  | Set `false` to offer no Git-backed feature at all, and to skip the startup probe. |

### Non-personal Mode (multi-user)

Users sign in by pasting a GitHub token or via GitHub OAuth. Suitable for teams or hosted deployments.

| Environment Variable              | Required | Default | Description                     |
| --------------------------------- | -------- | ------- | ------------------------------- |
| `NUXT_APP_SECRET`                 | **Yes**  | —       | ≥32-char session encryption key |
| `NUXT_AUTH_PERSONAL_MODE_ENABLED` | **Yes**  | `true`  | Set `false` for multi-user mode |
| `NUXT_AUTH_PAT_ENABLED`           | No       | `true`  | Allow token-based login         |
| `NUXT_AUTH_GITHUB_OAUTH_ENABLED`  | No       | `true`  | Allow OAuth login               |
| `NUXT_OAUTH_GITHUB_CLIENT_ID`     | If OAuth | —       | GitHub OAuth app client ID      |
| `NUXT_OAUTH_GITHUB_CLIENT_SECRET` | If OAuth | —       | GitHub OAuth app secret         |

### Personal Mode (single-user, self-hosted)

A password-gated vault with a pre-configured token. On each new browser you see a lock screen; optionally tick "Remember this device" to stay logged in.

| Environment Variable                        | Required | Default | Description                              |
| ------------------------------------------- | -------- | ------- | ---------------------------------------- |
| `NUXT_AUTH_PERSONAL_MODE_ENABLED`           | No       | `true`  | On unless set to `false`                 |
| `NUXT_GITPULSE_AUTH_GITHUB_TOKEN`           | **Yes**  | —       | GitHub token baked into the server       |
| `NUXT_GITPULSE_AUTH_PERSONAL_PASSWORD`      | **Yes**  | —       | Lock-screen password                     |
| `NUXT_GITPULSE_AUTH_PERSONAL_COOKIE_SECRET` | **Yes**  | —       | Secret for signing "remember me" cookies |

`NUXT_GIT_PULSE_AUTH_GITHUB_TOKEN`, `NUXT_GIT_PULSE_AUTH_PERSONAL_PASSWORD`, and `NUXT_GIT_PULSE_AUTH_PERSONAL_COOKIE_SECRET` still apply when the matching `NUXT_GITPULSE_AUTH_*` value is empty.

### User Settings Storage

Flutter GitHub sign-in uses the [Native Login Handoff](native-login-handoff.md)
with the same storage configuration and session encryption key. Its transactions
occupy a separate collection and require an explicit browser approval.

Dashboard user settings, including font choices, tab groups, and custom search tabs, are persisted through the server user settings storage layer. You can configure it to use Redis, Upstash Redis, or the local filesystem.

By default GitPulse uses local filesystem storage at `./.data/user-settings`.

| Environment Variable                                     | Required | Default              | Description                                                                                                                                         |
| -------------------------------------------------------- | -------- | -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NUXT_GITPULSE_USER_SETTINGS_STORAGE_DRIVER`             | No       | `fs`                 | User settings storage backend. Use `fs` for local Nitro storage, `redis` for Redis through the npm `redis` package, or `upstash` for Upstash Redis. |
| `NUXT_GITPULSE_USER_SETTINGS_STORAGE_BASE`               | No       | Driver-specific      | Base path/namespace. Defaults to `./.data/user-settings` for `fs` and `gitpulse:user-settings` for `redis` and `upstash`.                           |
| `NUXT_GITPULSE_USER_SETTINGS_STORAGE_REDIS_URL`          | Redis    | —                    | Redis connection URL used when `NUXT_GITPULSE_USER_SETTINGS_STORAGE_DRIVER=redis`.                                                                  |
| `NUXT_GITPULSE_USER_SETTINGS_STORAGE_UPSTASH_ENV_PREFIX` | No       | `UPSTASH_REDIS_REST` | Optional custom env prefix. GitPulse reads `<prefix>_KV_REST_API_URL` and `<prefix>_KV_REST_API_TOKEN`.                                             |
| `UPSTASH_REDIS_REST_URL`                                 | Upstash  | —                    | Upstash Redis REST URL.                                                                                                                             |
| `UPSTASH_REDIS_REST_TOKEN`                               | Upstash  | —                    | Upstash Redis REST token.                                                                                                                           |

For Redis, set:

```env
NUXT_GITPULSE_USER_SETTINGS_STORAGE_DRIVER=redis
NUXT_GITPULSE_USER_SETTINGS_STORAGE_REDIS_URL=redis://localhost:6379
```

For Upstash Redis, set:

```env
NUXT_GITPULSE_USER_SETTINGS_STORAGE_DRIVER=upstash
UPSTASH_REDIS_REST_URL=...
UPSTASH_REDIS_REST_TOKEN=...
```

### Auth Rate Limiting & Proxy Trust

Anonymous authentication endpoints enforce built-in rate limits and return `429 Too Many Requests` with a `Retry-After` header when exceeded:

- `POST /auth/unlock`: 5 failed passwords per 15 minutes per IP (cleared on successful password unlock) and 30 failures per 15 minutes globally. Empty-body remember-device probes (`400`) are not counted.
- `POST /auth/native/create`: 10 requests per 10 minutes per IP and 120 requests per 10 minutes globally.
- `POST /auth/pat`: 10 requests per 10 minutes per IP.

When `redis` or `upstash` storage is configured, rate-limit counters are shared via Redis atomic counters with native TTL and fall back to a bounded in-memory store (10,000-key cap) if Redis is transiently unreachable. Under `fs` storage, counters live only in that bounded in-memory store and are never written to disk.

| Environment Variable        | Required | Default | Description                                                                                                                                                              |
| --------------------------- | -------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `NUXT_GITPULSE_TRUST_PROXY` | No       | `false` | Set `true` only behind a trusted reverse proxy (Nginx, Caddy, Cloudflare) so rate limiting reads `cf-connecting-ip`, `x-real-ip`, or the rightmost `x-forwarded-for` IP. |

When `NUXT_GITPULSE_TRUST_PROXY` is `false`, client-supplied forwarding headers are ignored and the socket remote address is used directly. On Vercel (`VERCEL=1`), the platform-overwritten `x-vercel-forwarded-for` header is read automatically.
