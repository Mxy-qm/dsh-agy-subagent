import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import {
  accessSync,
  appendFileSync,
  constants as fsConstants,
  mkdirSync,
  statSync,
} from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import {
  defaultBindingsPath,
  defaultRunsDir,
  defaultSettingsPath,
  resolveAgyBin,
} from './agy-bin.mjs';
import { deleteBinding, getBinding, sameCwd, upsertBinding } from './bindings.mjs';
import { extractConfigFromOptions, readSettings } from './settings.mjs';

export const ACP_PROTOCOL_VERSION = 1;
export const DEFAULT_MAX_RUNS_BYTES = 200 * 1024 * 1024;
export const DEFAULT_CONFIG_TIMEOUT_MS = 8_000;
export const DEFAULT_DISPOSE_EOF_GRACE_MS = 6_000;
export const DEFAULT_DISPOSE_GRACE_MS = 3_000;
export const DEFAULT_CANCEL_EOF_GRACE_MS = 1_000;

const MAX_DIAGNOSTIC_BYTES = 4_096;
const DIAGNOSTIC_TRUNCATION_SUFFIX = '\n[diagnostic truncated]';
const SENSITIVE_ENV_RE = /KEY|PASSWORD|SECRET|TOKEN/i;
const utf8Encoder = new TextEncoder();
const utf8Decoder = new TextDecoder();

/**
 * Truncate diagnostic text to at most 4096 UTF-8 bytes without splitting code points.
 * @param {string} text
 * @returns {string}
 */
function limitDiagnostic(text) {
  const bytes = utf8Encoder.encode(String(text || ''));
  if (bytes.byteLength <= MAX_DIAGNOSTIC_BYTES) return String(text || '');
  const suffixBytes = utf8Encoder.encode(DIAGNOSTIC_TRUNCATION_SUFFIX).byteLength;
  let prefixBytes = Math.max(0, MAX_DIAGNOSTIC_BYTES - suffixBytes);
  while (prefixBytes > 0 && ((bytes[prefixBytes] & 0b1100_0000) === 0b1000_0000)) {
    prefixBytes -= 1;
  }
  return utf8Decoder.decode(bytes.subarray(0, prefixBytes)) + DIAGNOSTIC_TRUNCATION_SUFFIX;
}

/**
 * Extract the DSH session ID from a `SubagentStartRequest` parent Agent.
 * @param {any} request
 * @returns {string | null}
 */
export function extractDshSessionId(request) {
  const parent = request?.parent;
  const candidates = [
    request?.dshSessionId,
    parent && typeof parent === 'object' ? parent.session?.id : undefined,
    parent && typeof parent === 'object' ? parent.session?.header?.id : undefined,
    parent && typeof parent === 'object' ? parent.sessionId : undefined,
    parent && typeof parent === 'object' ? parent.id : undefined,
  ];
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim() !== '') return c.trim();
  }
  return null;
}

/**
 * Validate that `cwd` is an absolute, accessible existing directory.
 * @param {unknown} cwd
 * @returns {string}
 */
export function assertUsableCwd(cwd) {
  if (typeof cwd !== 'string' || cwd.trim() === '' || !isAbsolute(cwd)) {
    throw new Error(`subagent-agy: child cwd must be an absolute path: ${String(cwd)}`);
  }
  try {
    if (!statSync(cwd).isDirectory()) {
      throw new Error(`subagent-agy: child cwd is not a directory: ${cwd}`);
    }
    accessSync(cwd, fsConstants.X_OK);
  } catch (err) {
    if (err?.message?.startsWith('subagent-agy:')) throw err;
    throw new Error(`subagent-agy: child cwd is not an accessible directory: ${cwd}`);
  }
  return cwd;
}

/**
 * Convert DSH `ContentBlock[]` (or raw string) to ACP prompt blocks.
 * @param {unknown} prompt
 * @returns {Array<{ type: 'text', text: string }>}
 */
export function toAcpPrompt(prompt) {
  if (typeof prompt === 'string') {
    return [{ type: 'text', text: prompt }];
  }
  if (!Array.isArray(prompt)) return [];
  const blocks = [];
  for (const block of prompt) {
    if (block && typeof block === 'object' && block.type === 'text' && typeof block.text === 'string') {
      blocks.push({ type: 'text', text: block.text });
    }
  }
  return blocks;
}

/**
 * Extract plain display text from ACP prompt blocks.
 * @param {Array<{ type?: string, text?: string }>} blocks
 * @returns {string}
 */
function promptBlocksToText(blocks) {
  const parts = [];
  for (const b of blocks) {
    if (b && b.type === 'text' && typeof b.text === 'string') parts.push(b.text);
  }
  return parts.join('\n');
}

/**
 * Map an ACP `StopReason` to the DSH `SubagentStopReason` vocabulary.
 * @param {unknown} reason
 * @returns {'completed' | 'aborted' | 'error' | 'max-tokens' | 'refusal'}
 */
export function mapAcpStopReason(reason) {
  switch (reason) {
    case 'end_turn':
      return 'completed';
    case 'max_tokens':
      return 'max-tokens';
    case 'refusal':
      return 'refusal';
    case 'cancelled':
      return 'aborted';
    default:
      return 'error';
  }
}

/**
 * Keep useful metadata from `session/new` or `session/resume` response without unbounded blobs.
 * @param {unknown} result
 * @returns {Record<string, unknown>}
 */
