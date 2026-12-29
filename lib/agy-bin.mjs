import { spawnSync } from 'node:child_process';
import { constants as fsConstants, accessSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

/**
 * Check whether a candidate binary path exists and (on POSIX) is executable.
 * @param {string} filePath
 * @returns {boolean}
 */
function isRunnableFile(filePath) {
  if (typeof filePath !== 'string' || filePath.trim() === '') return false;
  try {
    if (!existsSync(filePath)) return false;
    if (process.platform !== 'win32') {
      accessSync(filePath, fsConstants.X_OK);
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Return platform-specific default candidate paths for the `agy` binary.
 * @returns {string[]}
 */
export function platformAgyCandidates() {
  const home = homedir();
  if (process.platform === 'win32') {
    const candidates = [];
    if (process.env.LOCALAPPDATA) {
      candidates.push(join(process.env.LOCALAPPDATA, 'agy', 'bin', 'agy.exe'));
    }
    candidates.push(join(home, 'AppData', 'Local', 'agy', 'bin', 'agy.exe'));
    candidates.push(join(home, '.agy', 'bin', 'agy.exe'));
    if (process.env.USERPROFILE) {
      candidates.push(join(process.env.USERPROFILE, '.agy', 'bin', 'agy.exe'));
      candidates.push(join(process.env.USERPROFILE, 'AppData', 'Local', 'agy', 'bin', 'agy.exe'));
    }
    return [...new Set(candidates)];
  }
  return [...new Set([
    join(home, '.local', 'bin', 'agy'),
    join(home, '.antigravity', 'bin', 'agy'),
    join(home, '.agy', 'bin', 'agy'),
    '/usr/local/bin/agy',
  ])];
}

/**
 * Look up `agy` on PATH via `where` (Windows) or `which` (POSIX).
 * @returns {string | null}
 */
function findAgyOnPath() {
  const cmd = process.platform === 'win32' ? 'where' : 'which';
  try {
    const res = spawnSync(cmd, ['agy'], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 3000,
    });
    if (res.status !== 0 || typeof res.stdout !== 'string') return null;
    const lines = res.stdout.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    for (const line of lines) {
      if (isRunnableFile(line)) return line;
    }
  } catch {
    // Ignore PATH lookup errors; caller handles null result.
  }
  return null;
}

/**
 * Resolve the `agy` binary path: explicit arg -> DSH_AGY_BIN -> platform candidates -> PATH.
 * @param {string} [explicitBin]
 * @returns {{ bin: string | null, searched: string[] }}
 */
export function resolveAgyBin(explicitBin) {
  const searched = [];
  if (typeof explicitBin === 'string' && explicitBin.trim() !== '') {
    const trimmed = explicitBin.trim();
    searched.push(`config:${trimmed}`);
    if (isRunnableFile(trimmed)) return { bin: trimmed, searched };
  }

  const envBin = process.env.DSH_AGY_BIN;
  if (typeof envBin === 'string' && envBin.trim() !== '') {
    const trimmed = envBin.trim();
    searched.push(`DSH_AGY_BIN=${trimmed}`);
    if (isRunnableFile(trimmed)) return { bin: trimmed, searched };
  }

  for (const candidate of platformAgyCandidates()) {
    searched.push(candidate);
    if (isRunnableFile(candidate)) return { bin: candidate, searched };
  }

  searched.push(process.platform === 'win32' ? 'PATH (where agy)' : 'PATH (which agy)');
  const fromPath = findAgyOnPath();
  if (fromPath !== null) return { bin: fromPath, searched };

  return { bin: null, searched };
}

/**
 * Default base state directory for dsh-agy-subagent persistent data (runs & settings).
 * @returns {string}
 */
export function defaultStateDir() {
  if (typeof process.env.DSH_AGY_STATE_DIR === 'string' && process.env.DSH_AGY_STATE_DIR.trim() !== '') {
    return process.env.DSH_AGY_STATE_DIR.trim();
  }
  return join(homedir(), '.dsh', 'agy-subagent');
}

/**
 * Default directory holding per-run raw JSONL trace logs (cold tier).
 * @returns {string}
 */
export function defaultRunsDir() {
  if (typeof process.env.DSH_AGY_RUNS_DIR === 'string' && process.env.DSH_AGY_RUNS_DIR.trim() !== '') {
    return process.env.DSH_AGY_RUNS_DIR.trim();
  }
  return join(defaultStateDir(), 'runs');
}

/**
 * Default directory holding permanent lightweight per-DSH-session turn indexes (hot tier).
 * @returns {string}
 */
export function defaultSessionsDir() {
  if (typeof process.env.DSH_AGY_SESSIONS_DIR === 'string' && process.env.DSH_AGY_SESSIONS_DIR.trim() !== '') {
    return process.env.DSH_AGY_SESSIONS_DIR.trim();
  }
  return join(defaultStateDir(), 'sessions');
}

/**
 * Default file path holding persisted model / thought_level preferences.
 * @returns {string}
 */
export function defaultSettingsPath() {
  if (typeof process.env.DSH_AGY_SETTINGS_PATH === 'string' && process.env.DSH_AGY_SETTINGS_PATH.trim() !== '') {
    return process.env.DSH_AGY_SETTINGS_PATH.trim();
  }
  return join(defaultStateDir(), 'settings.json');
}

/**
 * Default file path holding persistent DSH-session -> AGY-session bindings.
 * @returns {string}
 */
export function defaultBindingsPath() {
  if (typeof process.env.DSH_AGY_BINDINGS_PATH === 'string' && process.env.DSH_AGY_BINDINGS_PATH.trim() !== '') {
    return process.env.DSH_AGY_BINDINGS_PATH.trim();
  }
  return join(defaultStateDir(), 'bindings.json');
}
