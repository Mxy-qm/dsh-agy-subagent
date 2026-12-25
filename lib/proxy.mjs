import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { appendFileSync, mkdirSync, readdirSync, statSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { defaultRunsDir, defaultSettingsPath, resolveAgyBin } from './agy-bin.mjs';
import { extractConfigFromOptions, readSettingsSync } from './settings.mjs';

const DEFAULT_KEEP_RUNS = 50;
const DEFAULT_CONFIG_TIMEOUT_MS = 8000;

/**
 * Parse keepRuns limit from environment or fallback to default.
 * @returns {number}
 */
function resolveKeepRuns() {
  const raw = Number(process.env.DSH_AGY_KEEP_RUNS);
  return Number.isInteger(raw) && raw > 0 ? raw : DEFAULT_KEEP_RUNS;
}

/**
 * Parse timeout for injected `session/set_config_option` calls.
 * @returns {number}
 */
function resolveConfigTimeoutMs() {
  const raw = Number(process.env.DSH_AGY_CONFIG_TIMEOUT_MS);
  return Number.isFinite(raw) && raw >= 500 ? Math.floor(raw) : DEFAULT_CONFIG_TIMEOUT_MS;
}

/**
 * Prune old `.jsonl` files in `runsDir`, keeping at most `keepRuns` newest files.
 * @param {string} runsDir
 * @param {number} keepRuns
 * @param {string} protectName
 */
function pruneOldRuns(runsDir, keepRuns, protectName) {
  try {
    const entries = readdirSync(runsDir)
      .filter(name => name.endsWith('.jsonl') && name !== protectName)
      .map(name => {
        const full = join(runsDir, name);
        let mtimeMs = 0;
        try {
          mtimeMs = statSync(full).mtimeMs;
        } catch {
          // Ignore races with concurrent cleanup.
        }
        return { name, full, mtimeMs };
      })
      .sort((a, b) => b.mtimeMs - a.mtimeMs || b.name.localeCompare(a.name));

    const maxOthers = Math.max(0, keepRuns - 1);
    for (let i = maxOthers; i < entries.length; i += 1) {
      try {
        unlinkSync(entries[i].full);
      } catch {
        // Ignore deletion races.
      }
    }
  } catch {
    // Logging cleanup must never interfere with ACP traffic.
  }
}

/**
 * Extract plain text from an ACP `session/prompt` params object.
 * @param {unknown} params
 * @returns {string}
 */
function extractPromptText(params) {
  if (!params || typeof params !== 'object') return '';
  const prompt = params.prompt;
  if (typeof prompt === 'string') return prompt;
  if (!Array.isArray(prompt)) return '';
  const parts = [];
  for (const block of prompt) {
    if (block && typeof block === 'object' && block.type === 'text' && typeof block.text === 'string') {
      parts.push(block.text);
    }
  }
  return parts.join('\n');
}

/**
 * Keep useful metadata from `session/new` response without storing unbounded blobs.
 * @param {unknown} result
 * @returns {Record<string, unknown>}
 */
function compactSessionNewResult(result) {
  if (!result || typeof result !== 'object') return {};
  const out = {};
  for (const key of ['sessionId', 'models', 'modes', 'configOptions', 'availableModels', '_meta']) {
    if (result[key] !== undefined) out[key] = result[key];
  }
  return out;
}

/**
 * Stable lookup key for JSON-RPC request IDs.
 * @param {unknown} id
 * @returns {string | null}
 */
function idKey(id) {
  if (typeof id === 'string' || typeof id === 'number') return JSON.stringify(id);
  return null;
}

/**
 * Create a streaming UTF-8 line splitter that invokes `onLine` for each complete line.
 * Preserves the exact line content (only stripping trailing `\r`) so forwarded NDJSON is lossless.
 * @param {(line: string) => void} onLine
 * @returns {{ push: (chunk: Buffer) => void, flush: () => void }}
 */
function createLineScanner(onLine) {
  const decoder = new StringDecoder('utf8');
  let buffer = '';
  const drainLines = () => {
    let idx = buffer.indexOf('\n');
    while (idx !== -1) {
      const line = buffer.slice(0, idx).replace(/\r$/, '');
      buffer = buffer.slice(idx + 1);
      if (line.trim() !== '') onLine(line);
      idx = buffer.indexOf('\n');
    }
  };
  return {
    push(chunk) {
      buffer += decoder.write(chunk);
      drainLines();
    },
    flush() {
      buffer += decoder.end();
      drainLines();
      const tail = buffer.replace(/\r$/, '');
      buffer = '';
      if (tail.trim() !== '') onLine(tail);
    },
  };
}

function main() {
  const passthroughArgs = process.argv.slice(2);
  const { bin: agyBin, searched } = resolveAgyBin();
  if (agyBin === null) {
    process.stderr.write(
      `[dsh-agy-subagent/proxy] Could not find the "agy" executable.\n` +
      `Set DSH_AGY_BIN or install agy. Searched:\n  - ${searched.join('\n  - ')}\n`,
    );
    process.exit(1);
    return;
  }

  const runsDir = defaultRunsDir();
  const settingsPath = defaultSettingsPath();
  const keepRuns = resolveKeepRuns();
  const configTimeoutMs = resolveConfigTimeoutMs();
  const runId = `${String(Date.now()).padStart(13, '0')}-${process.pid}-${randomBytes(3).toString('hex')}`;
  const logFileName = `${runId}.jsonl`;
  const logFile = join(runsDir, logFileName);
  let logReady = false;

  try {
    mkdirSync(runsDir, { recursive: true });
    logReady = true;
    pruneOldRuns(runsDir, keepRuns, logFileName);
  } catch (err) {
    process.stderr.write(`[dsh-agy-subagent/proxy] Failed to initialize runs dir (${runsDir}): ${err?.message || err}\n`);
  }

  let logBroken = false;
  const appendLog = (entry) => {
    if (!logReady || logBroken) return;
    try {
      appendFileSync(logFile, `${JSON.stringify(entry)}\n`, 'utf8');
    } catch (err) {
      logBroken = true;
      try {
        process.stderr.write(`[dsh-agy-subagent/proxy] Failed to append run log: ${err?.message || err}\n`);
      } catch {
        // Ignore stderr errors.
      }
    }
  };

  // Strip ELECTRON_RUN_AS_NODE before spawning agy so Electron-based binaries launch normally.
  const childEnv = { ...process.env };
  delete childEnv.ELECTRON_RUN_AS_NODE;

  let child;
  try {
    child = spawn(agyBin, passthroughArgs, {
      cwd: process.cwd(),
      env: childEnv,
      stdio: ['pipe', 'pipe', 'inherit'],
      windowsHide: true,
    });
  } catch (err) {
    appendLog({ ts: Date.now(), type: 'start', runId, pid: null, cwd: process.cwd(), argv: passthroughArgs, agyPath: agyBin });
    appendLog({ ts: Date.now(), type: 'error', message: err?.message || String(err) });
    process.stderr.write(`[dsh-agy-subagent/proxy] Failed to spawn agy (${agyBin}): ${err?.message || err}\n`);
    process.exit(1);
    return;
  }

  appendLog({
    ts: Date.now(),
    type: 'start',
    runId,
    pid: child.pid ?? null,
    cwd: process.cwd(),
    argv: passthroughArgs,
    agyPath: agyBin,
  });

  const pendingRequests = new Map();
  const swallowedInjectedIds = new Set();
  let injectedSeq = 0;
  let activeInjection = null;

  let stdinClosed = false;
  let childExited = false;
  let stdoutEnded = false;
  let exitInfo = { code: null, signal: null };
  let finished = false;
  let safetyTimer = null;

  const writeToChild = (line) => {
    if (stdinClosed || child.stdin.destroyed) return false;
    try {
      const ok = child.stdin.write(`${line}\n`);
      if (!ok) {
        process.stdin.pause();
        child.stdin.once('drain', () => {
          if (!stdinClosed) process.stdin.resume();
        });
      }
      return true;
    } catch {
      return false;
    }
  };

  const writeToClient = (line) => {
    if (process.stdout.destroyed) return;
    try {
      const ok = process.stdout.write(`${line}\n`);
      if (!ok) {
        child.stdout.pause();
        process.stdout.once('drain', () => {
          if (!stdoutEnded) child.stdout.resume();
        });
      }
    } catch {
      // Ignore broken stdout pipe.
    }
  };

  const finishInjection = () => {
    if (activeInjection === null) return;
    const inj = activeInjection;
    activeInjection = null;
    if (inj.timer !== null) {
      clearTimeout(inj.timer);
      inj.timer = null;
    }

    let responseLine = inj.heldRawLine;
    if (inj.configUpdated && Array.isArray(inj.latestConfigOptions)) {
      try {
        const patchedMsg = {
          ...inj.heldResponseMsg,
          result: {
            ...inj.heldResponseMsg.result,
            configOptions: inj.latestConfigOptions,
          },
        };
        responseLine = JSON.stringify(patchedMsg);
      } catch {
        responseLine = inj.heldRawLine;
      }
    }

    writeToClient(responseLine);
    for (const buffered of inj.bufferedAgentLines) {
      writeToClient(buffered);
    }
    for (const buffered of inj.bufferedClientLines) {
      writeToChild(buffered);
    }
  };

  const sendInjectedConfigOption = (inj, configId, value) => {
    injectedSeq += 1;
    const reqId = `__dsh_agy_cfg_${injectedSeq}__`;
    const reqKey = idKey(reqId);
    inj.inFlightIdKey = reqKey;
    inj.inFlightStep = { configId, value };

    const payload = JSON.stringify({
      jsonrpc: '2.0',
      id: reqId,
      method: 'session/set_config_option',
      params: {
        sessionId: inj.sessionId,
        configId,
        value,
      },
    });

    inj.timer = setTimeout(() => {
      if (activeInjection !== inj || inj.inFlightIdKey !== reqKey) return;
      inj.timer = null;
      inj.inFlightIdKey = null;
      inj.inFlightStep = null;
      swallowedInjectedIds.add(reqKey);
      appendLog({
        ts: Date.now(),
        type: 'config_error',
        stage: 'session/set_config_option',
        configId,
        value,
        message: `session/set_config_option timed out after ${configTimeoutMs}ms`,
      });
      advanceInjection();
    }, configTimeoutMs);
    if (typeof inj.timer.unref === 'function') inj.timer.unref();

    const sent = writeToChild(payload);
    if (!sent) {
      if (inj.timer !== null) {
        clearTimeout(inj.timer);
        inj.timer = null;
      }
      inj.inFlightIdKey = null;
      inj.inFlightStep = null;
      appendLog({
        ts: Date.now(),
        type: 'config_error',
        stage: 'session/set_config_option',
        configId,
        value,
        message: 'failed to write session/set_config_option to agy stdin',
      });
      finishInjection();
    }
  };

  const advanceInjection = () => {
    if (activeInjection === null) return;
    const inj = activeInjection;
    const cur = extractConfigFromOptions(inj.latestConfigOptions);

    if (!inj.modelDone) {
      inj.modelDone = true;
      if (inj.desiredModel && inj.desiredModel !== cur.model) {
        sendInjectedConfigOption(inj, 'model', inj.desiredModel);
        return;
      }
    }

    if (!inj.thoughtDone) {
      inj.thoughtDone = true;
      if (inj.desiredThought && inj.desiredThought !== cur.thoughtLevel) {
        sendInjectedConfigOption(inj, 'thought_level', inj.desiredThought);
        return;
      }
    }

    finishInjection();
  };

  const handleClientLine = (line) => {
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      msg = null;
    }
    if (msg && typeof msg === 'object') {
      const ts = Date.now();
      const key = idKey(msg.id);
      if (key !== null && typeof msg.method === 'string') {
        pendingRequests.set(key, { method: msg.method, ts });
      }
      if (msg.method === 'session/prompt') {
        appendLog({ ts, type: 'prompt', text: extractPromptText(msg.params) });
      }
    }

    if (activeInjection !== null) {
      activeInjection.bufferedClientLines.push(line);
    } else {
      writeToChild(line);
    }
  };

  const recordAgentMessage = (msg, ts) => {
    if (msg.method === 'session/update') {
      if (msg.params && msg.params.update !== undefined) {
        appendLog({ ts, type: 'update', update: msg.params.update });
      }
      return;
    }
    if (msg.method === 'session/request_permission') {
      appendLog({
        ts,
        type: 'permission',
        request: {
          toolCall: msg.params?.toolCall,
          options: msg.params?.options,
        },
      });
    }
  };

  const handleAgentLine = (line) => {
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      if (activeInjection !== null) activeInjection.bufferedAgentLines.push(line);
      else writeToClient(line);
      return;
    }
    if (!msg || typeof msg !== 'object') {
      if (activeInjection !== null) activeInjection.bufferedAgentLines.push(line);
      else writeToClient(line);
      return;
    }

    const ts = Date.now();
    const key = idKey(msg.id);

    // Swallow late responses to previously timed-out injected config requests.
    if (key !== null && (msg.result !== undefined || msg.error !== undefined) && swallowedInjectedIds.has(key)) {
      swallowedInjectedIds.delete(key);
      return;
    }

    // Intercept response to our in-flight injected `session/set_config_option` request.
    if (
      activeInjection !== null
      && key !== null
      && key === activeInjection.inFlightIdKey
      && (msg.result !== undefined || msg.error !== undefined)
    ) {
      const inj = activeInjection;
      const step = inj.inFlightStep || { configId: 'unknown', value: '' };
      if (inj.timer !== null) {
        clearTimeout(inj.timer);
        inj.timer = null;
      }
      inj.inFlightIdKey = null;
      inj.inFlightStep = null;

      if (msg.result !== undefined) {
        const nextOptions = Array.isArray(msg.result?.configOptions) ? msg.result.configOptions : undefined;
        if (nextOptions) {
          inj.latestConfigOptions = nextOptions;
          inj.configUpdated = true;
        }
        const entry = {
          ts,
          type: 'config_applied',
          configId: step.configId,
          value: step.value,
        };
        if (nextOptions) entry.configOptions = nextOptions;
        appendLog(entry);
      } else {
        appendLog({
          ts,
          type: 'config_error',
          stage: 'session/set_config_option',
          configId: step.configId,
          value: step.value,
          message: msg.error?.message || 'session/set_config_option failed',
          error: msg.error,
        });
      }

      advanceInjection();
      return;
    }

    // While config injection is active, keep logging updates but buffer them so they
    // arrive at DSH strictly after the `session/new` response.
    if (activeInjection !== null) {
      recordAgentMessage(msg, ts);
      activeInjection.bufferedAgentLines.push(line);
      return;
    }

    if (msg.method === 'session/update' || msg.method === 'session/request_permission') {
      recordAgentMessage(msg, ts);
      writeToClient(line);
      return;
    }

    if (key !== null && (msg.result !== undefined || msg.error !== undefined)) {
      const req = pendingRequests.get(key);
      if (req !== undefined) pendingRequests.delete(key);
      if (req?.method === 'session/new' || req?.method === 'session/resume') {
        const eventType = req.method === 'session/resume' ? 'session_resume' : 'session_new';
        if (msg.result !== undefined) {
          appendLog({ ts, type: eventType, result: compactSessionNewResult(msg.result) });

          const sessionId = typeof msg.result.sessionId === 'string' && msg.result.sessionId !== ''
            ? msg.result.sessionId
            : null;
          const settings = readSettingsSync(settingsPath);
          const currentCfg = extractConfigFromOptions(msg.result.configOptions);
          const needModel = Boolean(sessionId && settings.model && settings.model !== currentCfg.model);
          const needThought = Boolean(sessionId && settings.thoughtLevel && settings.thoughtLevel !== currentCfg.thoughtLevel);

          if (needModel || needThought) {
            activeInjection = {
              sessionId,
              heldResponseMsg: msg,
              heldRawLine: line,
              desiredModel: settings.model,
              desiredThought: settings.thoughtLevel,
              latestConfigOptions: Array.isArray(msg.result.configOptions) ? msg.result.configOptions : null,
              configUpdated: false,
              modelDone: false,
              thoughtDone: false,
              bufferedAgentLines: [],
              bufferedClientLines: [],
              inFlightIdKey: null,
              inFlightStep: null,
              timer: null,
            };
            advanceInjection();
            return;
          }
        } else {
          appendLog({ ts, type: 'error', stage: req.method, message: msg.error?.message || `${req.method} failed`, error: msg.error });
        }
      } else if (req?.method === 'session/prompt') {
        if (msg.result !== undefined) {
          appendLog({ ts, type: 'result', result: msg.result });
        } else {
          appendLog({ ts, type: 'error', stage: 'session/prompt', message: msg.error?.message || 'session/prompt failed', error: msg.error });
        }
      }
    }

    writeToClient(line);
  };

  const clientScanner = createLineScanner(handleClientLine);
  const agentScanner = createLineScanner(handleAgentLine);

  const finalize = () => {
    if (finished) return;
    finished = true;
    if (safetyTimer !== null) clearTimeout(safetyTimer);
    agentScanner.flush();
    if (activeInjection !== null) {
      finishInjection();
    }
    appendLog({ ts: Date.now(), type: 'exit', code: exitInfo.code, signal: exitInfo.signal });
    const exitCode = typeof exitInfo.code === 'number' ? exitInfo.code : (exitInfo.signal ? 1 : 0);
    process.exit(exitCode);
  };

  const maybeFinalize = () => {
    if (childExited && stdoutEnded) {
      finalize();
    }
  };

  process.stdin.on('data', (chunk) => {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    clientScanner.push(buf);
  });

  const closeChildStdin = () => {
    if (stdinClosed) return;
    stdinClosed = true;
    clientScanner.flush();
    if (activeInjection !== null) {
      finishInjection();
    }
    try {
      if (!child.stdin.destroyed) child.stdin.end();
    } catch {
      // Ignore already closed stdin.
    }
  };

  process.stdin.on('end', closeChildStdin);
  process.stdin.on('close', closeChildStdin);
  process.stdin.on('error', closeChildStdin);
  child.stdin.on('error', () => {
    // Ignore EPIPE when child exits before stdin closes.
  });

  child.stdout.on('data', (chunk) => {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    agentScanner.push(buf);
  });

  child.stdout.on('end', () => {
    stdoutEnded = true;
    maybeFinalize();
  });

  child.on('error', (err) => {
    appendLog({ ts: Date.now(), type: 'error', message: err?.message || String(err) });
    process.stderr.write(`[dsh-agy-subagent/proxy] agy process error: ${err?.message || err}\n`);
    if (!finished) {
      finished = true;
      if (safetyTimer !== null) clearTimeout(safetyTimer);
      if (activeInjection !== null && activeInjection.timer !== null) {
        clearTimeout(activeInjection.timer);
        activeInjection = null;
      }
      process.exit(1);
    }
  });

  child.on('exit', (code, signal) => {
    childExited = true;
    exitInfo = { code, signal };
    if (activeInjection !== null) {
      finishInjection();
    }
    maybeFinalize();
    if (!finished) {
      safetyTimer = setTimeout(finalize, 500);
      if (typeof safetyTimer.unref === 'function') safetyTimer.unref();
    }
  });

  const forwardSignal = (signal) => {
    try {
      if (!childExited) child.kill(signal);
    } catch {
      // Ignore if child already exited.
    }
  };

  process.on('SIGTERM', () => forwardSignal('SIGTERM'));
  process.on('SIGINT', () => forwardSignal('SIGINT'));
}

main();
