/**
 * Saves and restores own property descriptors on a target object (defaulting to
 * `globalThis`) so mutating globals in a test leaves zero cross-file leakage in
 * either parallel worker reuse or single-process runs.
 */
export function patchGlobals(
  overrides: Record<string, unknown>,
  target: object = globalThis
): () => void {
  const originals = new Map<string, PropertyDescriptor | undefined>();
  for (const key of Object.keys(overrides)) {
    originals.set(key, Object.getOwnPropertyDescriptor(target, key));
  }
  Object.assign(target, overrides);

  return () => {
    for (const [key, descriptor] of originals) {
      if (descriptor) {
        Object.defineProperty(target, key, descriptor);
      } else {
        Reflect.deleteProperty(target, key);
      }
    }
  };
}

/**
 * Case-insensitively saves and restores `process.env` keys matching `names`
 * (notably `PATH` / `Path` on Windows, where `process.env` preserves the original
 * casing and writing `undefined` coerces to the string `'undefined'`).
 */
export function saveEnvKeys(...names: string[]): () => void {
  const wanted = new Set(names.map((name) => name.toLowerCase()));
  const saved = new Map<string, string | undefined>();
  for (const key of Object.keys(process.env)) {
    if (wanted.has(key.toLowerCase())) {
      saved.set(key, process.env[key]);
    }
  }
  return () => {
    for (const key of Object.keys(process.env)) {
      if (wanted.has(key.toLowerCase()) && !saved.has(key)) {
        delete process.env[key];
      }
    }
    for (const [key, value] of saved) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  };
}

/** Sets all case variants of `PATH` (including Windows `Path`) to `value`, or deletes them when `undefined`. */
export function setEnvPath(value: string | undefined): void {
  const existingKeys = Object.keys(process.env).filter((key) => key.toLowerCase() === 'path');
  if (value === undefined) {
    for (const key of existingKeys) delete process.env[key];
    return;
  }
  const targetKey = existingKeys[0] ?? 'PATH';
  for (const key of existingKeys) {
    if (key !== targetKey) delete process.env[key];
  }
  process.env[targetKey] = value;
}

/**
 * Saves and restores specific `process.env` keys (exact case) cleanly, deleting
 * keys that were originally absent instead of assigning `'undefined'`.
 */
export function patchEnv(overrides: Record<string, string | undefined>): () => void {
  const originals = new Map<string, string | undefined>();
  for (const key of Object.keys(overrides)) {
    originals.set(key, process.env[key]);
    const next = overrides[key];
    if (next === undefined) delete process.env[key];
    else process.env[key] = next;
  }
  return () => {
    for (const [key, value] of originals) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
}
