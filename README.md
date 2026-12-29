# dsh-agy-subagent — AGY Partner for DeepSeek Harness

[English](README.md) | [中文文档](README.zh.md)

A zero-dependency [DeepSeek Harness (DSH)](https://github.com/deepseek-ai) plugin bundle that binds a **standing AGY partner** (Antigravity CLI over ACP, `agy acp`) 1:1 to each DSH session via the `subagent_agy` tool, with cross-turn session resume, a composer quick-send button & `/agy` command, and a right-sidebar **AGY partner** panel.

> **Disclaimer & Trademarks**
> This is an independent, unofficial community plugin. It is **not** affiliated with, endorsed by, or sponsored by Google (Antigravity) or DeepSeek. All product names, trademarks, and registered trademarks are the property of their respective owners. All icons bundled in this repository (`icon.svg` and inline SVGs) are original works licensed under [MITNC-1.0 (MIT + NO CLAUDE)](LICENSE).

---

## Features

- **Persistent 1:1 AGY Partner Binding (`subagent_agy`)**
  - Registers a native ACP subagent provider (`name: 'agy'`, tool name `subagent_agy`) directly in the DSH host (`lib/index.js` + `lib/acp-driver.mjs` + `lib/bindings.mjs`).
  - First call in a DSH session creates an AGY session via ACP `session/new` and persists the mapping to `~/.dsh/agy-subagent/bindings.json`; subsequent turns (including across DSH restarts) automatically resume the same AGY session via ACP `session/resume`.
  - **FIFO serialization per DSH session**: concurrent calls in the same DSH session queue in FIFO order so the same AGY session never collides; different DSH sessions run in parallel and remain fully isolated.
  - **Automatic fallback**: if `session/resume` fails (e.g., cleaned-up history or rejected working directory), logs a `resume_fallback` event, clears the stale binding, and starts a fresh `session/new` automatically.
  - **Lead collaboration prompt (`tool:subagent_agy:partner`)**: injects a scoped system prompt section only into sessions where `subagent_agy` is mounted (`standard`, `ptc`, `cordis`), clarifying that `subagent_agy` is a persistent partner rather than a one-shot subagent and enforcing a 3-part delegation structure (verbatim user words, factual context & hard boundaries, and optional overridable lead advisory notes) plus delta-only follow-ups.
- **Composer Sticky Toggle & `/agy` Slash Command**
  - **Composer toggle switch** (`conversation.input.right`, hidden on `chat`/`minimal` presets and read-only sessions):
    - Click **AGY partner** to toggle sticky `/agy` mode **ON** (highlighted pill, remembered per DSH session): automatically arms `/agy ` in the composer (preserving any text already typed) and automatically re-arms `/agy ` after every sent message so you can keep pressing `Enter` without clicking again.
    - Click again to toggle **OFF**: clears an empty `/agy ` draft (or strips only the leading `/agy ` prefix while keeping any typed text). Manual Backspace on an empty `/agy ` is respected without fighting your cursor.
  - **Host `/agy <task>` command** (`ctx.commands.register`, supports `/` autocomplete and attachments): dispatches the delegation prompt directly to lead via `agent.followup`.
- **Right-Sidebar "AGY partner" Panel**
  - **Unified Top Overview Card**:
    - **Model & Effort selector**: switch model and thinking level (or reset to `Default`) for future turns; options are dynamically discovered from recent `session/new` `configOptions` with built-in fallbacks; includes a manual quota refresh icon (`force=1`).
    - **Model-Matched Quota Grid**: automatically displays the quota group matching the currently selected model (Gemini vs. Claude & GPT) with remaining percentages, progress bars, and reset times.
    - **AGY Context Ring**: 16px SVG progress ring displaying current session context occupancy (`used / size` and percentage, hover for exact counts and source turn) plus compaction strategy hints (auto-compaction + `/compact`).
  - **Session-Scoped Chronological Turn List**: shows only turns belonging to the active DSH session in ascending order (`#1`, `#2`, …) in a compact 3-row sliding window with a live cold-log byte-budget selector (`50 MB`–`2 GB` or `Unlimited`). Auto-selects and scrolls to the latest/running turn.
  - **Direct Chat Dock (Bypassing Lead)**: docked input box at the bottom of the right-sidebar panel lets you message this session's bound AGY partner directly without going through DSH lead (`POST /api/agy-runs/direct` + `POST /api/agy-runs/cancel`). Shares the exact same bound AGY ACP session and per-session FIFO queue as `subagent_agy`, tags turns with a `Direct` badge, preserves drafts per DSH session, and streams progress live in the panel.
  - **Layered Progress Timeline**: expandable tool calls (`rawInput` / `rawOutput` / `content`), collapsible thoughts, structured plans, turn-end context vs. turn token usage, errors, and non-fatal config warnings.
  - **Always-Visible Dual-Arrow Scroll Control**: compact bottom-centered `↑` / `↓` icon pill (placed clear of DSH's bottom-right floating controls) with smooth scrolling and `prefers-reduced-motion` support.
  - **Non-Intrusive Auto-Open**: switches to the **AGY partner** tab when a new turn starts in the currently visible DSH session, only if the right sidebar is already expanded, the window is `>= 768px` wide, the tab is visible, and the user is not typing.

---

## Prerequisites

- **DeepSeek Harness (DSH)**: `0.3.0-rc.2` (Web / Desktop)
- **Antigravity CLI (`agy`)**: installed and authenticated locally (`agy --version` and `agy usage --json` work in your terminal)
- **Node.js**: bundled with DSH Desktop (zero external npm dependencies required by this plugin)

---

## Installation

This package uses the `@local/dsh-agy-subagent` name following DSH's local/git bundle convention so `cordis.patch.yml` and profile links work without publishing to npm.

1. Clone this repository to any local directory:

   ```bash
   git clone https://github.com/Mxy-qm/dsh-agy-subagent.git
   ```

2. Link the package in your DSH profile (for example `~/.dsh/profiles/desktop/package.json`):

   ```json
   {
     "dependencies": {
       "@local/dsh-agy-subagent": "link:/path/to/dsh-agy-subagent"
     },
     "dsh": {
       "profile": {
         "bundles": [
           "@local/dsh-agy-subagent"
         ]
       }
     }
   }
   ```

   *(On Windows, use forward slashes in the `link:` path, e.g., `link:C:/path/to/dsh-agy-subagent`.)*

3. Fully quit and restart DSH Desktop so the host plugin and `cordis.patch.yml` take effect.

4. Start a session with the `standard`, `ptc`, or `cordis` preset. Use the **AGY partner** composer button, type `/agy <task>`, or ask lead to call `subagent_agy`, and open **AGY partner** from the right-sidebar `+` guide.

---

## Configuration

### Plugin Config (`cordis.patch.yml` or profile overlay)

Configure under the `@local/dsh-agy-subagent` row (`id: agy-runs`):

| Option | Default | Description |
| --- | --- | --- |
| `providerName` | `'agy'` | Subagent provider name registered on `ctx.subagents` |
| `permission` | `'allow'` | Policy for ACP `session/request_permission` (`'allow'` or `'reject'`) |
| `agyArgs` | `['acp', '--dangerously-skip-permissions']` | Arguments passed when spawning `agy` |
| `agyBin` | *(auto-detected)* | Explicit path to the `agy` executable |
| `autoOpen` | `true` | Auto-switch an already-expanded right sidebar to the AGY partner tab on new turns |
| `maxRunsBytes` | `209715200` (200 MB) | Default byte budget for cold raw `.jsonl` trace logs in `~/.dsh/agy-subagent/runs/` (`0` = unlimited). Can also be changed live in the panel's Turns header (persisted to `settings.json`). Oldest raw traces are indexed into `~/.dsh/agy-subagent/sessions/<session>.json` (permanent lightweight index, never evicted) before reclamation |

### Environment Variables (Portable Overrides)

No machine-specific paths are hardcoded. Binary and state locations resolve automatically with optional overrides:

- `DSH_AGY_BIN`: explicit path to `agy` (fallback search order: `config.agyBin` -> `DSH_AGY_BIN` -> platform default locations such as `%LOCALAPPDATA%\agy\bin\agy.exe`, `~/.local/bin/agy`, `~/.antigravity/bin/agy`, `~/.agy/bin/agy`, `/usr/local/bin/agy` -> `PATH`)
- `DSH_AGY_STATE_DIR`: state root directory (default `~/.dsh/agy-subagent`)
- `DSH_AGY_SESSIONS_DIR`: permanent per-session lightweight turn index directory (hot tier, default `<stateDir>/sessions`)
- `DSH_AGY_RUNS_DIR`: raw JSONL trace log directory (cold tier, default `<stateDir>/runs`)
- `DSH_AGY_MAX_RUNS_BYTES`: default cold-tier raw trace byte budget (`0` = unlimited; overridden by panel setting in `settings.json`)
- `DSH_AGY_SETTINGS_PATH`: model/thinking settings file (default `<stateDir>/settings.json`)
- `DSH_AGY_BINDINGS_PATH`: DSH-to-AGY session binding store (default `<stateDir>/bindings.json`)
- `DSH_AGY_KEEP_RUNS`: log retention count for the compatibility proxy script (`lib/proxy.mjs`, default `50`)
- `DSH_AGY_CONFIG_TIMEOUT_MS`: timeout in ms for ACP `session/set_config_option` injection (default `8000`)

---

## Security, Privacy & Permissions

> **Important Security Notice**
> By default, this plugin launches `agy` with `['acp', '--dangerously-skip-permissions']` and sets `permission: allow` for ACP `session/request_permission` requests. That grants the AGY partner **direct read/write/command execution access inside the session working directory** without interactive per-tool approval prompts.

- **Tightening permissions**: If you want stricter control, override the plugin config in your profile to set `permission: reject` and/or `agyArgs: ['acp']`.
- **Concurrent edits**: Avoid editing the same files from lead while an AGY partner turn is actively modifying them; for review/research turns, explicitly instruct read-only behavior.
- **Local data only**: Run logs, session bindings, and model preferences are stored solely on your local machine under `~/.dsh/agy-subagent/`. Nothing is sent to third-party servers by this plugin beyond invoking your local `agy` CLI.
- **Environment scrubbing**: When falling back to `node:child_process.spawn`, sensitive environment variables matching `KEY|PASSWORD|SECRET|TOKEN`, ambient `DSH_*`, and `ELECTRON_RUN_AS_NODE` are stripped before spawning `agy`.

---

## Preset Overrides & DSH Upgrade Maintenance

- **Supported presets**: `cordis.patch.yml` mounts `tool-subagent-agy` in `preset-standard`, `preset-ptc`, and `preset-cordis`.
- **Untouched presets**: `preset-chat` and `preset-minimal` are **not** modified and do not expose `subagent_agy`, the composer button, or the lead partner prompt section.
- **Upgrading DSH**: Because Cordis patches replace a targeted preset row's `config` wholesale (rather than deep-merging `config.plugins`), the three overridden presets restate DSH `0.3.0-rc.2`'s shipped definitions plus `tool-subagent-agy`. When upgrading DSH to a newer release, re-sync `cordis.patch.yml` against the new shipped `@deepseek-ai/dsh-web-app` presets so upstream preset changes are not shadowed.

---

## Host API Endpoints

Mounted on DSH's same-origin fetch bridge (no extra port, iframe, or SSE):

- `GET /api/agy-runs/list[?dshSessionId=<id>]` -> `{ runs, quota, config: { autoOpen }, bindings }`
- `GET /api/agy-runs/detail?id=<runId>` -> `{ id, meta, prompt, status, timeline, usage?, result?, error? }`
- `GET /api/agy-runs/quota[?force=1]` -> `{ fetchedAt, ok, stale?, error?, groups }` (60s in-memory cache)
- `GET /api/agy-runs/settings` / `POST /api/agy-runs/settings` -> read or atomically update `{ model, thoughtLevel }`

---

## Known Limitations & Troubleshooting

- **Context compaction**: `agy` automatically summarizes older history when nearing the model context ceiling; you can also start a turn prompt with `/compact` to compact on demand, or tune the threshold via `AGY_CLI_AUTO_COMPACT_OVERRIDE`. The percentage shown in the panel is computed against the raw context window size reported by `usage_update`.
- **Model changes take effect on the next turn**: `session/set_config_option` is injected when each ACP turn starts; in-flight turns are not switched mid-stream.
- **Stale runs after crashes**: If DSH exits abnormally without logging an `exit` event, runs with no new events for >30s and a dead PID are automatically marked `stopped` (`stale: true`).
- **`agy` binary not found**: Ensure `agy` is on your `PATH`, or set `DSH_AGY_BIN` to its full executable path and restart DSH.
- **Quota fetch failures**: Quota is retrieved via `agy usage --json` (15s timeout, 60s cache). If offline or unauthenticated, the panel retains the last successful snapshot with a stale warning.

---

## Development & Verification

This plugin has **zero npm dependencies** and uses pure ESM for host modules (`lib/*.js`, `lib/*.mjs`) plus DSH's `window.__ModuleLoader__.load` format for the web client (`lib/client.js`).

```bash
# Quick syntax verification across all modules
node --check lib/index.js lib/client.js lib/acp-driver.mjs lib/agy-bin.mjs lib/bindings.mjs lib/settings.mjs lib/proxy.mjs
```

- Host/driver changes (`lib/index.js`, `lib/acp-driver.mjs`, `cordis.patch.yml`, etc.) require restarting DSH Desktop.
- Client-only changes (`lib/client.js`) take effect by refreshing the DSH window.

---

## License & Contributing

This project is released under the **MIT-NC / MITNC-1.0 (MIT + NO CLAUDE)** license (`LicenseRef-MITNC-1.0`) — see [LICENSE](LICENSE) for full terms.

- **Permissive MIT terms for everyone else**: Any non-excluded individual or organization may freely use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of this work (both personal and commercial use are permitted), provided the copyright notice and Section 2 flow-down notice are preserved.
- **No Claude exclusion**: No license or rights are granted to Anthropic, PBC, its affiliates, personnel acting on its behalf, or its crawlers/models/training/evaluation pipelines (including an express text-and-data-mining opt-out), and derivative works must retain this exclusion.
- **Source-available status**: Because Section 2 excludes a specific party, MITNC-1.0 is a custom **source-available** license rather than an OSI-approved Open Source license.

Issues and pull requests are welcome.
