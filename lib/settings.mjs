import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { defaultSettingsPath } from './agy-bin.mjs';

export const CONFIG_VALUE_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

export const DEFAULT_MODEL_OPTIONS = Object.freeze([
  Object.freeze({ value: 'gemini-4-neon', name: 'Gemini Neon' }),
  Object.freeze({ value: 'gemini-4-carbon', name: 'Gemini Carbon' }),
  Object.freeze({ value: 'gemini-helium', name: 'Gemini Helium' }),
  Object.freeze({ value: 'gemini-4-hydrogen', name: 'Gemini Hydrogen' }),
  Object.freeze({ value: 'gemini-pro-orchestrator-neon', name: 'Orchestrator (Neon)' }),
  Object.freeze({ value: 'gemini-pro-orchestrator', name: 'Orchestrator (Carbon)' }),
  Object.freeze({ value: 'claude-opus-5-5', name: 'Claude Opus 5.5' }),
  Object.freeze({ value: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5' }),
]);

export const DEFAULT_THOUGHT_LEVEL_OPTIONS = Object.freeze([
  Object.freeze({ value: 'low', name: 'Low' }),
  Object.freeze({ value: 'medium', name: 'Medium' }),
  Object.freeze({ value: 'high', name: 'High' }),
  Object.freeze({ value: 'xhigh', name: 'Extra' }),
]);

export const MAX_RUNS_BYTES_CEILING = 100 * 1024 * 1024 * 1024; // 100 GiB

export const DEFAULT_MAX_RUNS_BYTES_OPTIONS = Object.freeze([
  Object.freeze({ value: 50 * 1024 * 1024, label: '50 MB' }),
  Object.freeze({ value: 100 * 1024 * 1024, label: '100 MB' }),
  Object.freeze({ value: 200 * 1024 * 1024, label: '200 MB' }),
  Object.freeze({ value: 500 * 1024 * 1024, label: '500 MB' }),
  Object.freeze({ value: 1024 * 1024 * 1024, label: '1 GB' }),
  Object.freeze({ value: 2 * 1024 * 1024 * 1024, label: '2 GB' }),
  Object.freeze({ value: 0, label: 'Unlimited' }),
]);

const writeQueues = new Map();

/**
 * Validate a single ACP config option value (`null` or empty string means default/unset).
 * @param {unknown} val
 * @param {string} fieldName
 * @returns {{ ok: true, value: string | null } | { ok: false, error: string }}
 */
export function validateConfigValue(val, fieldName = 'value') {
  if (val === null || val === undefined) {
    return { ok: true, value: null };
  }
  if (typeof val !== 'string') {
    return { ok: false, error: `invalid ${fieldName}: expected string or null` };
  }
  const trimmed = val.trim();
  if (trimmed === '') {
    return { ok: true, value: null };
  }
  if (!CONFIG_VALUE_RE.test(trimmed)) {
    return { ok: false, error: `invalid ${fieldName}: unsupported characters or length` };
  }
  return { ok: true, value: trimmed };
}

/**
 * Validate `maxRunsBytes` preference (`null`/empty = default, `0` = unlimited, positive integer = byte cap).
 * @param {unknown} val
 * @returns {{ ok: true, value: number | null } | { ok: false, error: string }}
 */
export function validateMaxRunsBytes(val) {
  if (val === null || val === undefined || val === '') {
    return { ok: true, value: null };
  }
  const num = typeof val === 'number' ? val : (typeof val === 'string' && val.trim() !== '' ? Number(val.trim()) : NaN);
  if (!Number.isFinite(num) || !Number.isInteger(num) || num < 0 || num > MAX_RUNS_BYTES_CEILING) {
    return { ok: false, error: 'invalid maxRunsBytes: expected null, 0 (unlimited), or positive integer bytes' };
  }
  return { ok: true, value: num };
}

/**
 * Normalize an arbitrary parsed settings object into a safe structure.
 * @param {unknown} raw
 * @returns {{ model: string | null, thoughtLevel: string | null, maxRunsBytes: number | null, updatedAt: number | null }}
 */
export function normalizeSettings(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { model: null, thoughtLevel: null, maxRunsBytes: null, updatedAt: null };
  }
  const modelRes = validateConfigValue(raw.model, 'model');
  const rawThought = raw.thoughtLevel !== undefined ? raw.thoughtLevel : raw.thought_level;
  const thoughtRes = validateConfigValue(rawThought, 'thoughtLevel');
  const maxBytesRes = validateMaxRunsBytes(raw.maxRunsBytes);
  const updatedAt = typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt)
    ? raw.updatedAt
    : null;
  return {
    model: modelRes.ok ? modelRes.value : null,
    thoughtLevel: thoughtRes.ok ? thoughtRes.value : null,
    maxRunsBytes: maxBytesRes.ok ? maxBytesRes.value : null,
    updatedAt,
  };
}

