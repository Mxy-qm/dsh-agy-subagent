import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFile, readdir, stat, unlink } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import {
  defaultBindingsPath,
  defaultRunsDir,
  defaultSessionsDir,
  defaultSettingsPath,
  resolveAgyBin,
} from './agy-bin.mjs';
import {
  createAgySubagentProvider,
  DEFAULT_MAX_RUNS_BYTES,
} from './acp-driver.mjs';
import { deleteBinding, getBinding, readBindings, upsertBinding } from './bindings.mjs';
import {
  capIndexText,
  findIndexedRun,
  MAX_INDEX_ANSWER_CHARS,
  MAX_INDEX_PROMPT_CHARS,
  readAllSessionIndexes,
  readSessionIndex,
  upsertSessionRuns,
} from './session-index.mjs';
import {
  buildFallbackCatalog,
  DEFAULT_MAX_RUNS_BYTES_OPTIONS,
  extractCatalogFromEvents,
  extractConfigFromOptions,
  readSettings,
  validateConfigValue,
  validateMaxRunsBytes,
  writeSettings,
} from './settings.mjs';

export {
  createAgySubagentProvider,
  DEFAULT_MAX_RUNS_BYTES,
  defaultBindingsPath,
  defaultSessionsDir,
  deleteBinding,
  extractCatalogFromEvents,
  extractConfigFromOptions,
  findIndexedRun,
  getBinding,
  readAllSessionIndexes,
  readBindings,
  readSessionIndex,
  readSettings,
  upsertBinding,
  upsertSessionRuns,
  writeSettings,
};

export const name = 'agy-runs';
export const AGY_COMMAND_NAME = 'agy';
export const AGY_COMMAND_DEFINITION_ID = '@local/dsh-agy-subagent/command-agy';
export const AGY_PARTNER_SECTION_NAME = 'tool:subagent_agy:partner';
export const AGY_PARTNER_SECTION_RETIREMENT = 'The AGY partner (`subagent_agy`) collaboration instructions no longer apply.';

const UNSUPPORTED_AGY_PRESETS = new Set(['chat', 'minimal']);
const CJK_CHAR_RE = /[\u4e00-\u9fff]/;

/**
 * Check whether user task text already explicitly instructs delegating to the AGY partner
 * (to avoid redundant double-wrapping when the user already wrote it).
 * @param {string} text
 * @param {string} [toolName]
 * @returns {boolean}
 */
export function isAlreadyAgyDelegation(text, toolName = 'subagent_agy') {
  const trimmed = String(text || '').trim();
  if (!trimmed) return false;
  const safeTool = typeof toolName === 'string' && toolName.trim() !== '' ? toolName.trim() : 'subagent_agy';
  const escapedTool = safeTool.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (new RegExp(`(?:^|[^A-Za-z0-9_])${escapedTool}(?:$|[^A-Za-z0-9_])`, 'i').test(trimmed)) {
    return true;
  }
  if (/^(?:请|麻烦|帮我|帮忙)?\s*(?:让|交给|发给|转交给|叫|找)\s*agy\s*(?:搭档|partner)/i.test(trimmed)) {
    return true;
  }
  if (/^(?:please\s+)?(?:ask|have|let|hand(?:\s+this)?\s+to|send(?:\s+this)?\s+to|delegate(?:\s+this)?\s+to)\s+(?:the\s+)?agy\s+partner\b/i.test(trimmed)) {
    return true;
  }
  return false;
}

/**
 * Format a user task for delivery to the DSH lead model so it invokes `subagent_agy`
 * while preserving the user's exact task text without redundant wrapping.
 * @param {string} rawTask
 * @param {{ toolName?: string, hasAttachments?: boolean, locale?: 'zh' | 'en' }} [options]
 * @returns {string}
 */
export function formatAgyDelegationMessage(rawTask, options = {}) {
  const toolName = typeof options.toolName === 'string' && options.toolName.trim() !== ''
    ? options.toolName.trim()
    : 'subagent_agy';
  const trimmed = String(rawTask || '').trim();
  const isZh = options.locale === 'zh'
    ? true
    : (options.locale === 'en' ? false : CJK_CHAR_RE.test(trimmed));

  if (!trimmed) {
    if (!options.hasAttachments) return '';
    return isZh
      ? `请调用 \`${toolName}\` 将附带的内容交给 AGY 搭档处理。`
      : `Please call \`${toolName}\` to hand the attached content to the AGY partner.`;
  }

  if (isAlreadyAgyDelegation(trimmed, toolName)) {
    return trimmed;
  }

  return isZh
    ? `请调用 \`${toolName}\` 将以下任务交给 AGY 搭档处理：\n\n${trimmed}`
    : `Please call \`${toolName}\` to hand the following task to the AGY partner:\n\n${trimmed}`;
}

/**
 * Execute the `/agy <task>` Host slash command by forwarding a wrapped user message
 * to the receiving DSH lead agent via `agent.followup(...)`.
 * @param {any} invocation
 * @param {{ toolName?: string, getComposedPreset?: (agentCtx: any) => string | undefined }} [options]
 */
export function executeAgyCommand(invocation, options = {}) {
  const toolName = typeof options.toolName === 'string' && options.toolName.trim() !== ''
    ? options.toolName.trim()
    : 'subagent_agy';
  const agent = invocation?.agent;
  if (!agent || typeof agent.followup !== 'function') {
    return {
      kind: 'error',
      text: 'Current session cannot accept /agy follow-up messages.',
    };
  }

  let composedPreset;
  if (typeof options.getComposedPreset === 'function' && agent.ctx !== undefined) {
    try {
      composedPreset = options.getComposedPreset(agent.ctx);
    } catch {
      composedPreset = undefined;
    }
  }
  if (typeof composedPreset === 'string' && UNSUPPORTED_AGY_PRESETS.has(composedPreset)) {
    return {
      kind: 'error',
      text: `Preset "${composedPreset}" does not enable ${toolName}. Switch to standard, ptc, or cordis to collaborate with AGY partner.`,
    };
  }

  const attachments = Array.isArray(invocation?.attachments) ? invocation.attachments : [];
  const rawInput = typeof invocation?.rawInput === 'string' ? invocation.rawInput : '';
  const trimmed = rawInput.trim();
  if (trimmed === '' && attachments.length === 0) {
    return {
      kind: 'error',
      text: 'Usage: /agy <task> — please describe the task or attach files for AGY partner.',
    };
  }

  const promptText = formatAgyDelegationMessage(trimmed, {
    toolName,
    hasAttachments: attachments.length > 0,
  });
  const content = Object.freeze([
    ...attachments,
    Object.freeze({ type: 'text', text: promptText }),
  ]);
  const userMessage = Object.freeze({
    id: randomUUID(),
    role: 'user',
    content,
    source: Object.freeze({ kind: 'user' }),
  });

  agent.followup(userMessage);
  const isZh = CJK_CHAR_RE.test(trimmed);
  return {
    kind: 'success',
    text: isZh
      ? `已将任务交给 lead，由其调用 \`${toolName}\` 转交 AGY 搭档。`
      : `Queued task for lead to delegate to AGY partner via \`${toolName}\`.`,
  };
}

/**
 * Build the lead-facing system prompt section explaining the persistent AGY partner
 * collaboration model behind `subagent_agy`, correcting generic one-shot boilerplate
 * and clarifying concurrency, workspace, and context-management boundaries.
 * @param {string} [toolName]
 * @param {{ permission?: 'allow' | 'reject' }} [options]
 * @returns {string}
 */
export function buildAgyPartnerPrompt(toolName = 'subagent_agy', options = {}) {
  const safeName = typeof toolName === 'string' && toolName.trim() !== '' ? toolName.trim() : 'subagent_agy';
  const permissionLine = options?.permission === 'reject'
    ? `- **Restricted tool permissions**: Tool permission requests are auto-rejected (\`permission: reject\`), so expect limited or read-only workspace actions unless pre-permitted.`
    : `- **Direct workspace access**: The partner can read/edit files and run commands directly (\`permission: allow\`). Do not edit the same files concurrently while it runs, and explicitly state "read-only / do not modify files" for pure review or research turns.`;
  return [
    `## AGY Partner (\`${safeName}\`)`,
    '',
    `Despite the generic one-shot wording in its auto-generated schema, \`${safeName}\` connects you to a **persistent AGY partner** (Antigravity CLI over ACP) bound 1:1 to this DSH session.`,
    '',
    `- **Persistent memory, incremental prompts**: Each \`${safeName}\` call sends a new turn to the same bound AGY session (persisted across restarts; rare resume failures fall back to a fresh session, so re-supply context if it reports missing prior turns). It remembers earlier \`${safeName}\` turns—give full context on turn 1, then send concise deltas on follow-ups.`,
    `- **Separate from this DSH thread**: The partner cannot see this DSH conversation, screenshots/attachments, or edits you make between turns. Pass new user decisions, any files modified outside AGY since its last turn, and clear decision authority (e.g., implement autonomously vs. review only).`,
    `- **Async & FIFO sequential (not for parallel fan-out)**: Calls run asynchronously and return completion notices automatically; \`send_message\` is not supported—simply call \`${safeName}\` again to follow up. Unlike \`subagent\`, multiple \`${safeName}\` calls in this DSH session queue **FIFO sequentially** on the single partner, so do not fan out parallel \`${safeName}\` calls expecting concurrency (batch related subtasks into one turn, or use \`subagent\` for parallel fan-out).`,
    permissionLine,
    `- **Context grows across turns**: Because the session persists, avoid dumping large irrelevant logs into prompts. AGY auto-compacts near its context ceiling, or you can start a prompt with \`/compact\` (or \`/compact <next instruction>\`) to compact on demand.`,
    '',
    `### Delegation Discipline`,
    `- **Use a strict 3-part structure**: Always separate delegated prompts into these explicit blocks (omit block 3 when not needed) so AGY can distinguish user authority, facts, and your own ideas:`,
    `  1. **User's exact words** (highest authority, verbatim; if the user sent a screenshot/image, add an objective description of the visible issue or element position).`,
    `  2. **Necessary context & hard boundaries** (facts and non-negotiable red lines only—never mix in your own guesses or preferred implementation).`,
    `  3. **Lead's advisory interpretation (optional, overridable)** — keep to 2–3 sentences max, explicitly mark it as advisory/non-binding, and state that AGY is free to override it with a better approach.`,
    `- **Clarify ambiguity before delegating**: Confirm ambiguous acronyms, memes, or shorthand with the user first—never guess and forward an assumption as a requirement.`,
    `- **Deltas only after turn 1**: Do not re-paste unchanging boilerplate constraints (workspace rules, build/style conventions, "do not restart DSH") already shared in earlier turns; include only constraints that are new or changed this turn.`,
  ].join('\n');
}

/**
 * Populate the AGY partner guidance section during `system-prompt/assemble` if and only if
 * `subagent_agy` is actually visible in the viewing scope (as reflected by `tool:subagent`)
 * and no `complete: true` persona supersedes the prompt.
 * Preserves empty text in presets/scopes without `subagent_agy` (e.g., `chat`, `minimal`).
 * @param {any} assembly
 * @param {{ toolName?: string, order?: number, permission?: 'allow' | 'reject' }} [options]
 */
