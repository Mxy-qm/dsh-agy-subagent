# dsh-agy-subagent — AGY 搭档（DeepSeek Harness 插件）

[English](README.md) | [中文文档](README.zh.md)

零第三方依赖的 [DeepSeek Harness (DSH)](https://github.com/deepseek-ai) 插件包：为每个 DSH 会话 1:1 绑定一个常驻 **AGY 搭档**（通过 ACP 驱动 Antigravity CLI `agy acp`，工具名 `subagent_agy`），支持跨轮自动续跑保留上下文、输入框快捷按钮与 `/agy` 斜杠命令，并在 Web GUI 右侧栏提供「AGY 搭档」实时面板。

> **免责与商标声明**
> 本项目为独立的非官方社区插件，与 Google / Antigravity 及 DeepSeek **无任何官方关联、背书或赞助关系**。文中提及的产品名称与商标均归各自所有者所有。本仓库包含的所有图标素材（`icon.svg` 及内联 SVG）均为原创绘制，遵循 [MITNC-1.0（MIT + NO CLAUDE）](LICENSE) 协议。

---

## 功能特性

- **按 DSH 会话 1:1 持久绑定常驻 AGY 搭档（原生 ACP Provider）**
  - 由宿主插件（`lib/index.js` + `lib/acp-driver.mjs` + `lib/bindings.mjs`）直接向 `ctx.subagents` 注册 `name: 'agy'` 的 provider（工具名 `subagent_agy`，保持参数 schema 与异步完成通知机制不变）。
  - 同一 DSH 会话首次调用 `subagent_agy` 时通过 ACP `session/new` 创建 AGY 会话并持久化到 `~/.dsh/agy-subagent/bindings.json`；后续轮次（含重启 DSH 后）自动通过 ACP `session/resume` 续跑同一 AGY 会话，保留上下文。
  - **并发控制**：不同 DSH 会话并行执行；同一 DSH 会话内并发触发的多个 `subagent_agy` 调用按 FIFO 串行排队，待前一次完成并落盘后再续跑，避免会话冲突。
  - **失败自动回退**：若 `session/resume` 失败（如历史会话已清理或目录变更被拒），记录 `resume_fallback` 事件、清理旧绑定并自动回退到 `session/new` 建立新绑定，不阻断主流程。
  - **Lead 协作定位提示（`tool:subagent_agy:partner`）**：仅在挂载了 `subagent_agy` 的会话（`standard` / `ptc` / `cordis`）中注入系统提示节，明确告知 lead 是在与常驻搭档增量协作，并约定三段式硬分区派活格式（用户原话 / 必要上下文与硬边界 / Lead 建议性解读·可选且允许 AGY 推翻）及增量续跑纪律。
- **输入框常驻开关与 `/agy` 斜杠命令**
  - **Composer 常驻开关**（注册在 `conversation.input.right`，在 `chat` / `minimal` 预设与只读会话中自动隐藏）：
    - 点击「AGY 搭档」**开启**常驻模式（高亮激活态，按 DSH 会话独立记忆）：立即为当前输入框挂上 `/agy `（已有输入内容会保留并在前面加 `/agy `），每次发完消息后自动重新挂上 `/agy `，直接按 `Enter` 即可连续交给 AGY 搭档（支持附件，不干扰其他 `/` 命令）；
    - 再次点击**关闭**：若草稿仅为 `/agy ` 则自动清空，若已输入正文则仅剥离开头 `/agy ` 保留正文；手动退格删空 `/agy ` 时不会与光标抢输入。
  - **原生 `/agy <任务>` 命令**（通过 `ctx.commands.register` 注册，支持 `/` 菜单补全与附件）：直接通过 `agent.followup` 向当前会话 lead 投递委派消息。
- **右侧栏「AGY 搭档」面板**
  - **顶部一体化状态概览卡**：将「模型/思考等级控制」、「按当前选中模型动态展示的额度矩阵（选 Gemini 只看 Gemini 额度，选 Claude/GPT 自动切到 Claude/GPT 额度）」与「AGY 上下文 16px SVG 进度环（带自动压缩及 `/compact` 提示）」整合为单张顶部概览卡，附手动刷新图标按钮（`force=1`）。
  - **按当前 DSH 会话隔离的正序协作记录**：仅展示当前 DSH 会话的记录（含热层永久索引与冷层实时记录），按时间正序编号 `#1`、`#2`…，固定 3 条可视高度滚动浏览，并在标题栏提供冷层原始日志字节上限即时切换（`50 MB`–`2 GB` / `不限制`）。默认选中并自动滚底到最新/运行中轮次。
  - **侧栏底部直连输入框（绕过 lead 直聊 AGY）**：在「AGY 搭档」面板底部常驻输入框，可直接向当前 DSH 会话绑定的 AGY 搭档发送消息（`POST /api/agy-runs/direct` + 停止按钮 `POST /api/agy-runs/cancel`），不经过 lead 二次解读；与 `subagent_agy` 共享同一个绑定 AGY 会话与同会话 FIFO 队列，支持中文输入法防误触、按会话独立保留草稿、卡片显示「直连」标记，并在面板内实时流式展示过程与回复。
  - **分层协作过程**：支持工具调用展开 `rawInput` / `rawOutput` / `content`、思考过程折叠、结构化执行计划、本轮结束时上下文与本轮 Token 用量分离展示、结束原因与配置告警提示。
  - **常驻双箭头快速滚动控件**：底部居中常驻纯图标 `↑` / `↓` 胶囊（主动避开 DSH 视口右下角悬浮控件与浮窗缩放角），支持平滑滚顶/滚底与 `prefers-reduced-motion` 降级。
  - **防打断自动弹出**：仅在右侧栏已展开、窗口宽度 `>= 768px`、页面可见且用户未在输入时，自动切换到「AGY 搭档」Tab 并选中当前会话新启动的轮次。

---

## 前置条件

- **DeepSeek Harness (DSH)**：`0.3.0-rc.2`（桌面版 / Web）
- **Antigravity CLI（`agy`）**：已安装并完成本地登录（终端可执行 `agy --version` 与 `agy usage --json`）
- **零外部 npm 依赖**：宿主与驱动仅依赖 Node.js 内置模块，客户端由 DSH 内置模块加载器提供 React

---

## 安装与启用

本包保留 `@local/dsh-agy-subagent` 包名，遵循 DSH 本地/Git bundle 约定，无需发布到 npm 即可通过 profile `link:` 直接挂载。

1. 克隆仓库到本地任意目录：

   ```bash
   git clone https://github.com/Mxy-qm/dsh-agy-subagent.git
   ```

2. 在你的 DSH profile 配置（如 `~/.dsh/profiles/desktop/package.json`）中添加链接与 bundle 注册：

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

   > Windows 路径请使用正斜杠，例如 `link:C:/path/to/dsh-agy-subagent`。

3. **完全退出并重启 DSH 桌面端**（宿主插件与 `cordis.patch.yml` 变更需重启生效）。
4. 使用 `standard`、`ptc` 或 `cordis` 预设新建会话，即可通过输入框旁的「AGY 搭档」按钮、`/agy <任务>` 命令或直接让 lead 调用 `subagent_agy` 开始协作，并在右侧栏 `+` 引导页打开「AGY 搭档」面板。

---

## 配置项与环境变量

### 插件配置（`cordis.patch.yml` 或 profile 覆盖层）

位于 `@local/dsh-agy-subagent`（`id: agy-runs`）的 `config` 下：

| 配置项 | 默认值 | 说明 |
| --- | --- | --- |
| `providerName` | `'agy'` | 注册到 `ctx.subagents` 的 provider 名称 |
| `permission` | `'allow'` | ACP `session/request_permission` 策略（`'allow'` 或 `'reject'`） |
| `agyArgs` | `['acp', '--dangerously-skip-permissions']` | 启动 `agy` 时传入的参数列表 |
| `agyBin` | *（自动探测）* | 显式指定 `agy` 可执行文件路径 |
| `autoOpen` | `true` | 当前会话启动新轮次且右侧栏已展开时自动切到「AGY 搭档」Tab |
| `maxRunsBytes` | `209715200`（200 MB） | 冷层原始 `.jsonl` 过程日志在 `~/.dsh/agy-subagent/runs/` 的默认总磁盘字节预算（`0` 表示不限制）；也可在右侧面板「协作记录」标题栏直接切换并持久化到 `settings.json` 立即生效。淘汰最旧原始日志前会先确保写入热层 `~/.dsh/agy-subagent/sessions/<session>.json` 永久轻量索引（永不淘汰） |

### 环境变量覆盖（跨机可移植探测）

不写死任何本机路径，自动探测并支持以下环境变量覆盖：

- `DSH_AGY_BIN`：显式指定 `agy` 路径（探测顺序：`config.agyBin` → `DSH_AGY_BIN` → 常见平台安装目录如 `%LOCALAPPDATA%\agy\bin\agy.exe`、`~/.local/bin/agy`、`~/.antigravity/bin/agy`、`~/.agy/bin/agy`、`/usr/local/bin/agy` → `PATH`）
- `DSH_AGY_STATE_DIR`：状态根目录（默认 `~/.dsh/agy-subagent`）
- `DSH_AGY_SESSIONS_DIR`：热层按会话永久轻量索引目录（默认 `<stateDir>/sessions`）
- `DSH_AGY_RUNS_DIR`：冷层原始 JSONL 过程日志目录（默认 `<stateDir>/runs`）
- `DSH_AGY_MAX_RUNS_BYTES`：冷层原始日志默认总字节预算（`0` 表示不限制；面板内修改会持久化到 `settings.json` 并优先覆盖）
- `DSH_AGY_SETTINGS_PATH`：模型与思考等级配置文件（默认 `<stateDir>/settings.json`）
- `DSH_AGY_BINDINGS_PATH`：会话绑定文件（默认 `<stateDir>/bindings.json`）
- `DSH_AGY_KEEP_RUNS`：兼容代理脚本 `lib/proxy.mjs` 的日志保留数（默认 `50`）
- `DSH_AGY_CONFIG_TIMEOUT_MS`：注入 `session/set_config_option` 的单次等待超时（默认 `8000` 毫秒）

---

## 安全、隐私与权限说明

> **重要权限提示**
> 本插件默认以 `['acp', '--dangerously-skip-permissions']` 启动 `agy`，并对 ACP `session/request_permission` 默认采用 `permission: allow`。这意味着 AGY 搭档在当前会话工作目录下拥有**直接读写文件与执行命令的权限**，不会逐条弹窗确认。

- **收紧权限**：如需更严格控制，可在 profile 覆盖配置中将 `permission` 设为 `reject` 并/或将 `agyArgs` 改为 `['acp']`。
- **避免并发写冲突**：AGY 搭档运行期间避免同时由 lead 修改同一文件；纯评审/只读调研轮次请在任务中明确说明只读要求。
- **纯本地数据**：运行日志、会话绑定与模型偏好全部仅保存在本机 `~/.dsh/agy-subagent/` 目录下，插件本身不向任何额外远端服务上报数据。
- **子进程环境变量清理**：回退使用 `node:child_process.spawn` 时会自动剥离匹配 `KEY|PASSWORD|SECRET|TOKEN` 的敏感变量、环境 `DSH_*` 与 `ELECTRON_RUN_AS_NODE`。

---

## 预设覆盖范围与 DSH 升级维护

- **已挂载预设**：`cordis.patch.yml` 在 `preset-standard`、`preset-ptc`、`preset-cordis` 中挂载了 `tool-subagent-agy`。
- **保持原样的预设**：`preset-chat` 与 `preset-minimal` **不覆盖、不挂载 `subagent_agy`**，也不会显示快捷按钮或注入搭档系统提示。
- **升级 DSH 注意事项**：Cordis patch 对目标行 `config` 采用整块替换（不对 `config.plugins` 做深合并），当前 3 个预设以 DSH `0.3.0-rc.2` 内置定义为基线。升级 DSH 版本后，如官方修改了 `@deepseek-ai/dsh-web-app` 内置预设，请同步更新 `cordis.patch.yml`。

---

## 宿主同源路由约定

挂载在 DSH 同源 fetch 桥接上（不另起端口、不使用 iframe/SSE）：

- `GET /api/agy-runs/list[?dshSessionId=<id>]` → `{ runs, quota, config: { autoOpen }, bindings }`
- `GET /api/agy-runs/detail?id=<runId>` → `{ id, meta, prompt, status, timeline, usage?, result?, error? }`
- `GET /api/agy-runs/quota[?force=1]` → `{ fetchedAt, ok, stale?, error?, groups }`（内存缓存 60 秒）
- `GET /api/agy-runs/settings` / `POST /api/agy-runs/settings` → 读取或原子更新 `{ model, thoughtLevel }`

---

## 已知限制与故障排查

- **上下文自动压缩**：`agy` 接近模型上下文上限时会自动摘要压缩历史；也可在提示词开头使用 `/compact` 手动触发，或通过 `AGY_CLI_AUTO_COMPACT_OVERRIDE` 调整阈值。面板百分比基于 `usage_update` 上报的原始窗口容量计算。
- **模型切换生效时机**：模型与思考等级在每轮建立/续跑 ACP 会话时通过 `session/set_config_option` 注入，**仅对后续轮次生效**，不会中途切换正在进行的轮次。
- **异常退出无 `exit` 行**：超过 30 秒无新事件且进程已退出时自动标为 `stopped`（`stale: true`）。
- **找不到 `agy`**：确认 `agy` 在 `PATH` 中，或在系统环境变量设置 `DSH_AGY_BIN` 指向可执行文件并重启 DSH。
- **额度获取失败**：通过 `agy usage --json` 获取（15 秒超时，60 秒缓存）；失败时保留上次成功数据并显示告警。

---

## 开发与验证

```bash
# 校验全部 JS/MJS 语法
node --check lib/index.js lib/client.js lib/acp-driver.mjs lib/agy-bin.mjs lib/bindings.mjs lib/settings.mjs lib/proxy.mjs
```

- 改动宿主/驱动或 `cordis.patch.yml` 后需重启 DSH 桌面端生效；
- 仅改动前端 `lib/client.js` 时刷新 DSH 窗口即可生效。

---

## 许可证与贡献

本项目基于 **MIT-NC / MITNC-1.0（MIT + NO CLAUDE）** 协议（`LicenseRef-MITNC-1.0`）发布，完整条款见 [LICENSE](LICENSE)。

- **对非排除方的 MIT 宽松授权**：除排除方外的任何个人与组织均可自由使用、复制、修改、合并、发布、分发、再许可及销售本作品（个人与商业用途均允许），只需保留版权声明与第 2 条排除条款的向下传递（flow-down）。
- **No Claude 排除条款**：不向 Anthropic, PBC 及其关联方、代表其行事的人员，以及其爬虫/模型/训练/评测/蒸馏管线（含 Claude、Claude Code、ClaudeBot 等）授予任何许可或权利，并明示保留文本与数据挖掘（TDM）退出权；衍生作品须继续保留该排除条款。
- **许可性质说明**：由于包含针对特定主体的排除限制，MITNC-1.0 属于自定义**源代码可用（source-available）**许可，而非 OSI 认可的标准开源（Open Source）许可证。

欢迎提交 Issue 与 Pull Request。
