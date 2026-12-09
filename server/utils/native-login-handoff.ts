import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import { mkdir, open, readdir, readFile, stat, unlink } from 'node:fs/promises';
import { join } from 'node:path';

import { createError, getRequestURL, setHeader, type H3Event } from 'h3';
import { deriveSecret } from 'nuxt/server';
import * as z from 'zod';

import { withAppBase } from '#shared/utils/auth-return-route';
import {
  DEFAULT_USER_SETTINGS_FS_BASE,
  normalizeUserSettingsStorageDriver,
} from '#shared/utils/user-settings-storage-env';

import { MIN_APP_SECRET_LENGTH } from './app-secret-utils';
import { resolveAuthProviderState } from './auth-providers';
import { consumeNativeCreateRateLimit } from './auth-rate-limit-utils';
import { parseNativeLoginGrant, type NativeLoginGrant } from './native-login-grant-utils';
import {
  getUserSettingsCollectionFsDir,
  getUserSettingsItemKey,
  getUserSettingsStorageAdapter,
} from './user-settings-storage-utils';
import { parseZodRequestBody } from './zod-validation-utils';

const LIFETIME_MS = 10 * 60 * 1000;
const TOMBSTONE_GRACE_MS = 5 * 60 * 1000;
const RECORD_TTL_MS = LIFETIME_MS + TOMBSTONE_GRACE_MS;
const FS_SWEEP_INTERVAL_MS = 60 * 1000;
const COLLECTION = 'native-login-handoff';
let lastFsSweepAt = Number.NEGATIVE_INFINITY;
const secretSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const idSchema = z.strictObject({ id: secretSchema });
const proofSchema = idSchema.extend({
  verifier: z.string().regex(/^[A-Za-z0-9._~-]{43,128}$/),
  origin: z.string().url(),
});
const browserSchema = idSchema.extend({ browserToken: secretSchema });
type Status = 'pending' | 'approved' | 'cancelled' | 'expired' | 'redeemed';
interface Transaction {
  origin: string;
  challenge: string;
  browserHash: string;
  expiresAt: number;
  status: Status;
  grant?: string;
}

function sessionSecret(event: H3Event) {
  return useRuntimeConfig(event).appSecret || '';
}

// `deriveSecret` is Nuxt's HKDF-SHA256 helper: one `appSecret` root yields an
// independent key per purpose. The grant gets its own purpose, so it is never
// sealed with the session key and a grant can never be mistaken for a session
// cookie. It throws when `appSecret` is unset or short; every handoff route
// calls `assertNativeLoginHandoffAvailable` first, which rejects that case.
async function handoffKey() {
  return createHash('sha256')
    .update(await deriveSecret('gitpulse:native-login-handoff'))
    .digest();
}

export function nativeLoginHandoffAvailable(event: H3Event) {
  const providers = resolveAuthProviderState(event);
  const secret = sessionSecret(event);
  return (
    !providers.personalMode &&
    providers.oauthEnabled &&
    ['fs', 'redis', 'upstash'].includes(
      normalizeUserSettingsStorageDriver(process.env.NUXT_GITPULSE_USER_SETTINGS_STORAGE_DRIVER)
    ) &&
    typeof secret === 'string' &&
    secret.length >= MIN_APP_SECRET_LENGTH
  );
}

export function assertNativeLoginHandoffAvailable(event: H3Event) {
  setHeader(event, 'Cache-Control', 'no-store');
  // `no-referrer` would make the browser serialize the approval form's Origin
  // as the literal `null`, which the double-submit check rejects. `same-origin`
  // keeps the app sign-in identifiers out of cross-origin referrers (the OAuth
  // link to GitHub sends none) while still sending a real Origin here.
  setHeader(event, 'Referrer-Policy', 'same-origin');
  if (!nativeLoginHandoffAvailable(event)) {
    throw createError({ statusCode: 503, statusMessage: 'Native browser sign-in is unavailable' });
  }
}

function hash(value: string) {
  return createHash('sha256').update(value).digest('base64url');
}

function matches(left: string, right: string) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function seal(grant: NativeLoginGrant) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', await handoffKey(), iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(grant), 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64url');
}

async function unseal(value: string): Promise<NativeLoginGrant> {
  const bytes = Buffer.from(value, 'base64url');
  const decipher = createDecipheriv('aes-256-gcm', await handoffKey(), bytes.subarray(0, 12));
  decipher.setAuthTag(bytes.subarray(12, 28));
  const decrypted = Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString(
    'utf8'
  );
  const grant = parseNativeLoginGrant(decrypted);
  // The authentication tag proves the payload came from this server, so a shape
  // that still does not parse is a storage or key-rotation fault, not a caller
  // error: fail closed and never write a session from it.
  if (!grant) {
    throw createError({ statusCode: 500, statusMessage: 'Approved sign-in is unreadable' });
  }
  return grant;
}

function getFsStorageBaseDir(): string {
  return process.env.NUXT_GITPULSE_USER_SETTINGS_STORAGE_BASE || DEFAULT_USER_SETTINGS_FS_BASE;
}