export function applyPartnerPromptToAssembly(assembly, options = {}) {
  if (!assembly || !Array.isArray(assembly.sections)) return assembly;
  const toolName = typeof options.toolName === 'string' && options.toolName.trim() !== ''
    ? options.toolName.trim()
    : 'subagent_agy';
  const order = typeof options.order === 'number' && Number.isFinite(options.order)
    ? options.order
    : 2810;
  const permission = options?.permission === 'reject' ? 'reject' : 'allow';
  const hasCompleteSection = assembly.sections.some((s) => s && s.complete === true && !s.retire);
  const marker = `\`${toolName}\``;
  const hasAgyTool = !hasCompleteSection && assembly.sections.some(
    (s) => s && s.name === 'tool:subagent' && !s.retire && typeof s.text === 'string' && s.text.includes(marker),
  );
  const existing = assembly.sections.find((s) => s && s.name === AGY_PARTNER_SECTION_NAME && !s.retire);
  if (!hasAgyTool) {
    if (existing) existing.text = '';
    return assembly;
  }
  const text = buildAgyPartnerPrompt(toolName, { permission });
  if (existing) {
    existing.text = text;
    existing.interpolate = false;
  } else {
    assembly.sections.push({
      name: AGY_PARTNER_SECTION_NAME,
      order,
      text,
      interpolate: false,
    });
  }
  return assembly;
}

const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
};

const STALE_TIMEOUT_MS = 30_000;
const DEAD_PID_GRACE_MS = 5_000;
const QUOTA_TTL_MS = 60_000;
const QUOTA_TIMEOUT_MS = 15_000;
const RUN_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

/**
 * Build a JSON Response with standard no-store headers.
 * @param {unknown} payload
 * @param {number} [status]
 * @returns {Response}
 */
export function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: JSON_HEADERS,
  });
}

/**
 * Validate a run ID as a safe single filename component (anti path-traversal).
 * @param {unknown} id
 * @returns {id is string}
 */
export function validateRunId(id) {
  if (typeof id !== 'string' || id === '') return false;
  if (id === '.' || id === '..' || id.includes('..')) return false;
  if (id.includes('/') || id.includes('\\') || id.includes('\0')) return false;
  return RUN_ID_RE.test(id);
}

/**
 * Parse a JSONL string tolerating trailing partial or malformed lines.
 * @param {string} text
 * @returns {Array<Record<string, unknown>>}
 */
export function parseJsonlEvents(text) {
  if (typeof text !== 'string' || text === '') return [];
  const events = [];
  const lines = text.split('\n');
  for (const raw of lines) {
    const line = raw.trim();
    if (line === '') continue;
    try {
      const parsed = JSON.parse(line);
      if (parsed && typeof parsed === 'object') {
        events.push(parsed);
      }
    } catch {
      // Tolerate partial or corrupted lines (e.g. mid-write read or crash tail).
    }
  }
  return events;
}

/**
 * Check if a local process ID is still alive.
 * @param {unknown} pid
 * @returns {boolean | null} true if alive, false if dead, null if unknown.
 */
function isPidAlive(pid) {
  if (typeof pid !== 'number' || !Number.isInteger(pid) || pid <= 0) return null;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    if (err && err.code === 'EPERM') return true;
    return false;
  }
}

/**
 * Extract selected model id and thought level from a `session/new` result payload.
 * Prefers `configOptions` (base model id + thought_level) and falls back to `models.currentModelId`.
 * @param {unknown} result
 * @returns {{ model?: string, thoughtLevel?: string }}
 */
function extractSessionConfig(result) {
  if (!result || typeof result !== 'object') return {};
  const fromOpts = extractConfigFromOptions(result.configOptions);
  let model = fromOpts.model;
  if (!model) {
    if (typeof result.models?.currentModelId === 'string' && result.models.currentModelId) {
      model = result.models.currentModelId;
    } else if (typeof result.models?.currentModel === 'string' && result.models.currentModel) {
      model = result.models.currentModel;
    } else if (typeof result.model === 'string' && result.model) {
      model = result.model;
    }
  }
  return {
    model,
    thoughtLevel: fromOpts.thoughtLevel,
  };
}

/**
 * Apply config updates from `config_applied` or `config_option_update` payloads.
 * @param {Record<string, unknown>} payload
 * @param {{ model?: string, thoughtLevel?: string }} state
 */
function applyConfigDelta(payload, state) {
  if (!payload || typeof payload !== 'object') return;
  if (Array.isArray(payload.configOptions)) {
    const cfg = extractConfigFromOptions(payload.configOptions);
    if (cfg.model) state.model = cfg.model;
    if (cfg.thoughtLevel) state.thoughtLevel = cfg.thoughtLevel;
  }
  if (typeof payload.configId === 'string' && typeof payload.value === 'string' && payload.value.trim() !== '') {
    const val = payload.value.trim();
    if (payload.configId === 'model') state.model = val;
    else if (payload.configId === 'thought_level') state.thoughtLevel = val;
  }
}

/**
 * Extract text string from an ACP content block or block list.
 * @param {unknown} content
 * @returns {string}
 */
function extractBlockText(content) {
  if (typeof content === 'string') return content;
  if (!content || typeof content !== 'object') return '';
  if (content.type === 'text' && typeof content.text === 'string') return content.text;
  if (content.type === 'content' && content.content) return extractBlockText(content.content);
  if (typeof content.text === 'string') return content.text;
  return '';
}

/**
 * Extract combined text from tool_call_update content payload.
 * @param {unknown} content
 * @returns {string}
 */
function extractToolContentText(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return extractBlockText(content);
  const parts = [];
  for (const item of content) {
    const text = extractBlockText(item);
    if (text !== '') parts.push(text);
  }
  return parts.join('\n');
}

/**
 * Create a short single-line preview from prompt text.
 * @param {string} text
 * @param {number} [maxLen]
 * @returns {string}
 */
function makePromptPreview(text, maxLen = 160) {
  const normalized = String(text || '').replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxLen) return normalized;
  return `${normalized.slice(0, maxLen - 1)}…`;
}

const GENERIC_SECTION_HEADING_RE = /^#{1,6}\s*(?:本轮目标|本轮任务|任务目标|目标|需求|背景|上下文|约束|说明|验收与汇报|验收|汇报|当前状态|新上下文|DSH\s*侧的新上下文(?:\s*\/\s*决定)?|goal|objective|task|context|requirements?|background|summary|instructions?|constraints?)\s*[:：]?\s*$/i;
const SUBSTANTIVE_HEADING_LABEL_RE = /^#{1,6}\s*(?:(?:本轮)?(?:目标|任务|需求)|修改[一二三四五六七八九十\d]*|task|goal|objective|requirement)\s*[:：]\s*/i;
const ROLE_PREAMBLE_RE = /^(?:你是(?:实现者|审查者|助手)|工作目录\s*[A-Za-z]:\\|you are (?:the )?(?:implementer|assistant)\b)/i;
const DELEGATE_PREFIX_RE = /^(?:(?:请调用\s*`?subagent_agy`?\s*(?:将以下任务|把以下任务|将附带的内容)?交给\s*AGY\s*搭档(?:处理)?\s*[:：]?)|(?:please\s+call\s+`?subagent_agy`?\s+to\s+hand\s+(?:the\s+following\s+task|the\s+attached\s+content)\s+to\s+the\s+AGY\s+partner\s*[:：]?))\s*/i;

/**
 * Strip inline markdown syntax while preserving readable text and identifiers.
 * @param {string} text
 * @returns {string}
 */
function stripInlineMarkdown(text) {
  return String(text || '')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/(^|[\s(（「【"'`])\*([^*\n]+)\*(?=$|[\s.,!?;:。)）」】"'`])/g, '$1$2')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Extract the first meaningful sentence from a single cleaned line.
 * @param {string} line
 * @returns {string}
 */
function takeFirstSentence(line) {
  const s = String(line || '').trim();
  if (s === '') return '';
  let quoteDepth = 0;
  let parenDepth = 0;
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    if (ch === '「' || ch === '『' || ch === '“') {
      quoteDepth += 1;
      continue;
    }
    if (ch === '」' || ch === '』' || ch === '”') {
      if (quoteDepth > 0) quoteDepth -= 1;
      continue;
    }
    if (ch === '(' || ch === '（' || ch === '[' || ch === '【') {
      parenDepth += 1;
      continue;
    }
    if (ch === ')' || ch === '）' || ch === ']' || ch === '】') {
      if (parenDepth > 0) parenDepth -= 1;
      continue;
    }
    if (quoteDepth > 0 || parenDepth > 0) continue;

    if ((ch === '。' || ch === '；') && i >= 6) {
      return s.slice(0, i).trim();
    }
    if ((ch === '！' || ch === '？') && i >= 6) {
      return s.slice(0, i + 1).trim();
    }
    if ((ch === '.' || ch === '!' || ch === '?') && i >= 8) {
      const next = s[i + 1] || '';
      const atEnd = i === s.length - 1;
      const followedBySpace = next === ' ';
      const isListNumber = ch === '.' && /^\d+$/.test(s.slice(0, i).trim());
      if (!isListNumber && (atEnd || followedBySpace)) {
        return (ch === '.' ? s.slice(0, i) : s.slice(0, i + 1)).trim();
      }
    }
  }
  return s.replace(/[:：]\s*$/, '').trim();
}

/**
 * Extract a concise single-sentence task summary from raw prompt text.
 * @param {string} text
 * @param {number} [maxLen]
 * @returns {string}
 */
export function extractPromptSummary(text, maxLen = 64) {
  const raw = String(text || '').replace(/\r\n?/g, '\n').trim();
  if (raw === '') return '';

  const lines = raw.split('\n');
  let inFence = false;
  let chosen = '';
  let preambleFallback = '';

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (trimmed === '') continue;
    if (trimmed.startsWith('```')) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    if (/^[-*_]{3,}$/.test(trimmed)) continue;
    if (GENERIC_SECTION_HEADING_RE.test(trimmed)) continue;

    const isHeading = /^#{1,6}\s+/.test(trimmed);
    let cleaned = trimmed;
    if (isHeading) {
      if (SUBSTANTIVE_HEADING_LABEL_RE.test(cleaned)) {
        cleaned = cleaned.replace(SUBSTANTIVE_HEADING_LABEL_RE, '');
      } else {
        cleaned = cleaned.replace(/^#{1,6}\s+/, '');
      }
      cleaned = cleaned.replace(/^\d+[.)、]\s*/, '');
    } else {
      cleaned = cleaned
        .replace(/^>\s*/, '')
        .replace(/^[-*•]\s+/, '')
        .replace(/^\d+[.)、]\s*/, '');
    }

    cleaned = cleaned.replace(DELEGATE_PREFIX_RE, '').trim();
    cleaned = stripInlineMarkdown(cleaned);
    if (cleaned === '') continue;

    if (!isHeading && ROLE_PREAMBLE_RE.test(cleaned)) {
      if (!preambleFallback) preambleFallback = cleaned;
      continue;
    }

    if (preambleFallback && !isHeading) {
      // Still scanning for a substantive heading after role preamble; keep first non-preamble line as better fallback.
      preambleFallback = cleaned;
      continue;
    }

    chosen = cleaned;
    break;
  }

  const candidate = chosen || preambleFallback || stripInlineMarkdown(raw);
  const sentence = takeFirstSentence(candidate);
  const normalized = (sentence || candidate).replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxLen) return normalized;
  return `${normalized.slice(0, maxLen - 1).replace(/[\s,，、:：;；]+$/, '')}…`;
}

/**
 * Normalize per-turn token usage fields matching detail view semantics.
 * @param {unknown} raw
 * @returns {{ totalTokens: number, inputTokens?: number, outputTokens?: number, cachedReadTokens?: number, thoughtTokens?: number } | undefined}
 */
