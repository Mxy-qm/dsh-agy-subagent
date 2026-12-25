import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname, parse, resolve } from 'node:path';
import { defaultBindingsPath } from './agy-bin.mjs';

export const BINDINGS_VERSION = 1;
const MAX_BINDINGS = 500;

const writeQueues = new Map();

/**
 * Normalize a directory path for cross-platform equality comparison.
 * Strips trailing separators (preserving filesystem roots) and lowercases on Windows.
 * @param {string} rawPath
 * @returns {string}
 */
export function normalizeCwdKey(rawPath) {
  if (typeof rawPath !== 'string' || rawPath.trim() === '') return '';
  let resolved = resolve(rawPath.trim());
  const root = parse(resolved).root;
  while (resolved.length > root.length && (resolved.endsWith('/') || resolved.endsWith('\\'))) {
    resolved = resolved.slice(0, -1);
  }
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/**
 * Compare two working directory paths for equality on the current OS.
 * @param {string} a
 * @param {string} b
 * @returns {boolean}
 */
export function sameCwd(a, b) {
  const na = normalizeCwdKey(a);
  const nb = normalizeCwdKey(b);
  return na !== '' && na === nb;
}

/**
 * Validate and normalize one persisted binding record.
 * @param {unknown} raw
 * @returns {{
 *   agySessionId: string,
 *   cwd: string,
 *   createdAt: number,
 *   updatedAt: number,
 *   resumeCount: number,
 *   lastRunId?: string,
 * } | null}
 */
export function normalizeBindingEntry(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const agySessionId = typeof raw.agySessionId === 'string' ? raw.agySessionId.trim() : '';
  const cwd = typeof raw.cwd === 'string' ? raw.cwd.trim() : '';
  if (agySessionId === '' || cwd === '') return null;

  const updatedAt = typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) && raw.updatedAt > 0
    ? raw.updatedAt
    : (typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt) && raw.createdAt > 0 ? raw.createdAt : 0);
  const createdAt = typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt) && raw.createdAt > 0
    ? raw.createdAt
    : updatedAt;
  const resumeCount = typeof raw.resumeCount === 'number' && Number.isInteger(raw.resumeCount) && raw.resumeCount >= 0
    ? raw.resumeCount
    : 0;

  const entry = {
    agySessionId,
    cwd,
    createdAt,
    updatedAt,
    resumeCount,
  };
  if (typeof raw.lastRunId === 'string' && raw.lastRunId.trim() !== '') {
    entry.lastRunId = raw.lastRunId.trim();
  }
  return entry;
}

/**
 * Normalize an arbitrary parsed bindings file payload into a safe structure.
 * @param {unknown} raw
 * @returns {{ version: number, bindings: Record<string, ReturnType<typeof normalizeBindingEntry> & {}> }}
 */
export function normalizeBindingsStore(raw) {
  const bindings = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { version: BINDINGS_VERSION, bindings };
  }
  const source = raw.bindings && typeof raw.bindings === 'object' && !Array.isArray(raw.bindings)
    ? raw.bindings
    : null;
  if (source === null) {
    return { version: BINDINGS_VERSION, bindings };
  }
  for (const [dshSessionId, rawEntry] of Object.entries(source)) {
    if (typeof dshSessionId !== 'string' || dshSessionId.trim() === '') continue;
    const normalized = normalizeBindingEntry(rawEntry);
    if (normalized !== null) {
      bindings[dshSessionId.trim()] = normalized;
    }
  }
  return { version: BINDINGS_VERSION, bindings };
}

/**
 * Trim bindings map to at most `maxEntries` most-recently-updated records.
 * @param {Record<string, { updatedAt: number, createdAt: number }>} bindings
 * @param {number} [maxEntries]
 */
function pruneBindingsMap(bindings, maxEntries = MAX_BINDINGS) {
  const keys = Object.keys(bindings);
  if (keys.length <= maxEntries) return bindings;
  keys.sort((a, b) => (bindings[b].updatedAt || bindings[b].createdAt || 0) - (bindings[a].updatedAt || bindings[a].createdAt || 0));
  const out = {};
  for (let i = 0; i < maxEntries; i += 1) {
    out[keys[i]] = bindings[keys[i]];
  }
  return out;
}

/**
 * Read persisted DSH -> AGY session bindings (missing or corrupted file falls back cleanly to empty map).
 * @param {string} [bindingsPath]
 * @returns {Promise<{ version: number, bindings: Record<string, { agySessionId: string, cwd: string, createdAt: number, updatedAt: number, resumeCount: number, lastRunId?: string }> }>}
 */