function remainingRecordTtlMs(transaction: Transaction, now = Date.now()): number {
  return Math.max(1_000, transaction.expiresAt + TOMBSTONE_GRACE_MS - now);
}

async function sweepExpiredFilesystemTransactions(now = Date.now()): Promise<void> {
  const driver = normalizeUserSettingsStorageDriver(
    process.env.NUXT_GITPULSE_USER_SETTINGS_STORAGE_DRIVER
  );
  if (driver !== 'fs') {
    return;
  }
  if (now - lastFsSweepAt < FS_SWEEP_INTERVAL_MS) {
    return;
  }
  lastFsSweepAt = now;

  const usersDir = getUserSettingsCollectionFsDir(COLLECTION);
  const locksDir = join(getFsStorageBaseDir(), '.native-login-locks');

  try {
    const entries = await readdir(usersDir);
    for (const entry of entries) {
      const filePath = join(usersDir, entry);
      try {
        const raw = await readFile(filePath, 'utf8');
        const parsed = JSON.parse(raw) as Partial<Transaction> | null;
        if (typeof parsed?.expiresAt === 'number') {
          if (parsed.expiresAt + TOMBSTONE_GRACE_MS <= now) {
            await unlink(filePath).catch(() => {});
          }
          continue;
        }
      } catch {
        // Fall through to mtime check if unreadable or corrupt.
      }
      try {
        const fileStat = await stat(filePath);
        if (now - fileStat.mtimeMs >= RECORD_TTL_MS) {
          await unlink(filePath).catch(() => {});
        }
      } catch {
        // Ignore entries removed concurrently.
      }
    }
  } catch {
    // Directory may not exist yet.
  }

  try {
    const locks = await readdir(locksDir);
    for (const lockName of locks) {
      if (!lockName.endsWith('.lock')) {
        continue;
      }
      const lockPath = join(locksDir, lockName);
      try {
        const lockStat = await stat(lockPath);
        if (now - lockStat.mtimeMs >= LIFETIME_MS) {
          await unlink(lockPath).catch(() => {});
        }
      } catch {
        // Ignore lock files released concurrently.
      }
    }
  } catch {
    // Lock directory may not exist yet.
  }
}

export function clearNativeLoginSweepStateForTesting(): void {
  lastFsSweepAt = Number.NEGATIVE_INFINITY;
}