function normalizeTurnUsage(raw) {
  if (!raw || typeof raw !== 'object') return undefined;
  const pick = (key) => {
    const val = raw[key];
    return typeof val === 'number' && Number.isFinite(val) && val >= 0 ? val : undefined;
  };
  const inputTokens = pick('inputTokens');
  const outputTokens = pick('outputTokens');
  const cachedReadTokens = pick('cachedReadTokens');
  const thoughtTokens = pick('thoughtTokens');
  let totalTokens = pick('totalTokens');
  if (totalTokens === undefined && (inputTokens !== undefined || outputTokens !== undefined || cachedReadTokens !== undefined)) {
    totalTokens = (inputTokens ?? 0) + (outputTokens ?? 0) + (cachedReadTokens ?? 0);
  }
  if (totalTokens === undefined) return undefined;
  const out = { totalTokens };
  if (inputTokens !== undefined) out.inputTokens = inputTokens;
  if (outputTokens !== undefined) out.outputTokens = outputTokens;
  if (cachedReadTokens !== undefined) out.cachedReadTokens = cachedReadTokens;
  if (thoughtTokens !== undefined) out.thoughtTokens = thoughtTokens;
  return out;
}

/**
 * Determine run status and terminal timestamps from parsed events + file mtime.
 * @param {Array<Record<string, unknown>>} events
 * @param {number} fileMtimeMs
 * @param {number} now
 * @param {(pid: number) => boolean | null} [pidProbe]
 */
function computeLifecycle(events, fileMtimeMs, now, pidProbe = isPidAlive) {
  let startEvent = null;
  let exitEvent = null;
  let resultEvent = null;
  let errorEvent = null;
  let latestEventTs = 0;

  for (const ev of events) {
    if (typeof ev.ts === 'number' && Number.isFinite(ev.ts) && ev.ts > latestEventTs) {
      latestEventTs = ev.ts;
    }
    if (ev.type === 'start' && startEvent === null) startEvent = ev;
    else if (ev.type === 'exit') exitEvent = ev;
    else if (ev.type === 'result') resultEvent = ev;
    else if (ev.type === 'error') errorEvent = ev;
  }

  const startedAt = typeof startEvent?.ts === 'number' ? startEvent.ts : (latestEventTs || fileMtimeMs || now);
  const lastActivityMs = Math.max(latestEventTs || 0, fileMtimeMs || 0, startedAt);
  const stopReason = resultEvent?.result?.stopReason;

  const hasValidPid = typeof startEvent?.pid === 'number'
    && Number.isInteger(startEvent.pid)
    && startEvent.pid > 0;

  if (exitEvent !== null) {
    const endedAt = typeof exitEvent.ts === 'number' ? exitEvent.ts : lastActivityMs;
    let status = 'failed';
    if (stopReason === 'cancelled') status = 'stopped';
    else if (errorEvent !== null) status = 'failed';
    else if (exitEvent.code === 0) status = 'completed';
    return { startedAt, endedAt, status, stale: false, startEvent, exitEvent, resultEvent, errorEvent, lastActivityMs };
  }

  if (resultEvent !== null && now - lastActivityMs > STALE_TIMEOUT_MS) {
    const status = stopReason === 'cancelled' ? 'stopped' : (errorEvent !== null ? 'failed' : 'completed');
    return { startedAt, endedAt: lastActivityMs, status, stale: true, startEvent, exitEvent, resultEvent, errorEvent, lastActivityMs };
  }

  if (!hasValidPid && errorEvent !== null) {
    const status = stopReason === 'cancelled' ? 'stopped' : 'failed';
    return { startedAt, endedAt: lastActivityMs, status, stale: true, startEvent, exitEvent, resultEvent, errorEvent, lastActivityMs };
  }

  const pidAlive = hasValidPid ? pidProbe(startEvent.pid) : null;
  if (pidAlive === true) {
    return { startedAt, endedAt: undefined, status: 'running', stale: false, startEvent, exitEvent, resultEvent, errorEvent, lastActivityMs };
  }

  const ageMs = now - startedAt;
  const idleMs = now - lastActivityMs;
  const isStale = (idleMs > STALE_TIMEOUT_MS && ageMs > STALE_TIMEOUT_MS)
    || (pidAlive === false && idleMs > DEAD_PID_GRACE_MS);

  if (isStale) {
    const status = errorEvent !== null ? 'failed' : 'stopped';
    return { startedAt, endedAt: lastActivityMs, status, stale: true, startEvent, exitEvent, resultEvent, errorEvent, lastActivityMs };
  }

  return { startedAt, endedAt: undefined, status: 'running', stale: false, startEvent, exitEvent, resultEvent, errorEvent, lastActivityMs };
}

/**
 * Summarize a single run from its JSONL events for `/api/agy-runs/list`.
 * @param {string} id
 * @param {Array<Record<string, unknown>>} events
 * @param {{ mtimeMs?: number }} [fileStat]
 * @param {number} [now]
 * @param {(pid: number) => boolean | null} [pidProbe]
 */
export function summarizeRun(id, events, fileStat = {}, now = Date.now(), pidProbe = isPidAlive) {
  const life = computeLifecycle(events, fileStat.mtimeMs ?? 0, now, pidProbe);
  let promptText = '';
  let title;
  const label = typeof life.startEvent?.label === 'string' && life.startEvent.label.trim()
    ? life.startEvent.label.trim()
    : undefined;
  const source = typeof life.startEvent?.source === 'string' && life.startEvent.source.trim()
    ? life.startEvent.source.trim()
    : undefined;
  let dshSessionId = typeof life.startEvent?.dshSessionId === 'string' && life.startEvent.dshSessionId
    ? life.startEvent.dshSessionId
    : undefined;
  let agySessionId;
  let resumed;
  let resumeCount;
  let contextUsage;
  let finalTurnUsage;
  let liveTurnUsage;
  const cfgState = { model: undefined, thoughtLevel: undefined };

  for (const ev of events) {
    if (ev.type === 'prompt' && typeof ev.text === 'string' && promptText === '') {
      promptText = ev.text;
    } else if (ev.type === 'result') {
      const parsedFinal = normalizeTurnUsage(ev.result?.usage);
      if (parsedFinal !== undefined) finalTurnUsage = parsedFinal;
    } else if (ev.type === 'session_new' || ev.type === 'session_resume') {
      if (typeof ev.dshSessionId === 'string' && ev.dshSessionId) dshSessionId = ev.dshSessionId;
      const sid = (typeof ev.agySessionId === 'string' && ev.agySessionId)
        || (typeof ev.result?.sessionId === 'string' && ev.result.sessionId)
        || undefined;
      if (sid) agySessionId = sid;
      if (ev.type === 'session_resume') {
        resumed = true;
        if (typeof ev.resumeCount === 'number' && Number.isInteger(ev.resumeCount) && ev.resumeCount >= 0) {
          resumeCount = ev.resumeCount;
        }
      } else if (resumed === undefined) {
        resumed = false;
      }
      const next = extractSessionConfig(ev.result);
      if (next.model) cfgState.model = next.model;
      if (next.thoughtLevel) cfgState.thoughtLevel = next.thoughtLevel;
    } else if (ev.type === 'config_applied') {
      applyConfigDelta(ev, cfgState);
    } else if (ev.type === 'update' && ev.update && typeof ev.update === 'object') {
      if (ev.update.sessionUpdate === 'session_info_update' && typeof ev.update.title === 'string' && ev.update.title.trim()) {
        title = ev.update.title.trim();
      } else if (ev.update.sessionUpdate === 'config_option_update') {
        applyConfigDelta(ev.update, cfgState);
      } else if (ev.update.sessionUpdate === 'usage_update') {
        const used = ev.update.used;
        const size = ev.update.size;
        if (typeof used === 'number' && Number.isFinite(used) && used >= 0) {
          const ts = typeof ev.ts === 'number' && Number.isFinite(ev.ts) ? ev.ts : life.startedAt;
          contextUsage = {
            used,
            ...(typeof size === 'number' && Number.isFinite(size) && size > 0 ? { size } : {}),
            updatedAt: ts,
          };
        }
        const parsedLive = normalizeTurnUsage(ev.update._meta?.antigravity?.turnUsage);
        if (parsedLive !== undefined) liveTurnUsage = parsedLive;
      }
    }
  }

  const durationMs = life.endedAt !== undefined
    ? Math.max(0, life.endedAt - life.startedAt)
    : Math.max(0, now - life.startedAt);
  const turnUsage = finalTurnUsage ?? liveTurnUsage;
  const runSummary = label || title || extractPromptSummary(promptText);

  const summary = {
    id,
    startedAt: life.startedAt,
    status: life.status,
    stale: life.stale,
    promptPreview: makePromptPreview(promptText),
    cwd: typeof life.startEvent?.cwd === 'string' ? life.startEvent.cwd : '',
    durationMs,
    eventCount: events.length,
  };
  if (runSummary !== '') summary.summary = runSummary;
  if (label !== undefined) summary.label = label;
  if (source !== undefined) summary.source = source;
  if (life.endedAt !== undefined) summary.endedAt = life.endedAt;
  if (title !== undefined) summary.title = title;
  if (cfgState.model !== undefined) summary.model = cfgState.model;
  if (cfgState.thoughtLevel !== undefined) summary.thoughtLevel = cfgState.thoughtLevel;
  if (dshSessionId !== undefined) summary.dshSessionId = dshSessionId;
  if (agySessionId !== undefined) summary.agySessionId = agySessionId;
  if (resumed !== undefined) summary.resumed = resumed;
  if (resumeCount !== undefined) summary.resumeCount = resumeCount;
  if (contextUsage !== undefined) summary.contextUsage = contextUsage;
  if (turnUsage !== undefined) summary.turnUsage = turnUsage;
  return summary;
}

/**
 * Build folded timeline detail for `/api/agy-runs/detail`.
 * @param {string} id
 * @param {Array<Record<string, unknown>>} events
 * @param {{ mtimeMs?: number }} [fileStat]
 * @param {number} [now]
 * @param {(pid: number) => boolean | null} [pidProbe]
 */