export async function readBindings(bindingsPath = defaultBindingsPath()) {
  try {
    const text = await readFile(bindingsPath, 'utf8');
    const parsed = JSON.parse(text);
    return normalizeBindingsStore(parsed);
  } catch {
    return { version: BINDINGS_VERSION, bindings: {} };
  }
}

/**
 * Look up the persisted AGY session binding for one DSH session ID.
 * @param {string} bindingsPath
 * @param {string} dshSessionId
 */
export async function getBinding(bindingsPath = defaultBindingsPath(), dshSessionId = '') {
  if (typeof dshSessionId !== 'string' || dshSessionId.trim() === '') return null;
  const store = await readBindings(bindingsPath);
  return store.bindings[dshSessionId.trim()] ?? null;
}

function sleep(ms) {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, ms));
}

async function atomicReplace(tmpPath, targetPath) {
  const maxAttempts = 5;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      await rename(tmpPath, targetPath);
      return;
    } catch (err) {
      const retryable = err && (err.code === 'EPERM' || err.code === 'EBUSY' || err.code === 'EACCES');
      if (!retryable || attempt === maxAttempts - 1) throw err;
      await sleep(25 * (attempt + 1));
    }
  }
}

/**
 * Serialize and atomically apply a mutation to the persisted bindings store.
 * @template T
 * @param {string} bindingsPath
 * @param {(bindings: Record<string, any>) => T} mutate
 * @returns {Promise<T>}
 */
function mutateBindings(bindingsPath, mutate) {
  const resolvedPath = resolve(bindingsPath);
  const prev = writeQueues.get(resolvedPath) || Promise.resolve();

  const task = prev
    .catch(() => {})
    .then(async () => {
      const current = await readBindings(resolvedPath);
      const nextBindings = { ...current.bindings };
      const result = mutate(nextBindings);
      const payload = {
        version: BINDINGS_VERSION,
        bindings: pruneBindingsMap(nextBindings),
      };
      const dir = dirname(resolvedPath);
      await mkdir(dir, { recursive: true });
      const tmpPath = `${resolvedPath}.${process.pid}.${Date.now()}.${randomBytes(4).toString('hex')}.tmp`;
      try {
        await writeFile(tmpPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
        await atomicReplace(tmpPath, resolvedPath);
      } catch (err) {
        await unlink(tmpPath).catch(() => {});
        throw err;
      }
      return result;
    });

  const tail = task.finally(() => {
    if (writeQueues.get(resolvedPath) === tail) {
      writeQueues.delete(resolvedPath);
    }
  });
  writeQueues.set(resolvedPath, tail);
  return task;
}

/**
 * Create or update the persisted binding for one DSH session ID.
 * @param {string} bindingsPath
 * @param {string} dshSessionId
 * @param {{ agySessionId: string, cwd: string, createdAt?: number, updatedAt?: number, resumeCount?: number, lastRunId?: string }} record
 * @param {() => number} [nowFn]
 */
export function upsertBinding(bindingsPath = defaultBindingsPath(), dshSessionId, record, nowFn = () => Date.now()) {
  if (typeof dshSessionId !== 'string' || dshSessionId.trim() === '') {
    return Promise.resolve(null);
  }
  const key = dshSessionId.trim();
  return mutateBindings(bindingsPath, (bindings) => {
    const now = nowFn();
    const existing = bindings[key];
    const normalized = normalizeBindingEntry({
      agySessionId: record.agySessionId,
      cwd: record.cwd,
      createdAt: record.createdAt ?? (existing?.agySessionId === record.agySessionId ? existing.createdAt : now),
      updatedAt: record.updatedAt ?? now,
      resumeCount: record.resumeCount ?? 0,
      lastRunId: record.lastRunId,
    });
    if (normalized === null) {
      throw new Error('invalid AGY session binding record');
    }
    bindings[key] = normalized;
    return normalized;
  });
}

/**
 * Remove a persisted binding for one DSH session ID (no-op if absent).
 * @param {string} bindingsPath
 * @param {string} dshSessionId
 */
export function deleteBinding(bindingsPath = defaultBindingsPath(), dshSessionId) {
  if (typeof dshSessionId !== 'string' || dshSessionId.trim() === '') {
    return Promise.resolve(false);
  }
  const key = dshSessionId.trim();
  return mutateBindings(bindingsPath, (bindings) => {
    if (!Object.prototype.hasOwnProperty.call(bindings, key)) return false;
    delete bindings[key];
    return true;
  });
}