function compactSessionResult(result) {
  if (!result || typeof result !== 'object') return {};
  const out = {};
  for (const key of ['sessionId', 'models', 'modes', 'configOptions', 'availableModels', '_meta']) {
    if (result[key] !== undefined) out[key] = result[key];
  }
  return out;
}

/**
 * Extract plain text from an ACP `agent_message_chunk` content payload.
 * @param {unknown} content
 * @returns {string}
 */
function acpContentText(content) {
  if (!content || typeof content !== 'object') return '';
  return content.type === 'text' && typeof content.text === 'string' ? content.text : '';
}

/**
 * Create a lightweight JSONL run logger writing to `<runsDir>/<runId>.jsonl`.
 * Raw trace retention is managed by the host's hot/cold tiering service (index-before-evict).
 * @param {string} runsDir
 * @param {() => number} nowFn
 */
function createRunLogger(runsDir, nowFn) {
  const runId = `${String(nowFn()).padStart(13, '0')}-${process.pid}-${randomBytes(3).toString('hex')}`;
  const logFileName = `${runId}.jsonl`;
  const logFile = join(runsDir, logFileName);
  let ready = false;
  let broken = false;

  try {
    mkdirSync(runsDir, { recursive: true });
    ready = true;
  } catch {
    ready = false;
  }

  const append = (entry) => {
    if (!ready || broken) return;
    try {
      appendFileSync(logFile, `${JSON.stringify(entry)}\n`, 'utf8');
    } catch {
      broken = true;
    }
  };

  return { runId, logFile, append };
}

/**
 * Build a scrubbed parent env for fallback `node:child_process.spawn`, stripping
 * credential-like names, ambient `DSH_*`, and `ELECTRON_RUN_AS_NODE`.
 * @param {Record<string, string | undefined>} [extraEnv]
 * @returns {NodeJS.ProcessEnv}
 */
function buildFallbackChildEnv(extraEnv) {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v === undefined) continue;
    if (k.toUpperCase() === 'ELECTRON_RUN_AS_NODE') continue;
    if (SENSITIVE_ENV_RE.test(k)) continue;
    if (k.toUpperCase().startsWith('DSH_')) continue;
    env[k] = v;
  }
  if (extraEnv && typeof extraEnv === 'object') {
    for (const [k, v] of Object.entries(extraEnv)) {
      if (v === undefined) delete env[k];
      else env[k] = v;
    }
  }
  return env;
}

/**
 * Fallback local spawner implementing the same handle contract as DSH's `ctx.subprocess.spawn`.
 * @param {{ argv: string[], cwd: string, graceMs: number, env?: Record<string, string | undefined> }} spec
 */
function spawnLocalSubprocess(spec) {
  const [command, ...args] = spec.argv;
  const child = spawn(command, args, {
    cwd: spec.cwd,
    env: buildFallbackChildEnv(spec.env),
    stdio: ['pipe', 'pipe', 'inherit'],
    windowsHide: true,
  });

  let closed = false;
  let terminated = false;
  let killTimer = null;
  const exitWaiters = new Set();

  const notifyExit = () => {
    closed = true;
    if (killTimer !== null) {
      clearTimeout(killTimer);
      killTimer = null;
    }
    for (const resolveWaiter of exitWaiters) resolveWaiter(true);
    exitWaiters.clear();
  };

  const done = new Promise((resolveDone, rejectDone) => {
    let settled = false;
    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      notifyExit();
      rejectDone(err);
    });
    child.on('close', (exitCode, signal) => {
      if (settled) return;
      settled = true;
      notifyExit();
      resolveDone({ exitCode: exitCode ?? null, signal: signal ?? null });
    });
  });
  done.catch(() => {});

  const terminate = () => {
    if (closed || terminated) return;
    terminated = true;
    if (process.platform === 'win32') {
      if (typeof child.pid === 'number' && child.pid > 0) {
        try {
          const killer = spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
            stdio: 'ignore',
            windowsHide: true,
          });
          killer.on('error', () => {
            try { child.kill(); } catch {}
          });
        } catch {
          try { child.kill(); } catch {}
        }
      } else {
        try { child.kill(); } catch {}
      }
      return;
    }
    try { child.kill('SIGTERM'); } catch {}
    killTimer = setTimeout(() => {
      killTimer = null;
      if (!closed) {
        try { child.kill('SIGKILL'); } catch {}
      }
    }, Math.max(100, spec.graceMs || DEFAULT_DISPOSE_GRACE_MS));
    if (typeof killTimer.unref === 'function') killTimer.unref();
  };

  const waitForExit = (signal) => {
    if (closed) return Promise.resolve(true);
    if (signal?.aborted) return Promise.resolve(false);
    return new Promise((resolveWaiter) => {
      const onDone = (val) => {
        if (signal) signal.removeEventListener('abort', onAbort);
        exitWaiters.delete(onDone);
        resolveWaiter(val);
      };
      const onAbort = () => onDone(false);
      exitWaiters.add(onDone);
      if (signal) signal.addEventListener('abort', onAbort, { once: true });
    });
  };

  return {
    pid: child.pid ?? null,
    stdin: child.stdin,
    stdout: child.stdout,
    done,
    terminate,
    waitForExit,
  };
}