export function buildRunDetail(id, events, fileStat = {}, now = Date.now(), pidProbe = isPidAlive) {
  const life = computeLifecycle(events, fileStat.mtimeMs ?? 0, now, pidProbe);
  const timeline = [];
  const toolById = new Map();
  const messageById = new Map();
  const thoughtById = new Map();

  let prompt = '';
  let sessionId;
  let dshSessionId = typeof life.startEvent?.dshSessionId === 'string' && life.startEvent.dshSessionId
    ? life.startEvent.dshSessionId
    : undefined;
  const source = typeof life.startEvent?.source === 'string' && life.startEvent.source.trim()
    ? life.startEvent.source.trim()
    : undefined;
  let resumed;
  let resumeCount;
  let resumeFallback;
  const cfgState = { model: undefined, thoughtLevel: undefined };
  const configErrors = [];
  let tier;
  let title;
  let mode;
  let usage;
  let result;
  let error = life.errorEvent
    ? {
        stage: life.errorEvent.stage,
        message: life.errorEvent.message || life.errorEvent.error?.message || 'Run error',
        error: life.errorEvent.error,
      }
    : undefined;

  for (const ev of events) {
    const ts = typeof ev.ts === 'number' ? ev.ts : life.startedAt;
    if (ev.type === 'prompt' && typeof ev.text === 'string') {
      prompt = prompt === '' ? ev.text : `${prompt}\n${ev.text}`;
      continue;
    }
    if (ev.type === 'resume_fallback') {
      if (typeof ev.dshSessionId === 'string' && ev.dshSessionId) dshSessionId = ev.dshSessionId;
      resumeFallback = {
        previousAgySessionId: typeof ev.previousAgySessionId === 'string' ? ev.previousAgySessionId : undefined,
        previousCwd: typeof ev.previousCwd === 'string' ? ev.previousCwd : undefined,
        cwd: typeof ev.cwd === 'string' ? ev.cwd : undefined,
        cwdChanged: Boolean(ev.cwdChanged),
        message: typeof ev.message === 'string' ? ev.message : (ev.error?.message || 'session/resume failed'),
      };
      continue;
    }
    if ((ev.type === 'session_new' || ev.type === 'session_resume') && ev.result && typeof ev.result === 'object') {
      if (typeof ev.dshSessionId === 'string' && ev.dshSessionId) dshSessionId = ev.dshSessionId;
      if (typeof ev.agySessionId === 'string' && ev.agySessionId) sessionId = ev.agySessionId;
      else if (typeof ev.result.sessionId === 'string') sessionId = ev.result.sessionId;
      if (ev.type === 'session_resume') {
        resumed = true;
        if (typeof ev.resumeCount === 'number' && Number.isInteger(ev.resumeCount) && ev.resumeCount >= 0) {
          resumeCount = ev.resumeCount;
        }
      } else if (resumed === undefined) {
        resumed = false;
      }
      const next = extractSessionConfig(ev.result);
      if (next.model) cfgState.model = next.model;
      if (next.thoughtLevel) cfgState.thoughtLevel = next.thoughtLevel;
      if (typeof ev.result._meta?.antigravity?.tier === 'string') {
        tier = ev.result._meta.antigravity.tier;
      }
      continue;
    }
    if (ev.type === 'config_applied') {
      applyConfigDelta(ev, cfgState);
      continue;
    }
    if (ev.type === 'config_error') {
      configErrors.push({
        configId: typeof ev.configId === 'string' ? ev.configId : '',
        value: typeof ev.value === 'string' ? ev.value : '',
        message: typeof ev.message === 'string' ? ev.message : (ev.error?.message || 'config update failed'),
      });
      continue;
    }
    if (ev.type === 'permission') {
      timeline.push({ kind: 'permission', ts, request: ev.request ?? null });
      continue;
    }
    if (ev.type === 'result') {
      result = ev.result ?? null;
      if (ev.result?.usage) {
        usage = usage
          ? { ...usage, final: ev.result.usage }
          : { ...ev.result.usage, final: ev.result.usage };
      }
      continue;
    }
    if (ev.type !== 'update' || !ev.update || typeof ev.update !== 'object') continue;

    const u = ev.update;
    const kind = u.sessionUpdate;
    if (kind === 'available_commands_update') continue;

    if (kind === 'config_option_update') {
      applyConfigDelta(u, cfgState);
      continue;
    }

    if (kind === 'session_info_update') {
      if (typeof u.title === 'string' && u.title.trim()) title = u.title.trim();
      continue;
    }

    if (kind === 'current_mode_update') {
      if (typeof u.currentModeId === 'string') mode = u.currentModeId;
      else if (typeof u.mode === 'string') mode = u.mode;
      timeline.push({ kind: 'mode', ts, mode: mode ?? null });
      continue;
    }

    if (kind === 'usage_update') {
      usage = {
        used: u.used,
        size: u.size,
        updatedAt: ts,
        turnUsage: u._meta?.antigravity?.turnUsage ?? usage?.turnUsage,
        _meta: u._meta,
        ...(usage?.final ? { final: usage.final } : {}),
      };
      continue;
    }

    if (kind === 'agent_thought_chunk') {
      const text = extractBlockText(u.content);
      const msgId = typeof u.messageId === 'string' && u.messageId ? u.messageId : null;
      let item = msgId !== null ? thoughtById.get(msgId) : undefined;
      if (item === undefined) {
        const last = timeline[timeline.length - 1];
        if (last && last.kind === 'thought' && (msgId === null ? last.id === null : last.id === msgId)) {
          item = last;
        }
      }
      if (item !== undefined) {
        item.text += text;
        item.updatedTs = ts;
      } else {
        item = { kind: 'thought', id: msgId, ts, updatedTs: ts, text };
        timeline.push(item);
        if (msgId !== null) thoughtById.set(msgId, item);
      }
      continue;
    }

    if (kind === 'agent_message_chunk') {
      const text = extractBlockText(u.content);
      const msgId = typeof u.messageId === 'string' && u.messageId ? u.messageId : null;
      let item = msgId !== null ? messageById.get(msgId) : undefined;
      if (item === undefined) {
        const last = timeline[timeline.length - 1];
        if (last && last.kind === 'message' && (msgId === null ? last.id === null : last.id === msgId)) {
          item = last;
        }
      }
      if (item !== undefined) {
        item.text += text;
        item.updatedTs = ts;
      } else {
        item = { kind: 'message', id: msgId, ts, updatedTs: ts, text };
        timeline.push(item);
        if (msgId !== null) messageById.set(msgId, item);
      }
      continue;
    }

    if (kind === 'tool_call' || kind === 'tool_call_update') {
      const callId = typeof u.toolCallId === 'string' && u.toolCallId ? u.toolCallId : `anon-${timeline.length}`;
      let item = toolById.get(callId);
      if (item === undefined) {
        item = {
          kind: 'tool_call',
          toolCallId: callId,
          ts,
          updatedTs: ts,
          title: typeof u.title === 'string' ? u.title : '',
          name: typeof u.name === 'string' ? u.name : '',
          toolKind: typeof u.kind === 'string' ? u.kind : '',
          status: typeof u.status === 'string' ? u.status : 'in_progress',
          locations: Array.isArray(u.locations) ? u.locations : [],
          rawInput: u.rawInput,
          rawOutput: u.rawOutput,
          content: u.content,
          contentText: extractToolContentText(u.content),
        };
        toolById.set(callId, item);
        timeline.push(item);
      } else {
        item.updatedTs = ts;
        if (typeof u.title === 'string' && u.title !== '') item.title = u.title;
        if (typeof u.name === 'string' && u.name !== '') item.name = u.name;
        if (typeof u.kind === 'string' && u.kind !== '') item.toolKind = u.kind;
        if (typeof u.status === 'string' && u.status !== '') item.status = u.status;
        if (Array.isArray(u.locations) && u.locations.length > 0) item.locations = u.locations;
        if (u.rawInput !== undefined) item.rawInput = u.rawInput;
        if (u.rawOutput !== undefined) item.rawOutput = u.rawOutput;
        if (u.content !== undefined) {
          item.content = u.content;
          const nextText = extractToolContentText(u.content);
          if (nextText !== '') item.contentText = nextText;
        }
      }
      continue;
    }

    if (kind === 'plan') {
      const entries = u.entries ?? u.plan ?? u;
      const last = timeline[timeline.length - 1];
      if (last && last.kind === 'plan') {
        last.entries = entries;
        last.updatedTs = ts;
      } else {
        timeline.push({ kind: 'plan', ts, updatedTs: ts, entries });
      }
      continue;
    }

    // Fallback for unknown future ACP update types so the timeline never breaks.
    timeline.push({
      kind: 'other',
      ts,
      sessionUpdate: typeof kind === 'string' ? kind : 'unknown',
      data: u,
    });
  }

  const durationMs = life.endedAt !== undefined
    ? Math.max(0, life.endedAt - life.startedAt)
    : Math.max(0, now - life.startedAt);

  const meta = {
    runId: life.startEvent?.runId ?? id,
    pid: life.startEvent?.pid ?? null,
    cwd: typeof life.startEvent?.cwd === 'string' ? life.startEvent.cwd : '',
    argv: Array.isArray(life.startEvent?.argv) ? life.startEvent.argv : [],
    agyPath: typeof life.startEvent?.agyPath === 'string' ? life.startEvent.agyPath : '',
    startedAt: life.startedAt,
    endedAt: life.endedAt,
    durationMs,
    stale: life.stale,
    exitCode: life.exitEvent?.code ?? null,
    signal: life.exitEvent?.signal ?? null,
    sessionId,
    model: cfgState.model,
    thoughtLevel: cfgState.thoughtLevel,
    tier,
    title,
    label: typeof life.startEvent?.label === 'string' && life.startEvent.label.trim()
      ? life.startEvent.label.trim()
      : undefined,
    mode,
    eventCount: events.length,
  };
  if (dshSessionId !== undefined) meta.dshSessionId = dshSessionId;
  if (source !== undefined) meta.source = source;
  if (resumed !== undefined) meta.resumed = resumed;
  if (resumeCount !== undefined) meta.resumeCount = resumeCount;
  if (resumeFallback !== undefined) meta.resumeFallback = resumeFallback;
  if (configErrors.length > 0) meta.configErrors = configErrors;

  const detail = {
    id,
    meta,
    prompt,
    status: life.status,
    timeline,
    rawLogExpired: false,
  };
  if (usage !== undefined) detail.usage = usage;
  if (result !== undefined) detail.result = result;
  if (error !== undefined) detail.error = error;
  return detail;
}

/**
 * Build a compact permanent session-index record (~1–3 KB) from parsed run events.
 * Preserves card metadata, capped prompt, capped final answer preview, usage, and outcome
 * so turns remain inspectable even after the cold raw `.jsonl` trace is reclaimed.
 * @param {string} id
 * @param {Array<Record<string, unknown>>} events
 * @param {ReturnType<typeof summarizeRun>} [existingSummary]
 * @param {{ mtimeMs?: number }} [fileStat]
 * @param {number} [now]
 * @param {(pid: number) => boolean | null} [pidProbe]
 */
export function buildIndexRecord(id, events, existingSummary, fileStat = {}, now = Date.now(), pidProbe = isPidAlive) {
  const summary = existingSummary || summarizeRun(id, events, fileStat, now, pidProbe);
  const life = computeLifecycle(events, fileStat.mtimeMs ?? 0, now, pidProbe);
  let prompt = '';
  const answerChunks = [];
  let tier;
  let stopReason;
  let resumeFallback;
  const configErrors = [];

  for (const ev of events) {
    if (ev.type === 'prompt' && typeof ev.text === 'string') {
      prompt = prompt === '' ? ev.text : `${prompt}\n${ev.text}`;
    } else if ((ev.type === 'session_new' || ev.type === 'session_resume') && ev.result && typeof ev.result === 'object') {
      if (typeof ev.result._meta?.antigravity?.tier === 'string') {
        tier = ev.result._meta.antigravity.tier;
      }
    } else if (ev.type === 'resume_fallback') {
      resumeFallback = {
        previousAgySessionId: typeof ev.previousAgySessionId === 'string' ? ev.previousAgySessionId : undefined,
        message: typeof ev.message === 'string' ? ev.message : (ev.error?.message || 'session/resume failed'),
      };
    } else if (ev.type === 'config_error') {
      configErrors.push({
        configId: typeof ev.configId === 'string' ? ev.configId : '',
        value: typeof ev.value === 'string' ? ev.value : '',
        message: typeof ev.message === 'string' ? ev.message : (ev.error?.message || 'config update failed'),
      });
    } else if (ev.type === 'result') {
      if (typeof ev.result?.stopReason === 'string') stopReason = ev.result.stopReason;
    } else if (ev.type === 'update' && ev.update && typeof ev.update === 'object' && ev.update.sessionUpdate === 'agent_message_chunk') {
      const text = extractBlockText(ev.update.content);
      if (text) answerChunks.push(text);
    }
  }

  const record = { ...summary };
  const cappedPrompt = capIndexText(prompt, MAX_INDEX_PROMPT_CHARS);
  if (cappedPrompt !== '') record.prompt = cappedPrompt;
  const answerPreview = capIndexText(answerChunks.join(''), MAX_INDEX_ANSWER_CHARS);
  if (answerPreview !== '') record.answerPreview = answerPreview;
  if (tier !== undefined) record.tier = tier;
  if (life.exitEvent) {
    if (life.exitEvent.code !== undefined) record.exitCode = life.exitEvent.code;
    if (life.exitEvent.signal !== undefined) record.signal = life.exitEvent.signal;
  }
  if (stopReason !== undefined) record.stopReason = stopReason;
  if (life.errorEvent) {
    record.errorMessage = life.errorEvent.message || life.errorEvent.error?.message || 'Run error';
    if (typeof life.errorEvent.stage === 'string') record.errorStage = life.errorEvent.stage;
  }
  if (resumeFallback !== undefined) record.resumeFallback = resumeFallback;
  if (configErrors.length > 0) record.configErrors = configErrors;
  return record;
}

