import { randomBytes } from 'node:crypto';
import { mkdir, readdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { defaultSessionsDir } from './agy-bin.mjs';

export const SESSION_INDEX_VERSION = 1;
export const MAX_INDEX_PROMPT_CHARS = 8_192;
export const MAX_INDEX_ANSWER_CHARS = 8_192;

const writeQueues = new Map();

/**
 * Truncate long text cleanly with an ellipsis suffix for compact index storage.
 * @param {unknown} value
 * @param {number} maxChars
 * @returns {string}
 */
export function capIndexText(value, maxChars) {
  if (typeof value !== 'string' || value === '') return '';
  if (value.length <= maxChars) return value;
  return `${value.slice(0, Math.max(0, maxChars - 1))}…`;
}

/**
 * Derive a filesystem-safe, traversal-proof index file path for one DSH session.
 * @param {string} sessionsDir
 * @param {string} dshSessionId
 * @returns {string | null}
 */
export function sessionIndexFilePath(sessionsDir, dshSessionId) {
  if (typeof dshSessionId !== 'string') return null;
  const trimmed = dshSessionId.trim();
  if (trimmed === '' || trimmed.length > 256) return null;
  const resolvedDir = resolve(sessionsDir || defaultSessionsDir());
  const encoded = encodeURIComponent(trimmed).replace(/\./g, '%2E');
  if (encoded === '') return null;
  const target = resolve(resolvedDir, `${encoded}.json`);
  if (dirname(target) !== resolvedDir) return null;
  return target;
}

/**
 * Normalize one persisted session index file payload.
 * @param {unknown} raw
 * @param {string} [fallbackSessionId]
 * @returns {{ version: number, dshSessionId: string, updatedAt: number, runs: Record<string, Record<string, any>> }}
 */
export function normalizeSessionIndex(raw, fallbackSessionId = '') {
  const runs = {};
  let dshSessionId = typeof fallbackSessionId === 'string' ? fallbackSessionId.trim() : '';
  let updatedAt = 0;
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    if (typeof raw.dshSessionId === 'string' && raw.dshSessionId.trim() !== '') {
      dshSessionId = raw.dshSessionId.trim();
    }
    if (typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) && raw.updatedAt > 0) {
      updatedAt = raw.updatedAt;
    }
    if (raw.runs && typeof raw.runs === 'object' && !Array.isArray(raw.runs)) {
      for (const [id, entry] of Object.entries(raw.runs)) {
        if (typeof id !== 'string' || id.trim() === '') continue;
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
        runs[id] = {
          ...entry,
          id,
          ...(dshSessionId && !entry.dshSessionId ? { dshSessionId } : {}),
        };
      }
    }
  }
  return { version: SESSION_INDEX_VERSION, dshSessionId, updatedAt, runs };
}

/**
 * Read the permanent turn index for one DSH session (returns empty index if absent or corrupt).
 * @param {string} sessionsDir
 * @param {string} dshSessionId
 */
export async function readSessionIndex(sessionsDir = defaultSessionsDir(), dshSessionId = '') {
  const filePath = sessionIndexFilePath(sessionsDir, dshSessionId);
  if (filePath === null) {
    return normalizeSessionIndex(null, '');
  }
  try {
    const text = await readFile(filePath, 'utf8');
    return normalizeSessionIndex(JSON.parse(text), dshSessionId);
  } catch {
    return normalizeSessionIndex(null, dshSessionId);
  }
}

/**
 * Read all persisted session indexes from `sessionsDir` (used for global list / detail fallback).
 * @param {string} [sessionsDir]
 * @returns {Promise<Array<{ version: number, dshSessionId: string, updatedAt: number, runs: Record<string, Record<string, any>> }>>}
 */
