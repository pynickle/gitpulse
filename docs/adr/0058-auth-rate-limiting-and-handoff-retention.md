---
status: accepted
---

# Rate-limit auth endpoints via existing storage topology and bound Native Login Handoff retention

Anonymous authentication endpoints (`/auth/unlock`, `/auth/native/create`, `/auth/pat`) are rate-limited in-app using the deployment's existing storage topology rather than introducing a separate rate-limit service or writing counter files to disk. Under `redis` and `upstash`, counters use atomic Lua increments with native TTL so multi-instance and serverless deployments share state, degrading to a bounded in-memory store (10,000-key cap) on transient Redis errors so single-user unlock is not locked out by cache blips. Under `fs`, counters stay strictly in bounded process memory so anonymous floods cannot amplify disk writes.

Forwarded IP headers are ignored by default (`NUXT_GITPULSE_TRUST_PROXY=false`) to prevent direct-exposed deployments from being bypassed with spoofed `X-Forwarded-For` values; only Vercel's platform-overwritten `x-vercel-forwarded-for` is trusted automatically when `VERCEL=1`, and when `NUXT_GITPULSE_TRUST_PROXY=true` the rightmost `x-forwarded-for` entry is used behind `cf-connecting-ip` and `x-real-ip`. Because Personal Mode guards one instance-wide password, `/auth/unlock` pairs per-IP failure limits (cleared on successful login, ignoring `400` remember-device probes) with a looser global failure ceiling rather than a permanent global lockout.

Native Login Handoff transactions (ADR 0017) no longer persist indefinitely as uncollected tombstones. Records keep a five-minute tombstone grace period beyond their ten-minute lifetime (15 minutes total) so `410` expiry and `409` replay contracts remain intact while approved grant ciphertexts are still wiped immediately on redemption, cancellation, or observed expiry. Redis and Upstash evict records natively via `PX` TTLs; `fs` deployments run a throttled lazy sweep during transaction creation to remove expired records and stale `.native-login-locks/*.lock` files, and unexpired `status` polls stay read-only.