/**
 * Synchronously read persisted settings (corrupted or missing file falls back to defaults).
 * @param {string} [settingsPath]
 * @returns {{ model: string | null, thoughtLevel: string | null, maxRunsBytes: number | null, updatedAt: number | null }}
 */
export function readSettingsSync(settingsPath = defaultSettingsPath()) {
  try {
    const text = readFileSync(settingsPath, 'utf8');
    const parsed = JSON.parse(text);
    return normalizeSettings(parsed);
  } catch {
    return { model: null, thoughtLevel: null, maxRunsBytes: null, updatedAt: null };
  }
}

/**
 * Asynchronously read persisted settings (corrupted or missing file falls back to defaults).
 * @param {string} [settingsPath]
 * @returns {Promise<{ model: string | null, thoughtLevel: string | null, maxRunsBytes: number | null, updatedAt: number | null }>}
 */
export async function readSettings(settingsPath = defaultSettingsPath()) {
  try {
    const text = await readFile(settingsPath, 'utf8');
    const parsed = JSON.parse(text);
    return normalizeSettings(parsed);
  } catch {
    return { model: null, thoughtLevel: null, maxRunsBytes: null, updatedAt: null };
  }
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
 * Atomically persist settings to disk with per-path write serialization.
 * @param {string} settingsPath
 * @param {{ model?: string | null, thoughtLevel?: string | null, maxRunsBytes?: number | null }} patch
 * @param {() => number} [nowFn]
 * @returns {Promise<{ model: string | null, thoughtLevel: string | null, maxRunsBytes: number | null, updatedAt: number }>}
 */
export function writeSettings(settingsPath = defaultSettingsPath(), patch = {}, nowFn = () => Date.now()) {
  const resolvedPath = resolve(settingsPath);
  const prev = writeQueues.get(resolvedPath) || Promise.resolve();

  const task = prev
    .catch(() => {})
    .then(async () => {
      const current = await readSettings(resolvedPath);
      const next = {
        model: Object.prototype.hasOwnProperty.call(patch, 'model') ? patch.model : current.model,
        thoughtLevel: Object.prototype.hasOwnProperty.call(patch, 'thoughtLevel') ? patch.thoughtLevel : current.thoughtLevel,
        maxRunsBytes: Object.prototype.hasOwnProperty.call(patch, 'maxRunsBytes') ? patch.maxRunsBytes : current.maxRunsBytes,
        updatedAt: nowFn(),
      };
      const normalized = {
        ...normalizeSettings(next),
        updatedAt: next.updatedAt,
      };
      const dir = dirname(resolvedPath);
      await mkdir(dir, { recursive: true });
      const tmpPath = `${resolvedPath}.${process.pid}.${Date.now()}.${randomBytes(4).toString('hex')}.tmp`;
      const payload = `${JSON.stringify(normalized, null, 2)}\n`;
      try {
        await writeFile(tmpPath, payload, 'utf8');
        await atomicReplace(tmpPath, resolvedPath);
      } catch (err) {
        await unlink(tmpPath).catch(() => {});
        throw err;
      }
      return normalized;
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
 * Normalize an ACP config option's `options` array (supports both flat and grouped options).
 * @param {unknown} rawOptions
 * @returns {Array<{ value: string, name: string, description?: string }>}
 */
function flattenSelectOptions(rawOptions) {
  if (!Array.isArray(rawOptions)) return [];
  const out = [];
  const seen = new Set();
  const pushOption = (opt) => {
    if (!opt || typeof opt !== 'object') return;
    if (typeof opt.value !== 'string' || opt.value.trim() === '') return;
    const value = opt.value.trim();
    if (seen.has(value)) return;
    seen.add(value);
    const name = typeof opt.name === 'string' && opt.name.trim() !== '' ? opt.name.trim() : value;
    const item = { value, name };
    if (typeof opt.description === 'string' && opt.description.trim() !== '') {
      item.description = opt.description.trim();
    }
    out.push(item);
  };
  for (const entry of rawOptions) {
    if (!entry || typeof entry !== 'object') continue;
    if (Array.isArray(entry.options)) {
      for (const nested of entry.options) pushOption(nested);
    } else {
      pushOption(entry);
    }
  }
  return out;
}

/**
 * Extract current values & select options for `model` and `thought_level` from ACP `configOptions`.
 * @param {unknown} configOptions
 * @returns {{
 *   model?: string,
 *   thoughtLevel?: string,
 *   modelOptions: Array<{ value: string, name: string, description?: string }>,
 *   thoughtLevelOptions: Array<{ value: string, name: string, description?: string }>,
 * }}
 */
export function extractConfigFromOptions(configOptions) {
  const out = {
    model: undefined,
    thoughtLevel: undefined,
    modelOptions: [],
    thoughtLevelOptions: [],
  };
  if (!Array.isArray(configOptions)) return out;

  for (const opt of configOptions) {
    if (!opt || typeof opt !== 'object') continue;
    const isModel = opt.id === 'model' || opt.category === 'model';
    const isThought = opt.id === 'thought_level' || opt.category === 'thought_level';
    if (isModel) {
      if (typeof opt.currentValue === 'string' && opt.currentValue.trim() !== '') {
        out.model = opt.currentValue.trim();
      }
      const parsed = flattenSelectOptions(opt.options);
      if (parsed.length > 0) out.modelOptions = parsed;
    } else if (isThought) {
      if (typeof opt.currentValue === 'string' && opt.currentValue.trim() !== '') {
        out.thoughtLevel = opt.currentValue.trim();
      }
      const parsed = flattenSelectOptions(opt.options);
      if (parsed.length > 0) out.thoughtLevelOptions = parsed;
    }
  }
  return out;
}

/**
 * Extract model / thought_level option catalog and AGY defaults from a run's JSONL events.
 * @param {Array<Record<string, unknown>>} events
 * @returns {{
 *   models: Array<{ value: string, name: string, description?: string }>,
 *   thoughtLevels: Array<{ value: string, name: string, description?: string }>,
 *   defaults: { model: string | null, thoughtLevel: string | null },
 * } | null}
 */
export function extractCatalogFromEvents(events) {
  if (!Array.isArray(events) || events.length === 0) return null;
  let models = [];
  let thoughtLevels = [];
  let defaultModel = null;
  let defaultThoughtLevel = null;

  for (const ev of events) {
    if (!ev || typeof ev !== 'object') continue;
    if ((ev.type === 'session_new' || ev.type === 'session_resume') && ev.result && typeof ev.result === 'object') {
      const cfg = extractConfigFromOptions(ev.result.configOptions);
      if (cfg.modelOptions.length > 0) models = cfg.modelOptions;
      if (cfg.thoughtLevelOptions.length > 0) thoughtLevels = cfg.thoughtLevelOptions;
      if (cfg.model && defaultModel === null) defaultModel = cfg.model;
      if (cfg.thoughtLevel && defaultThoughtLevel === null) defaultThoughtLevel = cfg.thoughtLevel;
    } else if (ev.type === 'config_applied' && Array.isArray(ev.configOptions)) {
      const cfg = extractConfigFromOptions(ev.configOptions);
      if (cfg.modelOptions.length > 0) models = cfg.modelOptions;
      if (cfg.thoughtLevelOptions.length > 0) thoughtLevels = cfg.thoughtLevelOptions;
    } else if (
      ev.type === 'update'
      && ev.update
      && typeof ev.update === 'object'
      && ev.update.sessionUpdate === 'config_option_update'
      && Array.isArray(ev.update.configOptions)
    ) {
      const cfg = extractConfigFromOptions(ev.update.configOptions);
      if (cfg.modelOptions.length > 0) models = cfg.modelOptions;
      if (cfg.thoughtLevelOptions.length > 0) thoughtLevels = cfg.thoughtLevelOptions;
    }
  }

  if (models.length === 0 && thoughtLevels.length === 0) return null;
  return {
    models: models.length > 0 ? models : DEFAULT_MODEL_OPTIONS.map((o) => ({ ...o })),
    thoughtLevels: thoughtLevels.length > 0 ? thoughtLevels : DEFAULT_THOUGHT_LEVEL_OPTIONS.map((o) => ({ ...o })),
    defaults: {
      model: defaultModel,
      thoughtLevel: defaultThoughtLevel,
    },
  };
}

/**
 * Return the built-in fallback catalog used before any `session/new` run has been observed.
 */
export function buildFallbackCatalog() {
  return {
    models: DEFAULT_MODEL_OPTIONS.map((o) => ({ ...o })),
    thoughtLevels: DEFAULT_THOUGHT_LEVEL_OPTIONS.map((o) => ({ ...o })),
    defaults: {
      model: null,
      thoughtLevel: null,
    },
    catalogSource: 'default',
  };
}