/**
 * Convert a compact permanent index record into a `/api/agy-runs/detail` response
 * when the cold raw `.jsonl` trace has already been reclaimed by the byte budget.
 * @param {Record<string, any>} record
 */
export function buildIndexedRunDetail(record) {
  const startedAt = typeof record.startedAt === 'number' ? record.startedAt : 0;
  const endedAt = typeof record.endedAt === 'number' ? record.endedAt : undefined;
  const durationMs = typeof record.durationMs === 'number'
    ? record.durationMs
    : (endedAt !== undefined ? Math.max(0, endedAt - startedAt) : 0);

  const meta = {
    startedAt,
    endedAt,
    durationMs,
    cwd: typeof record.cwd === 'string' ? record.cwd : '',
    sessionId: record.agySessionId,
    model: record.model,
    thoughtLevel: record.thoughtLevel,
    tier: record.tier,
    title: record.title,
    exitCode: record.exitCode ?? null,
    signal: record.signal ?? null,
    stale: Boolean(record.stale),
  };
  if (record.dshSessionId !== undefined) meta.dshSessionId = record.dshSessionId;
  if (record.source !== undefined) meta.source = record.source;
  if (record.resumed !== undefined) meta.resumed = record.resumed;
  if (record.resumeCount !== undefined) meta.resumeCount = record.resumeCount;
  if (record.resumeFallback !== undefined) meta.resumeFallback = record.resumeFallback;
  if (Array.isArray(record.configErrors) && record.configErrors.length > 0) {
    meta.configErrors = record.configErrors;
  }

  const timeline = [];
  if (typeof record.answerPreview === 'string' && record.answerPreview.trim() !== '') {
    timeline.push({
      kind: 'message',
      id: 'indexed-answer',
      ts: endedAt ?? startedAt,
      updatedTs: endedAt ?? startedAt,
      text: record.answerPreview,
    });
  }

  let usage;
  if (record.contextUsage || record.turnUsage) {
    usage = {
      ...(record.contextUsage || {}),
      ...(record.turnUsage ? { final: record.turnUsage, turnUsage: record.turnUsage } : {}),
    };
  }

  const detail = {
    id: record.id,
    meta,
    prompt: typeof record.prompt === 'string' ? record.prompt : (record.promptPreview || ''),
    status: record.status || 'completed',
    timeline,
    rawLogExpired: true,
  };
  if (usage !== undefined) detail.usage = usage;
  if (typeof record.stopReason === 'string') detail.result = { stopReason: record.stopReason };
  if (typeof record.errorMessage === 'string' && record.errorMessage !== '') {
    detail.error = {
      stage: record.errorStage,
      message: record.errorMessage,
    };
  }
  return detail;
}

/**
 * Strip detail-only fields from a permanent index record when serving `/api/agy-runs/list`.
 * @param {Record<string, any>} record
 * @param {boolean} rawLogExpired
 */
function toListSummaryFromIndex(record, rawLogExpired) {
  const {
    prompt: _prompt,
    answerPreview: _answerPreview,
    exitCode: _exitCode,
    signal: _signal,
    stopReason: _stopReason,
    errorMessage: _errorMessage,
    errorStage: _errorStage,
    resumeFallback: _resumeFallback,
    configErrors: _configErrors,
    indexedAt: _indexedAt,
    updatedAt: _updatedAt,
    tier: _tier,
    ...summary
  } = record;
  return { ...summary, rawLogExpired };
}

/**
 * Parse stdout of `agy usage --json` into normalized quota groups.
 * @param {string} stdoutText
 * @returns {{ description?: string, groups: Array<{ name: string, description: string, buckets: Array<{ id: string, name: string, description: string, window: string, remaining_fraction: number, reset_time: string | null }> }> }}
 */
export function parseQuotaOutput(stdoutText) {
  const raw = JSON.parse(String(stdoutText || '').trim());
  if (!raw || typeof raw !== 'object') {
    throw new Error('agy usage returned empty or non-object JSON');
  }
  if (typeof raw.status === 'string' && raw.status !== 'SUCCESS') {
    throw new Error(raw.error || `agy usage status=${raw.status}`);
  }
  const data = raw.command?.data;
  const rawGroups = Array.isArray(data?.groups) ? data.groups : null;
  if (rawGroups === null) {
    throw new Error('agy usage JSON missing command.data.groups');
  }
  const groups = rawGroups.map((group) => ({
    name: typeof group?.name === 'string' ? group.name : 'Quota',
    description: typeof group?.description === 'string' ? group.description : '',
    buckets: (Array.isArray(group?.buckets) ? group.buckets : []).map((bucket) => ({
      id: typeof bucket?.id === 'string' ? bucket.id : '',
      name: typeof bucket?.name === 'string' ? bucket.name : '',
      description: typeof bucket?.description === 'string' ? bucket.description : '',
      window: typeof bucket?.window === 'string' ? bucket.window : '',
      remaining_fraction: typeof bucket?.remaining_fraction === 'number' && Number.isFinite(bucket.remaining_fraction)
        ? Math.max(0, Math.min(1, bucket.remaining_fraction))
        : 0,
      reset_time: typeof bucket?.reset_time === 'string' ? bucket.reset_time : null,
    })),
  }));
  return {
    description: typeof data?.description === 'string' ? data.description : undefined,
    groups,
  };
}

/**
 * Execute `agy usage --json` with a hard timeout.
 * @param {string} bin
 * @param {number} timeoutMs
 * @returns {Promise<string>}
 */