/**
 * Create a lightweight JSON-RPC 2.0 over NDJSON client bound to child stdin/stdout.
 * @param {import('node:stream').Writable} stdin
 * @param {import('node:stream').Readable} stdout
 * @param {{
 *   onNotification?: (method: string, params: any) => void,
 *   onRequest?: (method: string, params: any) => Promise<any> | any,
 * }} handlers
 */
function createJsonRpcClient(stdin, stdout, handlers = {}) {
  const decoder = new StringDecoder('utf8');
  let buffer = '';
  let nextId = 0;
  let closed = false;
  let closeError = null;
  const pending = new Map();
  const swallowedIds = new Set();

  const writeJson = (obj) => {
    if (closed || !stdin || stdin.destroyed) return false;
    try {
      stdin.write(`${JSON.stringify(obj)}\n`);
      return true;
    } catch {
      return false;
    }
  };

  const failAllPending = (err) => {
    if (closed) return;
    closed = true;
    closeError = err;
    for (const [key, entry] of pending.entries()) {
      pending.delete(key);
      if (entry.timer !== null) clearTimeout(entry.timer);
      entry.reject(err);
    }
  };

  const handleLine = (line) => {
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;

    const hasId = typeof msg.id === 'string' || typeof msg.id === 'number';
    const hasResultOrError = msg.result !== undefined || msg.error !== undefined;

    if (hasId && hasResultOrError) {
      const key = JSON.stringify(msg.id);
      if (swallowedIds.has(key)) {
        swallowedIds.delete(key);
        return;
      }
      const entry = pending.get(key);
      if (!entry) return;
      pending.delete(key);
      if (entry.timer !== null) clearTimeout(entry.timer);
      if (msg.error !== undefined) {
        const err = new Error(msg.error?.message || `JSON-RPC error on ${entry.method}`);
        err.rpcError = msg.error;
        err.code = msg.error?.code;
        entry.reject(err);
      } else {
        entry.resolve(msg.result);
      }
      return;
    }

    if (hasId && typeof msg.method === 'string') {
      Promise.resolve()
        .then(() => handlers.onRequest?.(msg.method, msg.params))
        .then(
          (result) => {
            writeJson({ jsonrpc: '2.0', id: msg.id, result: result ?? null });
          },
          (err) => {
            writeJson({
              jsonrpc: '2.0',
              id: msg.id,
              error: { code: -32603, message: err?.message || String(err) },
            });
          },
        );
      return;
    }

    if (!hasId && typeof msg.method === 'string') {
      try {
        handlers.onNotification?.(msg.method, msg.params);
      } catch {
        // Notification handlers must never crash transport loop.
      }
    }
  };

  const drainLines = () => {
    let idx = buffer.indexOf('\n');
    while (idx !== -1) {
      const line = buffer.slice(0, idx).replace(/\r$/, '');
      buffer = buffer.slice(idx + 1);
      if (line.trim() !== '') handleLine(line);
      idx = buffer.indexOf('\n');
    }
  };

  stdin.on('error', () => {
    // Ignore EPIPE when child exits before stdin closes.
  });

  stdout.on('data', (chunk) => {
    buffer += decoder.write(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    drainLines();
  });

  stdout.on('end', () => {
    buffer += decoder.end();
    drainLines();
    const tail = buffer.replace(/\r$/, '');
    buffer = '';
    if (tail.trim() !== '') handleLine(tail);
    failAllPending(new Error('ACP process closed stdout'));
  });

  stdout.on('error', (err) => {
    failAllPending(err instanceof Error ? err : new Error(String(err)));
  });

  const request = (method, params, options = {}) => {
    if (closed) {
      return Promise.reject(closeError || new Error('ACP transport is closed'));
    }
    nextId += 1;
    const id = nextId;
    const key = JSON.stringify(id);
    const timeoutMs = options.timeoutMs;

    return new Promise((resolvePromise, rejectPromise) => {
      let timer = null;
      if (typeof timeoutMs === 'number' && Number.isFinite(timeoutMs) && timeoutMs > 0) {
        timer = setTimeout(() => {
          const existing = pending.get(key);
          if (!existing) return;
          pending.delete(key);
          swallowedIds.add(key);
          const err = new Error(`${method} timed out after ${timeoutMs}ms`);
          err.isTimeout = true;
          rejectPromise(err);
        }, timeoutMs);
        if (typeof timer.unref === 'function') timer.unref();
      }

      pending.set(key, { method, resolve: resolvePromise, reject: rejectPromise, timer });

      const sent = writeJson({ jsonrpc: '2.0', id, method, params });
      if (!sent) {
        pending.delete(key);
        if (timer !== null) clearTimeout(timer);
        rejectPromise(new Error(`failed to write ${method} to ACP stdin`));
      }
    });
  };

  const notify = (method, params) => writeJson({ jsonrpc: '2.0', method, params });

  const isClosed = () => closed;

  return { request, notify, isClosed, close: failAllPending };
}

/**
 * Wait for a child handle to exit within `ms` milliseconds.
 * @param {{ waitForExit: (signal?: AbortSignal) => Promise<boolean> }} child
 * @param {number} ms
 * @returns {Promise<boolean>}
 */
async function waitExitWithin(child, ms) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(50, ms));
  if (typeof timer.unref === 'function') timer.unref();
  try {
    return await child.waitForExit(controller.signal);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Create the native AGY `SubagentProvider` with persistent per-DSH-session AGY ACP session binding.
 *
 * Concurrency policy:
 * - Different DSH sessions run in parallel with independent bindings and processes.
 * - Multiple concurrent calls within the SAME DSH session are serialized FIFO so
 *   each turn flushes AGY session state to disk before the next turn calls `session/resume`.
 *
 * @param {{
 *   providerName?: string,
 *   permission?: 'allow' | 'reject',
 *   agyBin?: string,
 *   agyArgs?: string[],
 *   env?: Record<string, string | undefined>,
 *   runsDir?: string,
 *   settingsPath?: string,
 *   bindingsPath?: string,
 *   keepRuns?: number,
 *   configTimeoutMs?: number,
 *   disposeEofGraceMs?: number,
 *   disposeGraceMs?: number,
 *   getSubprocess?: () => { spawn: Function } | undefined,
 *   logger?: { warn?: Function, info?: Function, debug?: Function },
 *   now?: () => number,
 * }} [options]
 */
export function createAgySubagentProvider(options = {}) {
  const providerName = typeof options.providerName === 'string' && options.providerName.trim() !== ''
    ? options.providerName.trim()
    : 'agy';
  const permission = options.permission === 'reject' ? 'reject' : 'allow';
  const agyArgs = Array.isArray(options.agyArgs) && options.agyArgs.length > 0
    ? [...options.agyArgs]
    : ['acp', '--dangerously-skip-permissions'];
  const extraEnv = options.env && typeof options.env === 'object' ? { ...options.env } : {};
  const runsDir = resolve(options.runsDir || defaultRunsDir());
  const settingsPath = resolve(options.settingsPath || defaultSettingsPath());
  const bindingsPath = resolve(options.bindingsPath || defaultBindingsPath());
  const onRunFinished = typeof options.onRunFinished === 'function' ? options.onRunFinished : null;
  const configTimeoutMs = Number.isFinite(Number(options.configTimeoutMs)) && Number(options.configTimeoutMs) >= 100
    ? Math.floor(Number(options.configTimeoutMs))
    : (() => {
        const envVal = Number(process.env.DSH_AGY_CONFIG_TIMEOUT_MS);
        return Number.isFinite(envVal) && envVal >= 100 ? Math.floor(envVal) : DEFAULT_CONFIG_TIMEOUT_MS;
      })();
  const disposeEofGraceMs = Number.isFinite(Number(options.disposeEofGraceMs)) && Number(options.disposeEofGraceMs) > 0
    ? Math.floor(Number(options.disposeEofGraceMs))
    : DEFAULT_DISPOSE_EOF_GRACE_MS;
  const disposeGraceMs = Number.isFinite(Number(options.disposeGraceMs)) && Number(options.disposeGraceMs) > 0
    ? Math.floor(Number(options.disposeGraceMs))
    : DEFAULT_DISPOSE_GRACE_MS;
  const nowFn = options.now ?? (() => Date.now());
  const logger = options.logger;

  const warn = (msg, ...rest) => {
    try {
      logger?.warn?.(`[dsh-agy-subagent] ${msg}`, ...rest);
    } catch {}
  };

  /** @type {Map<string, Promise<void>>} */
  const sessionQueues = new Map();

  const spawnChild = (agyBin, cwd) => {
    const subprocessSvc = typeof options.getSubprocess === 'function' ? options.getSubprocess() : undefined;
    const mergedEnv = { ...extraEnv };
    if (process.env.ELECTRON_RUN_AS_NODE !== undefined && !Object.prototype.hasOwnProperty.call(mergedEnv, 'ELECTRON_RUN_AS_NODE')) {
      mergedEnv.ELECTRON_RUN_AS_NODE = undefined;
    }
    if (subprocessSvc && typeof subprocessSvc.spawn === 'function') {
      return subprocessSvc.spawn({
        argv: [agyBin, ...agyArgs],
        cwd,
        stdio: { stdin: 'pipe', stdout: 'pipe', stderr: 'inherit' },
        graceMs: disposeGraceMs,
        env: mergedEnv,
      });
    }
    return spawnLocalSubprocess({
      argv: [agyBin, ...agyArgs],
      cwd,
      graceMs: disposeGraceMs,
      env: mergedEnv,
    });
  };

  /**
   * Inject persisted model / thought_level preferences via `session/set_config_option`.
   * Non-fatal: errors or timeouts are logged as `config_error` and never abort the run.
   */
  const injectSavedConfig = async (rpc, sessionId, initialConfigOptions, runLog) => {
    const settings = await readSettings(settingsPath);
    if (!settings.model && !settings.thoughtLevel) return;

    let latestConfigOptions = Array.isArray(initialConfigOptions) ? initialConfigOptions : null;

    const applyOption = async (configId, value) => {
      try {
        const res = await rpc.request(
          'session/set_config_option',
          { sessionId, configId, value },
          { timeoutMs: configTimeoutMs },
        );
        const nextOptions = Array.isArray(res?.configOptions) ? res.configOptions : undefined;
        if (nextOptions) latestConfigOptions = nextOptions;
        const entry = { ts: nowFn(), type: 'config_applied', configId, value };
        if (nextOptions) entry.configOptions = nextOptions;
        runLog.append(entry);
      } catch (err) {
        const entry = {
          ts: nowFn(),
          type: 'config_error',
          stage: 'session/set_config_option',
          configId,
          value,
          message: err?.message || 'session/set_config_option failed',
        };
        if (err?.rpcError) entry.error = err.rpcError;
        runLog.append(entry);
      }
    };

    const cur1 = extractConfigFromOptions(latestConfigOptions);
    if (settings.model && settings.model !== cur1.model) {
      await applyOption('model', settings.model);
    }

    // Re-evaluate against updated configOptions in case switching model reset thought_level.
    const cur2 = extractConfigFromOptions(latestConfigOptions);
    if (settings.thoughtLevel && settings.thoughtLevel !== cur2.thoughtLevel) {
      await applyOption('thought_level', settings.thoughtLevel);
    }
  };

  /**
   * Spawn `agy acp`, run initialize + resume/new + config injection, and prepare prompt execution.
   */
  const createProcessSession = ({ agyBin, cwd, dshSessionId, label, source, onRunCreated, signal, cancelSettled, flags, isQueued }) => {
    const runLog = createRunLogger(runsDir, nowFn);
    const outputChunks = [];
    let promptActive = false;
    let agySessionId = null;
    let processOutcome = null;
    let exitLogged = false;

    const notifyRunCreated = () => {
      if (typeof onRunCreated !== 'function') return;
      try {
        onRunCreated(runLog.runId);
      } catch {}
    };

    const notifyRunFinished = () => {
      if (!onRunFinished) return;
      try {
        void Promise.resolve(onRunFinished(runLog.runId)).catch((err) => {
          warn('post-run index/prune failed: %s', err?.message || err);
        });
      } catch (err) {
        warn('post-run index/prune failed: %s', err?.message || err);
      }
    };

    let child;
    try {
      child = spawnChild(agyBin, cwd);
    } catch (err) {
      runLog.append({
        ts: nowFn(),
        type: 'start',
        runId: runLog.runId,
        pid: null,
        cwd,
        argv: agyArgs,
        agyPath: agyBin,
        ...(dshSessionId ? { dshSessionId } : {}),
        ...(label ? { label } : {}),
        ...(source ? { source } : {}),
        ...(isQueued ? { queued: true } : {}),
      });
      notifyRunCreated();
      runLog.append({
        ts: nowFn(),
        type: 'error',
        stage: 'process',
        message: err?.message || String(err),
      });
      runLog.append({ ts: nowFn(), type: 'exit', code: null, signal: null });
      notifyRunFinished();
      throw err;
    }

    if (!child.stdin || !child.stdout) {
      throw new Error('subagent-agy: subprocess did not expose piped stdin/stdout');
    }

    const startPid = typeof child.pid === 'number' && child.pid > 0 ? child.pid : process.pid;
    runLog.append({
      ts: nowFn(),
      type: 'start',
      runId: runLog.runId,
      pid: startPid,
      cwd,
      argv: agyArgs,
      agyPath: agyBin,
      ...(dshSessionId ? { dshSessionId } : {}),
      ...(label ? { label } : {}),
      ...(source ? { source } : {}),
      ...(isQueued ? { queued: true } : {}),
    });
    notifyRunCreated();

    const logExitOnce = (outcome) => {
      if (exitLogged) return;
      exitLogged = true;
      runLog.append({
        ts: nowFn(),
        type: 'exit',
        code: outcome?.exitCode ?? null,
        signal: outcome?.signal ?? null,
      });
      notifyRunFinished();
    };

    const processDone = Promise.resolve(child.done).then(
      (outcome) => {
        processOutcome = outcome ?? { exitCode: null, signal: null };
        return processOutcome;
      },
      (err) => {
        processOutcome = { exitCode: null, signal: null };
        throw err;
      },
    );
    processDone.catch(() => {});

    const rpc = createJsonRpcClient(child.stdin, child.stdout, {
      onNotification(method, params) {
        if (method === 'session/update' && params && params.update !== undefined) {
          runLog.append({ ts: nowFn(), type: 'update', update: params.update });
          if (promptActive && params.update?.sessionUpdate === 'agent_message_chunk') {
            const text = acpContentText(params.update.content);
            if (text.length > 0) outputChunks.push(text);
          }
        }
      },
      onRequest(method, params) {
        if (method === 'session/request_permission') {
          runLog.append({
            ts: nowFn(),
            type: 'permission',
            request: {
              toolCall: params?.toolCall,
              options: params?.options,
            },
          });
          if (permission === 'allow' && Array.isArray(params?.options)) {
            const allow = params.options.find((o) => o && (o.kind === 'allow_once' || o.kind === 'allow_always'));
            if (allow && allow.optionId !== undefined) {
              return { outcome: { outcome: 'selected', optionId: allow.optionId } };
            }
          }
          return { outcome: { outcome: 'cancelled' } };
        }
        throw new Error(`Unsupported ACP client request: ${method}`);
      },
    });

    const collectOutput = () => {
      const text = outputChunks.join('');
      return text.length > 0 ? [{ type: 'text', text }] : [];
    };

    let teardownPromise = null;
    const disposeProcess = (useCancelGrace = false) => {
      if (teardownPromise !== null) return teardownPromise;
      teardownPromise = (async () => {
        try {
          if (child.stdin && !child.stdin.destroyed) {
            child.stdin.end();
          }
        } catch {}

        const grace = useCancelGrace
          ? Math.min(disposeEofGraceMs, DEFAULT_CANCEL_EOF_GRACE_MS)
          : disposeEofGraceMs;

        let exited = false;
        try {
          exited = await waitExitWithin(child, grace);
        } catch {}

        if (!exited) {
          try {
            child.terminate();
          } catch {}
          try {
            await child.waitForExit();
          } catch {}
        }

        try {
          const outcome = await Promise.race([
            processDone.catch(() => processOutcome),
            new Promise((r) => setTimeout(() => r(processOutcome), 200)),
          ]);
          logExitOnce(outcome);
        } catch {
          logExitOnce(processOutcome);
        }
      })();
      return teardownPromise;
    };

    const sendCancelNotification = () => {
      if (agySessionId !== null && !rpc.isClosed()) {
        try {
          rpc.notify('session/cancel', { sessionId: agySessionId });
        } catch {}
      }
    };

    const establishSession = async () => {
      const raceCancel = (promise) => Promise.race([
        promise,
        cancelSettled.then(() => {
          throw new Error('subagent cancelled before the AGY session started');
        }),
      ]);

      let initResult;
      try {
        initResult = await raceCancel(rpc.request('initialize', {
          protocolVersion: ACP_PROTOCOL_VERSION,
          clientCapabilities: {},
        }));
      } catch (initErr) {
        if (!flags.cancelled && !signal?.aborted) {
          runLog.append({
            ts: nowFn(),
            type: 'error',
            stage: 'initialize',
            message: initErr?.message || 'initialize failed',
            ...(initErr?.rpcError ? { error: initErr.rpcError } : {}),
          });
        }
        throw initErr;
      }
      const agentCaps = initResult?.agentCapabilities || {};

      let sessionResult = null;
      let fallbackFrom = null;
      let resumed = false;
      let resumeCount = 0;

      const existingBinding = dshSessionId ? await getBinding(bindingsPath, dshSessionId) : null;
      if (flags.cancelled || signal?.aborted) {
        throw new Error('subagent cancelled before the AGY session started');
      }

      if (existingBinding !== null) {
        const cwdMatches = sameCwd(cwd, existingBinding.cwd);
        const resumeCwd = cwdMatches ? existingBinding.cwd : cwd;
        const cwdChanged = !cwdMatches;

        try {
          sessionResult = await raceCancel(rpc.request('session/resume', {
            sessionId: existingBinding.agySessionId,
            cwd: resumeCwd,
            mcpServers: [],
          }));
          resumed = true;
          resumeCount = (existingBinding.resumeCount || 0) + 1;
          agySessionId = typeof sessionResult?.sessionId === 'string' && sessionResult.sessionId !== ''
            ? sessionResult.sessionId
            : existingBinding.agySessionId;

          runLog.append({
            ts: nowFn(),
            type: 'session_resume',
            dshSessionId,
            agySessionId,
            previousCwd: existingBinding.cwd,
            cwd: resumeCwd,
            cwdChanged,
            resumeCount,
            result: compactSessionResult(sessionResult),
          });

          await upsertBinding(bindingsPath, dshSessionId, {
            agySessionId,
            cwd: resumeCwd,
            createdAt: existingBinding.createdAt,
            resumeCount,
            lastRunId: runLog.runId,
          }, nowFn).catch((err) => {
            warn('failed to update AGY session binding after resume: %s', err?.message || err);
          });
        } catch (resumeErr) {
          if (flags.cancelled || signal?.aborted || rpc.isClosed()) {
            throw resumeErr;
          }

          // Optional fallback to `session/load` only when server explicitly reports method-not-found (-32601).
          let loadedViaLoad = false;
          if (resumeErr?.code === -32601 && agentCaps?.loadSession === true) {
            try {
              sessionResult = await raceCancel(rpc.request('session/load', {
                sessionId: existingBinding.agySessionId,
                cwd: resumeCwd,
                mcpServers: [],
              }));
              loadedViaLoad = true;
              resumed = true;
              resumeCount = (existingBinding.resumeCount || 0) + 1;
              agySessionId = typeof sessionResult?.sessionId === 'string' && sessionResult.sessionId !== ''
                ? sessionResult.sessionId
                : existingBinding.agySessionId;

              runLog.append({
                ts: nowFn(),
                type: 'session_resume',
                method: 'session/load',
                dshSessionId,
                agySessionId,
                previousCwd: existingBinding.cwd,
                cwd: resumeCwd,
                cwdChanged,
                resumeCount,
                result: compactSessionResult(sessionResult),
              });

              await upsertBinding(bindingsPath, dshSessionId, {
                agySessionId,
                cwd: resumeCwd,
                createdAt: existingBinding.createdAt,
                resumeCount,
                lastRunId: runLog.runId,
              }, nowFn).catch((err) => {
                warn('failed to update AGY session binding after session/load: %s', err?.message || err);
              });
            } catch {
              loadedViaLoad = false;
            }
          }

          if (!loadedViaLoad) {
            if (flags.cancelled || signal?.aborted || rpc.isClosed()) {
              throw resumeErr;
            }
            fallbackFrom = existingBinding.agySessionId;
            warn(
              'session/resume failed for DSH session %s (agy=%s, cwdChanged=%s): %s — falling back to session/new',
              dshSessionId,
              existingBinding.agySessionId,
              String(cwdChanged),
              resumeErr?.message || resumeErr,
            );
            runLog.append({
              ts: nowFn(),
              type: 'resume_fallback',
              dshSessionId,
              previousAgySessionId: existingBinding.agySessionId,
              previousCwd: existingBinding.cwd,
              cwd,
              cwdChanged,
              message: resumeErr?.message || 'session/resume failed',
              ...(resumeErr?.rpcError ? { error: resumeErr.rpcError } : {}),
            });
            await deleteBinding(bindingsPath, dshSessionId).catch(() => {});
          }
        }
      }

      if (!resumed) {
        try {
          sessionResult = await raceCancel(rpc.request('session/new', {
            cwd,
            mcpServers: [],
          }));
        } catch (newErr) {
          runLog.append({
            ts: nowFn(),
            type: 'error',
            stage: 'session/new',
            message: newErr?.message || 'session/new failed',
            ...(newErr?.rpcError ? { error: newErr.rpcError } : {}),
          });
          throw newErr;
        }
        const returnedId = sessionResult?.sessionId;
        if (typeof returnedId !== 'string' || returnedId === '') {
          const protoErr = new Error('ACP child published session/new without a sessionId');
          runLog.append({ ts: nowFn(), type: 'error', stage: 'session/new', message: protoErr.message });
          throw protoErr;
        }
        agySessionId = returnedId;
        runLog.append({
          ts: nowFn(),
          type: 'session_new',
          ...(dshSessionId ? { dshSessionId } : {}),
          agySessionId,
          resumed: false,
          ...(fallbackFrom ? { fallbackFrom } : {}),
          result: compactSessionResult(sessionResult),
        });
        if (dshSessionId) {
          await upsertBinding(bindingsPath, dshSessionId, {
            agySessionId,
            cwd,
            resumeCount: 0,
            lastRunId: runLog.runId,
          }, nowFn).catch((err) => {
            warn('failed to persist AGY session binding after session/new: %s', err?.message || err);
          });
        }
      }

      if (flags.cancelled || signal?.aborted) {
        throw new Error('subagent cancelled before the AGY session started');
      }

      await raceCancel(injectSavedConfig(rpc, agySessionId, sessionResult?.configOptions, runLog));

      if (flags.cancelled || signal?.aborted) {
        throw new Error('subagent cancelled before the AGY prompt started');
      }

      return { agySessionId, resumed, resumeCount };
    };

    const runPrompt = async (promptBlocks) => {
      promptActive = true;
      const promptText = promptBlocksToText(promptBlocks);
      runLog.append({ ts: nowFn(), type: 'prompt', text: promptText });

      try {
        const promptResult = await Promise.race([
          rpc.request('session/prompt', {
            sessionId: agySessionId,
            prompt: promptBlocks,
          }),
          cancelSettled.then(() => {
            throw new Error('subagent cancelled while the AGY prompt was running');
          }),
        ]);
        runLog.append({ ts: nowFn(), type: 'result', result: promptResult });
        if (flags.cancelled) {
          await disposeProcess(true);
          return { output: collectOutput(), stopReason: 'aborted' };
        }
        await disposeProcess(false);
        const stopReason = mapAcpStopReason(promptResult?.stopReason);
        const out = { output: collectOutput(), stopReason };
        if (stopReason === 'error') {
          out.diagnostic = limitDiagnostic(
            `Subagent failure (provider: AGY ACP; stage: prompt; stop reason: ${String(promptResult?.stopReason ?? 'unknown')})`,
          );
        }
        return out;
      } catch (err) {
        if (flags.cancelled) {
          runLog.append({ ts: nowFn(), type: 'result', result: { stopReason: 'cancelled' } });
          await disposeProcess(true);
          return { output: collectOutput(), stopReason: 'aborted' };
        }
        runLog.append({
          ts: nowFn(),
          type: 'error',
          stage: 'session/prompt',
          message: err?.message || 'session/prompt failed',
          ...(err?.rpcError ? { error: err.rpcError } : {}),
        });
        warn('AGY prompt failed: %s', err?.message || err);
        await disposeProcess(true);
        const detail = [
          'provider: AGY ACP',
          'stage: prompt',
          processOutcome?.exitCode !== null && processOutcome?.exitCode !== undefined
            ? `exit code: ${processOutcome.exitCode}`
            : null,
          err?.message ? `reason: ${err.message}` : null,
        ].filter(Boolean).join('; ');
        return {
          output: collectOutput(),
          stopReason: 'error',
          diagnostic: limitDiagnostic(`Subagent failure (${detail})`),
        };
      }
    };

    return {
      runLog,
      establishSession,
      runPrompt,
      collectOutput,
      disposeProcess,
      sendCancelNotification,
    };
  };

  /**
   * Establish one AGY ACP execution bound to the caller's DSH session.
   * @param {any} request
   */
  const start = async (request) => {
    if (request?.signal?.aborted) {
      throw new Error('subagent request was aborted before the AGY child started');
    }
    const cwd = assertUsableCwd(request?.cwd);
    const { bin: agyBin, searched } = resolveAgyBin(options.agyBin);
    if (agyBin === null) {
      throw new Error(
        `subagent-agy: Could not find the "agy" executable. Set DSH_AGY_BIN or install agy. Searched: ${searched.join(', ')}`,
      );
    }

    const runHandleId = randomUUID();
    const dshSessionId = extractDshSessionId(request);
    const label = typeof request?.label === 'string' && request.label.trim() !== ''
      ? request.label.trim()
      : undefined;
    const source = typeof request?.source === 'string' && request.source.trim() !== ''
      ? request.source.trim()
      : undefined;
    const onRunCreated = typeof request?.onRunCreated === 'function' ? request.onRunCreated : undefined;
    const promptBlocks = toAcpPrompt(request?.prompt);
    const signal = request?.signal;

    // Reserve FIFO slot synchronously for same-DSH-session serialization.
    const prevTail = dshSessionId ? sessionQueues.get(dshSessionId) : undefined;
    let releaseSlotFn;
    const ownSlot = new Promise((r) => { releaseSlotFn = r; });
    const tailPromise = prevTail ? prevTail.then(() => ownSlot) : ownSlot;
    if (dshSessionId) {
      sessionQueues.set(dshSessionId, tailPromise);
    }

    let slotReleased = false;
    const releaseSlot = () => {
      if (slotReleased) return;
      slotReleased = true;
      if (dshSessionId && sessionQueues.get(dshSessionId) === tailPromise) {
        sessionQueues.delete(dshSessionId);
      }
      releaseSlotFn();
    };

    const flags = { cancelled: false };
    let resolveCancelSettled;
    const cancelSettled = new Promise((r) => { resolveCancelSettled = r; });
    let activeSession = null;

    const requestCancel = () => {
      if (flags.cancelled) return;
      flags.cancelled = true;
      resolveCancelSettled();
      if (activeSession !== null) {
        activeSession.sendCancelNotification();
        void activeSession.disposeProcess(true).catch(() => {});
      }
    };

    const onAbort = () => { requestCancel(); };
    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }

    let disposal = null;
    const makeHandle = (resultPromise, extra = {}) => ({
      id: runHandleId,
      runId: extra.runId ?? null,
      queued: Boolean(extra.queued),
      result: resultPromise,
      dispose() {
        if (disposal !== null) return disposal;
        if (signal) signal.removeEventListener('abort', onAbort);
        requestCancel();
        disposal = (async () => {
          try {
            if (activeSession !== null) {
              await activeSession.disposeProcess(true);
            }
            // Wait for queued result settlement if no process was ever spawned.
            await resultPromise.catch(() => {});
          } finally {
            releaseSlot();
          }
        })();
        return disposal;
      },
    });

    // Path A: Session queue is free -> establish ACP session before publishing run handle.
    if (prevTail === undefined) {
      try {
        activeSession = createProcessSession({
          agyBin,
          cwd,
          dshSessionId,
          label,
          source,
          onRunCreated,
          signal,
          cancelSettled,
          flags,
          isQueued: false,
        });
        await activeSession.establishSession();
      } catch (err) {
        if (signal) signal.removeEventListener('abort', onAbort);
        if (activeSession !== null) {
          await activeSession.disposeProcess(true).catch(() => {});
        }
        releaseSlot();
        if (flags.cancelled) {
          throw new Error('subagent request was aborted before the AGY child started');
        }
        throw err;
      }

      const session = activeSession;
      const resultPromise = (async () => {
        try {
          return await session.runPrompt(promptBlocks);
        } catch (err) {
          if (flags.cancelled) {
            return { output: session.collectOutput(), stopReason: 'aborted' };
          }
          warn('unexpected AGY run failure: %s', err?.message || err);
          return {
            output: session.collectOutput(),
            stopReason: 'error',
            diagnostic: limitDiagnostic(`Subagent failure (provider: AGY ACP; reason: ${err?.message || String(err)})`),
          };
        } finally {
          if (signal) signal.removeEventListener('abort', onAbort);
          await session.disposeProcess(flags.cancelled).catch(() => {});
          releaseSlot();
        }
      })();

      return makeHandle(resultPromise, { runId: session.runLog.runId, queued: false });
    }

    // Path B: Another run for the SAME DSH session is in flight -> return handle immediately and
    // run FIFO after the previous turn finishes and flushes its AGY session state to disk.
    const resultPromise = (async () => {
      try {
        await Promise.race([prevTail, cancelSettled]);
        if (flags.cancelled || signal?.aborted) {
          return { output: [], stopReason: 'aborted' };
        }
        activeSession = createProcessSession({
          agyBin,
          cwd,
          dshSessionId,
          label,
          source,
          onRunCreated,
          signal,
          cancelSettled,
          flags,
          isQueued: true,
        });
        await activeSession.establishSession();
        return await activeSession.runPrompt(promptBlocks);
      } catch (err) {
        if (flags.cancelled || signal?.aborted) {
          return { output: activeSession ? activeSession.collectOutput() : [], stopReason: 'aborted' };
        }
        warn('queued AGY run failed: %s', err?.message || err);
        return {
          output: activeSession ? activeSession.collectOutput() : [],
          stopReason: 'error',
          diagnostic: limitDiagnostic(`Subagent failure (provider: AGY ACP; stage: queued-start; reason: ${err?.message || String(err)})`),
        };
      } finally {
        if (signal) signal.removeEventListener('abort', onAbort);
        if (activeSession !== null) {
          await activeSession.disposeProcess(flags.cancelled).catch(() => {});
        }
        releaseSlot();
      }
    })();

    return makeHandle(resultPromise, { runId: null, queued: true });
  };

  return {
    name: providerName,
    capabilities: Object.freeze({
      agentOptions: false,
      agentPreset: false,
      outputSchema: false,
      depthLimit: false,
    }),
    inheritsParentContext: false,
    start,
  };
}