export async function readAllSessionIndexes(sessionsDir = defaultSessionsDir()) {
  const resolvedDir = resolve(sessionsDir || defaultSessionsDir());
  let fileNames = [];
  try {
    fileNames = (await readdir(resolvedDir)).filter((name) => name.endsWith('.json'));
  } catch (err) {
    if (err && err.code === 'ENOENT') return [];
    return [];
  }
  const results = [];
  for (const name of fileNames) {
    const full = join(resolvedDir, name);
    try {
      const text = await readFile(full, 'utf8');
      const parsed = normalizeSessionIndex(JSON.parse(text));
      if (Object.keys(parsed.runs).length > 0) {
        results.push(parsed);
      }
    } catch {
      // Ignore corrupt or transiently vanishing index files.
    }
  }
  return results;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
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
 * Atomically upsert one or more compact turn records into a DSH session's permanent index.
 * Entries in the session index are never evicted by raw-trace cleanup.
 * @param {string} sessionsDir
 * @param {string} dshSessionId
 * @param {Array<Record<string, any>>} records
 * @param {() => number} [nowFn]
 */
export function upsertSessionRuns(
  sessionsDir = defaultSessionsDir(),
  dshSessionId = '',
  records = [],
  nowFn = () => Date.now(),
) {
  const filePath = sessionIndexFilePath(sessionsDir, dshSessionId);
  if (filePath === null || !Array.isArray(records) || records.length === 0) {
    return Promise.resolve(0);
  }
  const cleanSessionId = dshSessionId.trim();
  const prev = writeQueues.get(filePath) || Promise.resolve();

  const task = prev
    .catch(() => {})
    .then(async () => {
      const current = await readSessionIndex(sessionsDir, cleanSessionId);
      let changed = 0;
      const now = nowFn();
      for (const rec of records) {
        if (!rec || typeof rec !== 'object' || typeof rec.id !== 'string' || rec.id.trim() === '') continue;
        const id = rec.id.trim();
        const existing = current.runs[id];
        const nextEntry = {
          ...existing,
          ...rec,
          id,
          dshSessionId: cleanSessionId,
          indexedAt: existing?.indexedAt ?? now,
          updatedAt: now,
        };
        current.runs[id] = nextEntry;
        changed += 1;
      }
      if (changed === 0) return 0;

      const payload = {
        version: SESSION_INDEX_VERSION,
        dshSessionId: cleanSessionId,
        updatedAt: now,
        runs: current.runs,
      };
      const dir = dirname(filePath);
      await mkdir(dir, { recursive: true });
      const tmpPath = `${filePath}.${process.pid}.${now}.${randomBytes(4).toString('hex')}.tmp`;
      try {
        await writeFile(tmpPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
        await atomicReplace(tmpPath, filePath);
      } catch (err) {
        await unlink(tmpPath).catch(() => {});
        throw err;
      }
      return changed;
    });

  const tail = task.finally(() => {
    if (writeQueues.get(filePath) === tail) {
      writeQueues.delete(filePath);
    }
  });
  writeQueues.set(filePath, tail);
  return task;
}

/**
 * Look up a single run record from the permanent session index tier.
 * Uses O(1) direct session-file lookup when `dshSessionId` is provided, with
 * a fallback scan across all session index files when omitted or missing.
 * @param {string} sessionsDir
 * @param {string} runId
 * @param {string} [dshSessionId]
 * @returns {Promise<Record<string, any> | null>}
 */
export async function findIndexedRun(sessionsDir = defaultSessionsDir(), runId = '', dshSessionId = '') {
  if (typeof runId !== 'string' || runId.trim() === '') return null;
  const id = runId.trim();
  if (typeof dshSessionId === 'string' && dshSessionId.trim() !== '') {
    const idx = await readSessionIndex(sessionsDir, dshSessionId.trim());
    if (Object.prototype.hasOwnProperty.call(idx.runs, id)) {
      return idx.runs[id];
    }
  }
  const all = await readAllSessionIndexes(sessionsDir);
  for (const idx of all) {
    if (Object.prototype.hasOwnProperty.call(idx.runs, id)) {
      return idx.runs[id];
    }
  }
  return null;
}