// Redis adapters fence commits with a remote lock. The filesystem adapter also
// needs an OS-visible lock so multiple Nitro workers cannot consume one grant.
async function withTransactionLock<T>(id: string, action: () => Promise<T>): Promise<T> {
  const driver = normalizeUserSettingsStorageDriver(
    process.env.NUXT_GITPULSE_USER_SETTINGS_STORAGE_DRIVER
  );
  if (driver !== 'fs') return action();
  const directory = join(getFsStorageBaseDir(), '.native-login-locks');
  await mkdir(directory, { recursive: true });
  // Storage canonicalizes identifiers. Every spelling of the same storage key
  // must also acquire the same lock on case-sensitive filesystems.
  const path = join(directory, `${hash(getUserSettingsItemKey(id, COLLECTION))}.lock`);
  let lock;
  for (let attempt = 0; !lock && attempt < 40; attempt++) {
    try {
      lock = await open(path, 'wx');
    } catch (error) {
      const code = error && typeof error === 'object' && 'code' in error ? error.code : null;
      // `EEXIST` is the lock being held. On Windows the release window answers
      // `EPERM` instead: the previous holder already unlinked the file, so the
      // name is free while its handle is still closing.
      const isBusy = code === 'EEXIST' || (process.platform === 'win32' && code === 'EPERM');
      if (!isBusy) throw error;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  }
  if (!lock)
    throw createError({ statusCode: 503, statusMessage: 'Sign-in transaction is busy; retry' });
  try {
    return await action();
  } finally {
    try {
      await lock.close();
    } finally {
      await unlink(path).catch(() => {});
    }
  }
}

async function update<T>(
  id: string,
  action: (transaction: Transaction) => T | Promise<T>
): Promise<T> {
  return withTransactionLock(id, async () => {
    let result!: T;
    let expired = false;
    await getUserSettingsStorageAdapter<Transaction>(COLLECTION).update(
      id,
      async (current) => {
        if (!current)
          throw createError({ statusCode: 404, statusMessage: 'Unknown sign-in attempt' });
        if (current.expiresAt <= Date.now()) {
          expired = true;
          return { ...current, status: 'expired', grant: undefined };
        }
        // The action mutates `current` in place and may await; its result is
        // returned to the caller, while `current` is what gets persisted.
        result = await action(current);
        return current;
      },
      { ttlMs: (next) => remainingRecordTtlMs(next) }
    );
    if (expired) throw createError({ statusCode: 410, statusMessage: 'Sign-in attempt expired' });
    return result;
  });
}

function requireOrigin(event: H3Event, expected: string) {
  if (expected !== getRequestURL(event).origin) {
    throw createError({ statusCode: 403, statusMessage: 'Sign-in origin mismatch' });
  }
}

function assertTransactionStatus(transaction: Transaction, expected: Status) {
  if (transaction.status !== expected) {
    throw createError({ statusCode: 409, statusMessage: `Sign-in attempt ${transaction.status}` });
  }
}

export async function createNativeLoginHandoff(event: H3Event, body: unknown) {
  assertNativeLoginHandoffAvailable(event);
  await consumeNativeCreateRateLimit(event);
  const input = parseZodRequestBody(
    z.strictObject({ challenge: secretSchema, origin: z.string().url() }),
    body,
    'Invalid sign-in request'
  );
  requireOrigin(event, input.origin);
  const id = randomBytes(32).toString('base64url');
  const browserToken = randomBytes(32).toString('base64url');
  const expiresAt = Date.now() + LIFETIME_MS;
  await getUserSettingsStorageAdapter<Transaction>(COLLECTION).write(
    id,
    {
      origin: input.origin,
      challenge: input.challenge,
      browserHash: hash(browserToken),
      expiresAt,
      status: 'pending',
    },
    { ttlMs: RECORD_TTL_MS }
  );
  await sweepExpiredFilesystemTransactions();
  const browserUrl = new URL(
    withAppBase('/native-login', useRuntimeConfig(event).app.baseURL),
    input.origin
  );
  browserUrl.search = new URLSearchParams({ id, browserToken }).toString();
  return {
    id,
    browserUrl: browserUrl.href,
    expiresAt,
    interval: 2,
    confirmationCode: id.slice(0, 8).toUpperCase(),
  };
}

export async function readNativeLoginBrowser(event: H3Event, input: unknown) {
  assertNativeLoginHandoffAvailable(event);
  const { id, browserToken } = parseZodRequestBody(
    browserSchema,
    input,
    'Invalid browser sign-in request'
  );
  return update(id, (transaction) => {
    requireOrigin(event, transaction.origin);
    if (!matches(transaction.browserHash, hash(browserToken))) {
      throw createError({ statusCode: 403, statusMessage: 'Invalid browser sign-in proof' });
    }
    return {
      id,
      browserToken,
      status: transaction.status,
      confirmationCode: id.slice(0, 8).toUpperCase(),
    };
  });
}

export async function getNativeLoginSession(event: H3Event) {
  const session = await getUserSession(event);
  if (
    (session.auth_provider !== 'github' && session.auth_provider !== 'pat') ||
    !session.user ||
    !session.secure?.access_token
  ) {
    return null;
  }
  return {
    authProvider: session.auth_provider,
    accessToken: session.secure.access_token,
    user: session.user,
  };
}

export async function approveNativeLoginHandoff(event: H3Event, body: unknown) {
  const browser = await readNativeLoginBrowser(event, body);
  const session = await getNativeLoginSession(event);
  if (!session) {
    throw createError({
      statusCode: 401,
      statusMessage: 'Sign in to GitPulse in this browser first',
    });
  }
  const grant = await seal(session);
  return update(browser.id, (transaction) => {
    assertTransactionStatus(transaction, 'pending');
    transaction.status = 'approved';
    transaction.grant = grant;
    return { status: 'approved' };
  });
}

function assertAppProof(
  event: H3Event,
  transaction: Transaction,
  proof: { origin: string; verifier: string }
) {
  requireOrigin(event, transaction.origin);
  if (
    transaction.origin !== proof.origin ||
    !matches(transaction.challenge, hash(proof.verifier))
  ) {
    throw createError({ statusCode: 403, statusMessage: 'Invalid app sign-in proof' });
  }
}

export async function useNativeLoginHandoff(
  event: H3Event,
  input: unknown,
  action: 'status' | 'cancel' | 'redeem'
) {
  assertNativeLoginHandoffAvailable(event);
  const proof = parseZodRequestBody(proofSchema, input, 'Invalid app sign-in proof');
  requireOrigin(event, proof.origin);
  if (action === 'status') {
    const current = await getUserSettingsStorageAdapter<Transaction>(COLLECTION).read(proof.id);
    if (!current) {
      throw createError({ statusCode: 404, statusMessage: 'Unknown sign-in attempt' });
    }
    assertAppProof(event, current, proof);
    if (current.expiresAt > Date.now()) {
      return { status: current.status };
    }
    if (current.status === 'expired' && current.grant === undefined) {
      throw createError({ statusCode: 410, statusMessage: 'Sign-in attempt expired' });
    }
  }
  return update(proof.id, async (transaction) => {
    assertAppProof(event, transaction, proof);
    if (action === 'status') return { status: transaction.status };
    if (action === 'cancel') {
      if (transaction.status !== 'cancelled') {
        if (!['pending', 'approved'].includes(transaction.status))
          assertTransactionStatus(transaction, 'pending');
        transaction.status = 'cancelled';
        delete transaction.grant;
      }
      return { status: 'cancelled' };
    }
    assertTransactionStatus(transaction, 'approved');
    const grant = await unseal(transaction.grant!);
    transaction.status = 'redeemed';
    delete transaction.grant;
    return grant;
  });
}