function execAgyUsage(bin, timeoutMs) {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(bin, ['usage', '--json'], {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let stdout = '';
    let stderr = '';
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { child.kill(); } catch {}
      rejectPromise(new Error(`agy usage timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    child.stdout.on('data', chunk => { stdout += chunk.toString('utf8'); });
    child.stderr.on('data', chunk => { stderr += chunk.toString('utf8'); });

    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      rejectPromise(err);
    });

    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (code !== 0) {
        const msg = stderr.trim() || `agy usage exited with code ${code}`;
        rejectPromise(new Error(msg));
        return;
      }
      resolvePromise(stdout);
    });
  });
}

/**
 * Create a 60s cached quota fetcher with single-flight deduplication and stale fallback.
 * @param {{ agyBin?: string, ttlMs?: number, timeoutMs?: number, runUsageCommand?: (bin: string, timeoutMs: number) => Promise<string>, now?: () => number }} [options]
 */
export function createQuotaService(options = {}) {
  const ttlMs = options.ttlMs ?? QUOTA_TTL_MS;
  const timeoutMs = options.timeoutMs ?? QUOTA_TIMEOUT_MS;
  const nowFn = options.now ?? (() => Date.now());
  const runUsage = options.runUsageCommand ?? execAgyUsage;

  let lastSuccess = null;
  let lastSnapshot = null;
  let lastFetchedAt = 0;
  let inFlight = null;

  const fetchFresh = async () => {
    const { bin } = resolveAgyBin(options.agyBin);
    const fetchedAt = nowFn();
    if (bin === null) {
      const error = 'agy binary not found (set DSH_AGY_BIN or install agy)';
      lastSnapshot = {
        fetchedAt: lastSuccess?.fetchedAt ?? fetchedAt,
        ok: false,
        stale: lastSuccess !== null,
        error,
        groups: lastSuccess?.groups ?? [],
      };
      return lastSnapshot;
    }
    try {
      const raw = await runUsage(bin, timeoutMs);
      const parsed = parseQuotaOutput(raw);
      const payload = {
        fetchedAt: nowFn(),
        ok: true,
        groups: parsed.groups,
      };
      if (parsed.description) payload.description = parsed.description;
      lastSuccess = payload;
      lastSnapshot = payload;
      lastFetchedAt = payload.fetchedAt;
      return payload;
    } catch (err) {
      const error = err?.message || String(err);
      lastSnapshot = {
        fetchedAt: lastSuccess?.fetchedAt ?? nowFn(),
        ok: false,
        stale: lastSuccess !== null,
        error,
        groups: lastSuccess?.groups ?? [],
      };
      return lastSnapshot;
    }
  };

  const getQuota = async ({ force = false } = {}) => {
    const currentNow = nowFn();
    if (!force && lastSnapshot !== null && (currentNow - lastFetchedAt) < ttlMs) {
      return lastSnapshot;
    }
    if (inFlight === null) {
      inFlight = fetchFresh().finally(() => { inFlight = null; });
    }
    return inFlight;
  };

  const refreshIfStale = async (minAgeMs = 10_000) => {
    const currentNow = nowFn();
    if (inFlight !== null) return inFlight;
    if (lastSnapshot !== null && (currentNow - lastFetchedAt) < minAgeMs) return lastSnapshot;
    inFlight = fetchFresh().finally(() => { inFlight = null; });
    return inFlight;
  };

  const getCached = () => lastSnapshot;

  return { getQuota, refreshIfStale, getCached };
}

/**
 * Reclaim oldest cold raw `.jsonl` trace files once total size exceeds `maxRunsBytes`.
 * Guarantees index-before-evict: every finished run with a `dshSessionId` is persisted
 * into its permanent session index before its raw `.jsonl` file is unlinked, and
 * currently running runs are never evicted.
 * @param {{
 *   runsDir: string,
 *   sessionsDir: string,
 *   maxRunsBytes: number,
 *   protectRunId?: string,
 *   nowFn?: () => number,
 *   pidProbe?: (pid: number) => boolean | null,
 *   indexedIds?: Set<string>,
 * }} opts
 */
async function pruneRawRunsByBytes(opts) {
  const {
    runsDir,
    sessionsDir,
    maxRunsBytes,
    protectRunId,
    nowFn = () => Date.now(),
    pidProbe = isPidAlive,
    indexedIds,
  } = opts;
  // `0` explicitly means unlimited (never evict cold raw traces).
  if (maxRunsBytes === 0) return;
  const budget = Number(maxRunsBytes);
  if (!Number.isFinite(budget) || budget <= 0) return;
  try {
    const names = (await readdir(runsDir)).filter((f) => f.endsWith('.jsonl'));
    if (names.length === 0) return;

    const stats = await Promise.all(names.map(async (fileName) => {
      const id = fileName.slice(0, -6);
      if (!validateRunId(id)) return null;
      const full = join(runsDir, fileName);
      try {
        const st = await stat(full);
        return { id, name: fileName, full, size: st.size, mtimeMs: st.mtimeMs };
      } catch {
        return null;
      }
    }));

    const valid = stats.filter(Boolean);
    let totalBytes = valid.reduce((sum, item) => sum + item.size, 0);
    if (totalBytes <= budget) return;

    // Evict oldest cold raw traces first while protecting active/running runs.
    const oldestFirst = [...valid].sort(
      (a, b) => a.mtimeMs - b.mtimeMs || a.name.localeCompare(b.name),
    );
    const currentNow = nowFn();

    for (const item of oldestFirst) {
      if (totalBytes <= budget) break;
      if (protectRunId && item.id === protectRunId) continue;

      let canEvict = true;
      try {
        const content = await readFile(item.full, 'utf8');
        const events = parseJsonlEvents(content);
        const summary = summarizeRun(item.id, events, { mtimeMs: item.mtimeMs }, currentNow, pidProbe);
        if (summary.status === 'running') {
          canEvict = false;
        } else if (summary.dshSessionId) {
          const record = buildIndexRecord(item.id, events, summary, { mtimeMs: item.mtimeMs }, currentNow, pidProbe);
          await upsertSessionRuns(sessionsDir, summary.dshSessionId, [record], nowFn);
          if (indexedIds) indexedIds.add(item.id);
        }
      } catch {
        // If the file vanished or failed to index, skip eviction to avoid losing unindexed history.
        canEvict = false;
      }

      if (!canEvict) continue;
      try {
        await unlink(item.full);
        totalBytes -= item.size;
      } catch {
        // Concurrent unlink is non-fatal.
      }
    }
  } catch {
    // Missing directory or concurrent unlink is non-fatal.
  }
}

/**
 * Create the host API handlers for `/api/agy-runs/*`.
 * Implements hot/cold tiered storage:
 * - Hot tier (`sessions/<dshSessionId>.json`): permanent lightweight per-session turn index.
 * - Cold tier (`runs/<runId>.jsonl`): full step-by-step trace logs bounded by `maxRunsBytes`.
 * @param {{
 *   runsDir?: string,
 *   sessionsDir?: string,
 *   settingsPath?: string,
 *   bindingsPath?: string,
 *   maxRunsBytes?: number,
 *   autoOpen?: boolean,
 *   quotaService?: ReturnType<typeof createQuotaService>,
 *   now?: () => number,
 *   pidProbe?: (pid: number) => boolean | null,
 * }} [options]
 */
export function createRunsService(options = {}) {
  const runsDir = resolve(options.runsDir || defaultRunsDir());
  const sessionsDir = resolve(
    options.sessionsDir
      || (options.runsDir ? join(dirname(runsDir), 'sessions') : defaultSessionsDir()),
  );
  const settingsPath = resolve(options.settingsPath || defaultSettingsPath());
  const bindingsPath = resolve(options.bindingsPath || defaultBindingsPath());
  const envBudget = (() => {
    const raw = process.env.DSH_AGY_MAX_RUNS_BYTES;
    if (typeof raw !== 'string' || raw.trim() === '') return null;
    const res = validateMaxRunsBytes(raw.trim());
    return res.ok ? res.value : null;
  })();
  const optBudgetRes = options.maxRunsBytes !== undefined ? validateMaxRunsBytes(options.maxRunsBytes) : { ok: true, value: null };
  const defaultMaxRunsBytes = optBudgetRes.ok && optBudgetRes.value !== null
    ? optBudgetRes.value
    : (envBudget !== null ? envBudget : DEFAULT_MAX_RUNS_BYTES);
  const maxRunsBytes = defaultMaxRunsBytes;
  const autoOpen = options.autoOpen !== false;
  const nowFn = options.now ?? (() => Date.now());
  const pidProbe = options.pidProbe ?? isPidAlive;
  const quotaService = options.quotaService ?? createQuotaService({ agyBin: options.agyBin, now: nowFn });
  const getProvider = typeof options.getProvider === 'function' ? options.getProvider : null;
  const resolveSessionCwd = typeof options.resolveSessionCwd === 'function' ? options.resolveSessionCwd : null;
  const defaultCwd = typeof options.defaultCwd === 'function' ? options.defaultCwd : (() => process.cwd());
  /** @type {Map<string, { handleId: string, runId: string | null, dshSessionId: string, queued: boolean, startedAt: number, handle: { id: string, result: Promise<any>, dispose: () => Promise<void> } }>} */
  const activeDirectRuns = new Map();

  const resolveEffectiveMaxRunsBytes = async (savedSettings) => {
    const saved = savedSettings ?? await readSettings(settingsPath);
    if (typeof saved.maxRunsBytes === 'number' && Number.isFinite(saved.maxRunsBytes) && saved.maxRunsBytes >= 0) {
      return saved.maxRunsBytes;
    }
    return defaultMaxRunsBytes;
  };

  const measureRunsDirBytes = async () => {
    try {
      const names = (await readdir(runsDir)).filter((f) => f.endsWith('.jsonl'));
      if (names.length === 0) return 0;
      const sizes = await Promise.all(names.map(async (fileName) => {
        try {
          return (await stat(join(runsDir, fileName))).size;
        } catch {
          return 0;
        }
      }));
      return sizes.reduce((sum, n) => sum + n, 0);
    } catch {
      return 0;
    }
  };

  let initializedRunMap = false;
  const knownStatuses = new Map();
  let cachedCatalog = null;
  /** @type {Map<string, { mtimeMs: number, size: number, summary: any, indexRecord: any, catalog: any }>} */
  const summaryCache = new Map();
  /** @type {Set<string>} */
  const indexedIds = new Set();

  const discoverCatalogFromRuns = async () => {
    let fileNames = [];
    try {
      fileNames = (await readdir(runsDir)).filter(f => f.endsWith('.jsonl'));
    } catch (err) {
      if (!err || err.code !== 'ENOENT') throw err;
    }
    if (fileNames.length === 0) return buildFallbackCatalog();

    const entries = await Promise.all(fileNames.map(async (fileName) => {
      const id = fileName.slice(0, -6);
      if (!validateRunId(id)) return null;
      const full = join(runsDir, fileName);
      try {
        const st = await stat(full);
        return { id, full, mtimeMs: st.mtimeMs };
      } catch {
        return null;
      }
    }));

    const sorted = entries
      .filter(Boolean)
      .sort((a, b) => b.mtimeMs - a.mtimeMs || b.id.localeCompare(a.id));

    for (const item of sorted.slice(0, 10)) {
      try {
        const content = await readFile(item.full, 'utf8');
        const events = parseJsonlEvents(content);
        const extracted = extractCatalogFromEvents(events);
        if (extracted !== null) {
          cachedCatalog = { ...extracted, catalogSource: 'runs' };
          return cachedCatalog;
        }
      } catch {
        // Ignore files disappearing mid-scan.
      }
    }

    return cachedCatalog || buildFallbackCatalog();
  };

  const getSettings = async () => {
    const [saved, catalog, runsUsageBytes] = await Promise.all([
      readSettings(settingsPath),
      discoverCatalogFromRuns(),
      measureRunsDirBytes(),
    ]);
    const effectiveMaxRunsBytes = await resolveEffectiveMaxRunsBytes(saved);
    return {
      model: saved.model,
      thoughtLevel: saved.thoughtLevel,
      maxRunsBytes: saved.maxRunsBytes,
      effectiveMaxRunsBytes,
      runsUsageBytes,
      updatedAt: saved.updatedAt,
      defaults: {
        ...catalog.defaults,
        maxRunsBytes: defaultMaxRunsBytes,
      },
      options: {
        models: catalog.models,
        thoughtLevels: catalog.thoughtLevels,
        maxRunsBytes: DEFAULT_MAX_RUNS_BYTES_OPTIONS.map((o) => ({ ...o })),
      },
      catalogSource: catalog.catalogSource,
    };
  };

  const updateSettings = async (request) => {
    let body;
    try {
      body = await request.json();
    } catch {
      return { status: 400, body: { error: 'invalid JSON body' } };
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return { status: 400, body: { error: 'request body must be a JSON object' } };
    }

    const hasModel = Object.prototype.hasOwnProperty.call(body, 'model');
    const hasThought = Object.prototype.hasOwnProperty.call(body, 'thoughtLevel')
      || Object.prototype.hasOwnProperty.call(body, 'thought_level');
    const hasMaxRunsBytes = Object.prototype.hasOwnProperty.call(body, 'maxRunsBytes')
      || Object.prototype.hasOwnProperty.call(body, 'max_runs_bytes');
    if (!hasModel && !hasThought && !hasMaxRunsBytes) {
      return { status: 400, body: { error: 'expected at least one of model, thoughtLevel, or maxRunsBytes' } };
    }

    const patch = {};
    if (hasModel) {
      const res = validateConfigValue(body.model, 'model');
      if (!res.ok) return { status: 400, body: { error: res.error } };
      patch.model = res.value;
    }
    if (hasThought) {
      const rawThought = Object.prototype.hasOwnProperty.call(body, 'thoughtLevel')
        ? body.thoughtLevel
        : body.thought_level;
      const res = validateConfigValue(rawThought, 'thoughtLevel');
      if (!res.ok) return { status: 400, body: { error: res.error } };
      patch.thoughtLevel = res.value;
    }
    if (hasMaxRunsBytes) {
      const rawBytes = Object.prototype.hasOwnProperty.call(body, 'maxRunsBytes')
        ? body.maxRunsBytes
        : body.max_runs_bytes;
      const res = validateMaxRunsBytes(rawBytes);
      if (!res.ok) return { status: 400, body: { error: res.error } };
      patch.maxRunsBytes = res.value;
    }

    await writeSettings(settingsPath, patch, nowFn);
    if (hasMaxRunsBytes) {
      await prune();
    }
    return { status: 200, body: await getSettings() };
  };

  const indexRunFile = async (runId) => {
    if (!validateRunId(runId)) return null;
    const full = resolve(runsDir, `${runId}.jsonl`);
    if (dirname(full) !== runsDir) return null;
    try {
      const [st, content] = await Promise.all([stat(full), readFile(full, 'utf8')]);
      const currentNow = nowFn();
      const events = parseJsonlEvents(content);
      const summary = summarizeRun(runId, events, { mtimeMs: st.mtimeMs }, currentNow, pidProbe);
      const indexRecord = buildIndexRecord(runId, events, summary, { mtimeMs: st.mtimeMs }, currentNow, pidProbe);
      const catalog = extractCatalogFromEvents(events);
      summaryCache.set(runId, { mtimeMs: st.mtimeMs, size: st.size, summary, indexRecord, catalog });
      if (summary.status !== 'running' && summary.dshSessionId) {
        await upsertSessionRuns(sessionsDir, summary.dshSessionId, [indexRecord], nowFn);
        indexedIds.add(runId);
      }
      return indexRecord;
    } catch {
      return null;
    }
  };

  const backfillExistingRawRuns = async () => {
    let fileNames = [];
    try {
      fileNames = (await readdir(runsDir)).filter((f) => f.endsWith('.jsonl'));
    } catch {
      return;
    }
    const currentNow = nowFn();
    /** @type {Map<string, Array<Record<string, any>>>} */
    const pendingBySession = new Map();

    for (const fileName of fileNames) {
      const id = fileName.slice(0, -6);
      if (!validateRunId(id) || indexedIds.has(id)) continue;
      const full = join(runsDir, fileName);
      try {
        const st = await stat(full);
        const cached = summaryCache.get(id);
        let summary;
        let indexRecord;
        let catalog;
        if (cached && cached.mtimeMs === st.mtimeMs && cached.size === st.size && cached.summary.status !== 'running') {
          ({ summary, indexRecord, catalog } = cached);
        } else {
          const content = await readFile(full, 'utf8');
          const events = parseJsonlEvents(content);
          summary = summarizeRun(id, events, { mtimeMs: st.mtimeMs }, currentNow, pidProbe);
          indexRecord = buildIndexRecord(id, events, summary, { mtimeMs: st.mtimeMs }, currentNow, pidProbe);
          catalog = extractCatalogFromEvents(events);
          summaryCache.set(id, { mtimeMs: st.mtimeMs, size: st.size, summary, indexRecord, catalog });
        }
        if (summary.status !== 'running' && summary.dshSessionId) {
          let batch = pendingBySession.get(summary.dshSessionId);
          if (!batch) {
            batch = [];
            pendingBySession.set(summary.dshSessionId, batch);
          }
          batch.push(indexRecord);
        }
      } catch {
        // Ignore files vanishing mid-scan.
      }
    }

    for (const [sid, batch] of pendingBySession.entries()) {
      try {
        await upsertSessionRuns(sessionsDir, sid, batch, nowFn);
        for (const rec of batch) indexedIds.add(rec.id);
      } catch {
        // Non-fatal; will retry on next poll or prune.
      }
    }
  };

  const prune = async (protectRunId) => {
    await backfillExistingRawRuns();
    const effectiveBudget = await resolveEffectiveMaxRunsBytes();
    await pruneRawRunsByBytes({
      runsDir,
      sessionsDir,
      maxRunsBytes: effectiveBudget,
      protectRunId,
      nowFn,
      pidProbe,
      indexedIds,
    });
  };

  const indexAndPrune = async (runId) => {
    await indexRunFile(runId);
    const effectiveBudget = await resolveEffectiveMaxRunsBytes();
    await pruneRawRunsByBytes({
      runsDir,
      sessionsDir,
      maxRunsBytes: effectiveBudget,
      nowFn,
      pidProbe,
      indexedIds,
    });
  };

  const listRuns = async (opts = {}) => {
    const filterDshSessionId = typeof opts?.dshSessionId === 'string' && opts.dshSessionId.trim() !== ''
      ? opts.dshSessionId.trim()
      : null;

    let fileNames = [];
    try {
      fileNames = (await readdir(runsDir)).filter(f => f.endsWith('.jsonl'));
    } catch (err) {
      if (!err || err.code !== 'ENOENT') throw err;
    }

    const currentNow = nowFn();
    const seenIds = new Set();
    const parsedRuns = [];
    /** @type {Map<string, Array<Record<string, any>>>} */
    const unindexedBySession = new Map();

    for (const fileName of fileNames) {
      const id = fileName.slice(0, -6);
      if (!validateRunId(id)) continue;
      seenIds.add(id);
      const full = join(runsDir, fileName);
      try {
        const st = await stat(full);
        const cached = summaryCache.get(id);
        let summary;
        let indexRecord;
        let catalog;
        if (
          cached
          && cached.mtimeMs === st.mtimeMs
          && cached.size === st.size
          && cached.summary.status !== 'running'
        ) {
          ({ summary, indexRecord, catalog } = cached);
        } else {
          const content = await readFile(full, 'utf8');
          const events = parseJsonlEvents(content);
          summary = summarizeRun(id, events, { mtimeMs: st.mtimeMs }, currentNow, pidProbe);
          indexRecord = buildIndexRecord(id, events, summary, { mtimeMs: st.mtimeMs }, currentNow, pidProbe);
          catalog = extractCatalogFromEvents(events);
          summaryCache.set(id, { mtimeMs: st.mtimeMs, size: st.size, summary, indexRecord, catalog });
        }
        parsedRuns.push({ summary, catalog });
        if (summary.status !== 'running' && summary.dshSessionId && !indexedIds.has(id)) {
          let batch = unindexedBySession.get(summary.dshSessionId);
          if (!batch) {
            batch = [];
            unindexedBySession.set(summary.dshSessionId, batch);
          }
          batch.push(indexRecord);
        }
      } catch {
        // Ignore files disappearing mid-scan.
      }
    }

    for (const id of summaryCache.keys()) {
      if (!seenIds.has(id)) summaryCache.delete(id);
    }

    if (unindexedBySession.size > 0) {
      for (const [sid, batch] of unindexedBySession.entries()) {
        try {
          await upsertSessionRuns(sessionsDir, sid, batch, nowFn);
          for (const rec of batch) indexedIds.add(rec.id);
        } catch {
          // Non-fatal; retry next scan.
        }
      }
    }

    parsedRuns.sort((a, b) => b.summary.startedAt - a.summary.startedAt || b.summary.id.localeCompare(a.summary.id));
    const liveSummaries = parsedRuns.map((item) => item.summary);

    for (const item of parsedRuns.slice(0, 10)) {
      if (item.catalog !== null) {
        cachedCatalog = { ...item.catalog, catalogSource: 'runs' };
        break;
      }
    }

    let shouldRefreshQuota = false;
    if (!initializedRunMap) {
      initializedRunMap = true;
      for (const run of liveSummaries) knownStatuses.set(run.id, run.status);
    } else {
      for (const run of liveSummaries) {
        const prev = knownStatuses.get(run.id);
        if (prev === undefined || (prev === 'running' && run.status !== 'running')) {
          shouldRefreshQuota = true;
        }
        knownStatuses.set(run.id, run.status);
      }
    }

    if (shouldRefreshQuota) {
      void quotaService.refreshIfStale(10_000);
    }

    // Merge permanent hot-tier index with live/present cold-tier runs.
    /** @type {Map<string, any>} */
    const mergedById = new Map();
    if (filterDshSessionId !== null) {
      const idx = await readSessionIndex(sessionsDir, filterDshSessionId);
      for (const rec of Object.values(idx.runs)) {
        indexedIds.add(rec.id);
        mergedById.set(rec.id, toListSummaryFromIndex(rec, !seenIds.has(rec.id)));
      }
      for (const run of liveSummaries) {
        if (run.dshSessionId === filterDshSessionId) {
          mergedById.set(run.id, { ...run, rawLogExpired: false });
        }
      }
    } else {
      const allIndexes = await readAllSessionIndexes(sessionsDir);
      for (const idx of allIndexes) {
        for (const rec of Object.values(idx.runs)) {
          indexedIds.add(rec.id);
          mergedById.set(rec.id, toListSummaryFromIndex(rec, !seenIds.has(rec.id)));
        }
      }
      for (const run of liveSummaries) {
        mergedById.set(run.id, { ...run, rawLogExpired: false });
      }
    }

    const mergedRuns = Array.from(mergedById.values()).sort(
      (a, b) => (b.startedAt || 0) - (a.startedAt || 0) || String(b.id || '').localeCompare(String(a.id || '')),
    );

    const bindingStore = await readBindings(bindingsPath);
    const filteredBindings = filterDshSessionId !== null
      ? (Object.prototype.hasOwnProperty.call(bindingStore.bindings, filterDshSessionId)
        ? { [filterDshSessionId]: bindingStore.bindings[filterDshSessionId] }
        : {})
      : bindingStore.bindings;

    const activeDirect = Array.from(activeDirectRuns.values())
      .filter((item) => filterDshSessionId === null || item.dshSessionId === filterDshSessionId)
      .map((item) => ({
        handleId: item.handleId,
        runId: item.runId,
        dshSessionId: item.dshSessionId,
        queued: item.queued,
        startedAt: item.startedAt,
      }));

    return {
      runs: mergedRuns,
      quota: quotaService.getCached(),
      config: { autoOpen },
      bindings: filteredBindings,
      activeDirectRuns: activeDirect,
    };
  };

  const sendDirectMessage = async (request) => {
    let body;
    try {
      body = await request.json();
    } catch {
      return { status: 400, body: { error: 'invalid JSON body' } };
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return { status: 400, body: { error: 'request body must be a JSON object' } };
    }

    const dshSessionId = typeof body.dshSessionId === 'string' ? body.dshSessionId.trim() : '';
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    if (dshSessionId === '') {
      return { status: 400, body: { error: 'dshSessionId is required' } };
    }
    if (text === '') {
      return { status: 400, body: { error: 'text is required' } };
    }

    const provider = getProvider ? getProvider() : null;
    if (!provider || typeof provider.start !== 'function') {
      return { status: 503, body: { error: 'AGY provider is not ready yet' } };
    }

    let cwd = null;
    if (resolveSessionCwd) {
      try {
        const resolved = resolveSessionCwd(dshSessionId);
        if (typeof resolved === 'string' && resolved.trim() !== '') cwd = resolved.trim();
      } catch {}
    }
    if (!cwd) {
      const existingBinding = await getBinding(bindingsPath, dshSessionId);
      if (existingBinding && typeof existingBinding.cwd === 'string' && existingBinding.cwd.trim() !== '') {
        cwd = existingBinding.cwd.trim();
      }
    }
    if (!cwd && typeof body.cwd === 'string' && body.cwd.trim() !== '') {
      cwd = body.cwd.trim();
    }
    if (!cwd) {
      try {
        const fallback = defaultCwd();
        if (typeof fallback === 'string' && fallback.trim() !== '') cwd = fallback.trim();
      } catch {}
    }
    if (!cwd) {
      return { status: 400, body: { error: 'could not resolve working directory for session' } };
    }

    let createdRunId = null;
    let entryRef = null;
    const label = extractPromptSummary(text) || makePromptPreview(text, 80);

    try {
      const handle = await provider.start({
        parent: { session: { id: dshSessionId } },
        dshSessionId,
        cwd,
        prompt: [{ type: 'text', text }],
        label,
        source: 'direct',
        onRunCreated: (rid) => {
          createdRunId = rid;
          if (entryRef) {
            entryRef.runId = rid;
            entryRef.queued = false;
          }
        },
      });
      const entry = {
        handleId: handle.id,
        runId: handle.runId ?? createdRunId,
        dshSessionId,
        queued: Boolean(handle.queued && !(handle.runId ?? createdRunId)),
        startedAt: nowFn(),
        handle,
      };
      entryRef = entry;
      activeDirectRuns.set(handle.id, entry);

      void Promise.resolve(handle.result)
        .catch(() => {})
        .finally(() => {
          activeDirectRuns.delete(handle.id);
          void quotaService.refreshIfStale(10_000);
        });

      return {
        status: 200,
        body: {
          ok: true,
          handleId: entry.handleId,
          runId: entry.runId,
          queued: entry.queued,
          dshSessionId,
          cwd,
        },
      };
    } catch (err) {
      return {
        status: 500,
        body: { error: err?.message || String(err) },
      };
    }
  };

  const cancelDirectRun = async (request) => {
    let body;
    try {
      body = await request.json();
    } catch {
      return { status: 400, body: { error: 'invalid JSON body' } };
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return { status: 400, body: { error: 'request body must be a JSON object' } };
    }
    const targetId = typeof body.id === 'string' ? body.id.trim() : '';
    const dshSessionId = typeof body.dshSessionId === 'string' ? body.dshSessionId.trim() : '';
    if (targetId === '' && dshSessionId === '') {
      return { status: 400, body: { error: 'expected id or dshSessionId' } };
    }

    const matched = [];
    for (const entry of activeDirectRuns.values()) {
      const idMatch = targetId !== '' && (entry.handleId === targetId || entry.runId === targetId);
      const sessMatch = targetId === '' && dshSessionId !== '' && entry.dshSessionId === dshSessionId;
      if (idMatch || sessMatch) matched.push(entry);
    }

    await Promise.all(matched.map((entry) => Promise.resolve(entry.handle.dispose()).catch(() => {})));
    return {
      status: 200,
      body: {
        ok: true,
        cancelled: matched.map((entry) => entry.runId || entry.handleId),
      },
    };
  };

  const getRunDetail = async (id, opts = {}) => {
    if (!validateRunId(id)) {
      return { status: 400, body: { error: 'invalid run id' } };
    }
    const target = resolve(runsDir, `${id}.jsonl`);
    if (dirname(target) !== runsDir) {
      return { status: 400, body: { error: 'invalid run id' } };
    }
    try {
      const [st, content] = await Promise.all([stat(target), readFile(target, 'utf8')]);
      const events = parseJsonlEvents(content);
      return {
        status: 200,
        body: buildRunDetail(id, events, { mtimeMs: st.mtimeMs }, nowFn(), pidProbe),
      };
    } catch (err) {
      if (err && err.code === 'ENOENT') {
        const indexed = await findIndexedRun(sessionsDir, id, opts?.dshSessionId ?? '');
        if (indexed !== null) {
          return {
            status: 200,
            body: buildIndexedRunDetail(indexed),
          };
        }
        return { status: 404, body: { error: 'run not found' } };
      }
      throw err;
    }
  };

  const handleRequest = async (request) => {
    const url = new URL(request.url, 'http://localhost');
    if (url.pathname === '/api/agy-runs/list') {
      const dshSessionId = url.searchParams.get('dshSessionId') ?? '';
      return jsonResponse(await listRuns({ dshSessionId }));
    }
    if (url.pathname === '/api/agy-runs/detail') {
      const id = url.searchParams.get('id') ?? '';
      const dshSessionId = url.searchParams.get('dshSessionId') ?? '';
      const res = await getRunDetail(id, { dshSessionId });
      return jsonResponse(res.body, res.status);
    }
    if (url.pathname === '/api/agy-runs/quota') {
      const force = url.searchParams.get('force') === '1' || url.searchParams.get('force') === 'true';
      return jsonResponse(await quotaService.getQuota({ force }));
    }
    if (url.pathname === '/api/agy-runs/settings') {
      const method = (request.method || 'GET').toUpperCase();
      if (method === 'GET') {
        return jsonResponse(await getSettings());
      }
      if (method === 'POST') {
        const res = await updateSettings(request);
        return jsonResponse(res.body, res.status);
      }
      return jsonResponse({ error: 'method not allowed' }, 405);
    }
    if (url.pathname === '/api/agy-runs/direct') {
      const method = (request.method || 'GET').toUpperCase();
      if (method !== 'POST') return jsonResponse({ error: 'method not allowed' }, 405);
      const res = await sendDirectMessage(request);
      return jsonResponse(res.body, res.status);
    }
    if (url.pathname === '/api/agy-runs/cancel') {
      const method = (request.method || 'GET').toUpperCase();
      if (method !== 'POST') return jsonResponse({ error: 'method not allowed' }, 405);
      const res = await cancelDirectRun(request);
      return jsonResponse(res.body, res.status);
    }
    return jsonResponse({ error: 'not found' }, 404);
  };

  return {
    runsDir,
    sessionsDir,
    settingsPath,
    bindingsPath,
    maxRunsBytes,
    listRuns,
    getRunDetail,
    getSettings,
    updateSettings,
    sendDirectMessage,
    cancelDirectRun,
    getBindings: () => readBindings(bindingsPath),
    quotaService,
    handleRequest,
    indexRunFile,
    indexAndPrune,
    prune,
  };
}

/**
 * Cordis host plugin entrypoint: register `/api/agy-runs/*` routes inside the connection fence
 * and the persistent-binding `agy` subagent provider inside the subagents fence.
 * @param {any} ctx
 * @param {{
 *   providerName?: string,
 *   permission?: 'allow' | 'reject',
 *   autoOpen?: boolean,
 *   keepRuns?: number,
 *   runsDir?: string,
 *   settingsPath?: string,
 *   bindingsPath?: string,
 *   agyBin?: string,
 *   agyArgs?: string[],
 *   env?: Record<string, string | undefined>,
 *   configTimeoutMs?: number,
 *   disposeEofGraceMs?: number,
 *   disposeGraceMs?: number,
 * }} [config]
 */
export function apply(ctx, config = {}) {
  let sharedProvider = null;
  let subprocessGetter = () => ctx.get?.('subprocess');

  const resolveSessionCwd = (dshSessionId) => {
    try {
      const sessions = ctx.get?.('sessions');
      const session = typeof sessions?.get === 'function' ? sessions.get(dshSessionId) : undefined;
      if (session) {
        const wd = ctx.get?.('workingDirectory');
        if (typeof wd?.get === 'function') {
          const dir = wd.get(session);
          if (typeof dir === 'string' && dir.trim() !== '') return dir.trim();
        }
        if (typeof session.header?.cwd === 'string' && session.header.cwd.trim() !== '') {
          return session.header.cwd.trim();
        }
      }
    } catch {}
    return null;
  };

  const defaultCwd = () => {
    try {
      const wd = ctx.get?.('workingDirectory');
      if (typeof wd?.defaultDirectory === 'string' && wd.defaultDirectory.trim() !== '') {
        return wd.defaultDirectory.trim();
      }
    } catch {}
    return process.cwd();
  };

  const service = createRunsService({
    autoOpen: config?.autoOpen,
    maxRunsBytes: config?.maxRunsBytes,
    runsDir: config?.runsDir,
    sessionsDir: config?.sessionsDir,
    settingsPath: config?.settingsPath,
    bindingsPath: config?.bindingsPath,
    agyBin: config?.agyBin,
    getProvider: () => sharedProvider,
    resolveSessionCwd,
    defaultCwd,
  });

  sharedProvider = createAgySubagentProvider({
    providerName: config?.providerName || 'agy',
    permission: config?.permission === 'reject' ? 'reject' : 'allow',
    agyBin: config?.agyBin,
    agyArgs: Array.isArray(config?.agyArgs) ? config.agyArgs : undefined,
    env: config?.env,
    runsDir: service.runsDir,
    settingsPath: service.settingsPath,
    bindingsPath: service.bindingsPath,
    onRunFinished: (runId) => service.indexAndPrune(runId),
    configTimeoutMs: config?.configTimeoutMs,
    disposeEofGraceMs: config?.disposeEofGraceMs,
    disposeGraceMs: config?.disposeGraceMs,
    getSubprocess: () => subprocessGetter(),
    logger: ctx.logger,
  });

  void service.prune();

  ctx.inject(['subagents'], (scope) => {
    subprocessGetter = () => scope.get?.('subprocess') ?? ctx.get?.('subprocess');

    scope.effect(
      () => scope.subagents.registerProvider(sharedProvider),
      `dsh-agy-subagent: provider ${sharedProvider.name}`,
    );
  });

  ctx.inject(['systemPrompt'], (scope) => {
    const toolName = typeof config?.toolName === 'string' && config.toolName.trim() !== ''
      ? config.toolName.trim()
      : 'subagent_agy';
    const permission = config?.permission === 'reject' ? 'reject' : 'allow';
    const baseOrder = typeof scope.systemPrompt?.getSectionOrder === 'function'
      ? scope.systemPrompt.getSectionOrder('TOOL_SUBAGENT')
      : 2800;
    const order = (Number.isFinite(baseOrder) ? baseOrder : 2800) + 10;
    const retirement = toolName === 'subagent_agy'
      ? AGY_PARTNER_SECTION_RETIREMENT
      : `The AGY partner (\`${toolName}\`) collaboration instructions no longer apply.`;

    scope.effect(
      () => scope.systemPrompt.section({
        name: AGY_PARTNER_SECTION_NAME,
        order,
        interpolate: false,
        retirement,
        text: '',
      }),
      'dsh-agy-subagent: partner prompt section',
    );

    if (typeof scope.on === 'function') {
      scope.effect(
        () => scope.on('system-prompt/assemble', async (_assembly, _assembleCtx, next) => {
          const result = await next();
          return applyPartnerPromptToAssembly(result, { toolName, order, permission });
        }),
        'dsh-agy-subagent: partner prompt assemble hook',
      );
    }
  });

  ctx.inject(['commands'], (scope) => {
    const toolName = typeof config?.toolName === 'string' && config.toolName.trim() !== ''
      ? config.toolName.trim()
      : 'subagent_agy';

    scope.effect(
      () => scope.commands.register({
        definitionId: AGY_COMMAND_DEFINITION_ID,
        name: AGY_COMMAND_NAME,
        description: 'Send a task to your standing AGY partner (via subagent_agy)',
        input: { hint: '<task>', attachments: true },
        handler: (invocation) => executeAgyCommand(invocation, {
          toolName,
          getComposedPreset: (agentCtx) => {
            const registry = scope.get?.('agentPresets') ?? ctx.get?.('agentPresets');
            return typeof registry?.composedPreset === 'function'
              ? registry.composedPreset(agentCtx)
              : undefined;
          },
        }),
      }),
      'dsh-agy-subagent: /agy command',
    );
  });

  ctx.inject(['connection'], (scope) => {
    const guard = (handler) => async (request) => {
      try {
        return await handler(request);
      } catch (err) {
        try {
          ctx.logger?.warn?.('[agy-runs] route error: %s', err?.message || err);
        } catch {}
        return jsonResponse({ error: String(err?.message || err) }, 500);
      }
    };

    const routes = [
      {
        path: '/api/agy-runs/list',
        methods: ['GET'],
        requestBody: 'buffered',
        fetch: guard((request) => {
          const url = new URL(request.url, 'http://localhost');
          const dshSessionId = url.searchParams.get('dshSessionId') ?? '';
          return service.listRuns({ dshSessionId }).then(data => jsonResponse(data));
        }),
      },
      {
        path: '/api/agy-runs/detail',
        methods: ['GET'],
        requestBody: 'buffered',
        fetch: guard(async (request) => {
          const url = new URL(request.url, 'http://localhost');
          const id = url.searchParams.get('id') ?? '';
          const dshSessionId = url.searchParams.get('dshSessionId') ?? '';
          const res = await service.getRunDetail(id, { dshSessionId });
          return jsonResponse(res.body, res.status);
        }),
      },
      {
        path: '/api/agy-runs/quota',
        methods: ['GET'],
        requestBody: 'buffered',
        fetch: guard(async (request) => {
          const url = new URL(request.url, 'http://localhost');
          const force = url.searchParams.get('force') === '1' || url.searchParams.get('force') === 'true';
          return jsonResponse(await service.quotaService.getQuota({ force }));
        }),
      },
      {
        path: '/api/agy-runs/settings',
        methods: ['GET', 'POST'],
        requestBody: 'buffered',
        fetch: guard(async (request) => {
          const method = (request.method || 'GET').toUpperCase();
          if (method === 'POST') {
            const res = await service.updateSettings(request);
            return jsonResponse(res.body, res.status);
          }
          return jsonResponse(await service.getSettings());
        }),
      },
      {
        path: '/api/agy-runs/direct',
        methods: ['POST'],
        requestBody: 'buffered',
        fetch: guard(async (request) => {
          const res = await service.sendDirectMessage(request);
          return jsonResponse(res.body, res.status);
        }),
      },
      {
        path: '/api/agy-runs/cancel',
        methods: ['POST'],
        requestBody: 'buffered',
        fetch: guard(async (request) => {
          const res = await service.cancelDirectRun(request);
          return jsonResponse(res.body, res.status);
        }),
      },
    ];

    for (const route of routes) {
      scope.effect(
        () => scope.connection.fetch.register(route),
        `dsh-agy-subagent: ${route.path}`,
      );
    }
  });
}
