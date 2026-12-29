/**
 * Browser plugin for @local/dsh-agy-subagent:
 * Registers the "AGY partner" right-sidebar tab showing live ACP collaboration progress,
 * AGY session context window usage, model/thinking level selector, and AGY account quota
 * via same-origin host routes (/api/agy-runs/*).
 */
window.__ModuleLoader__.load({
	id: "@local/dsh-agy-subagent",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

		const react = require("react");
		const { jsx, jsxs, Fragment } = require("react/jsx-runtime");

		function isValidReactComponent(comp) {
			return typeof comp === "function" || (comp !== null && typeof comp === "object" && "$$typeof" in comp);
		}

		let cachedHostMarkdownText = undefined;
		function getHostMarkdownText() {
			if (cachedHostMarkdownText !== undefined) return cachedHostMarkdownText;
			const candidates = [
				"@deepseek-ai/dsh-client-ui-primitives/client",
				"@deepseek-ai/dsh-client-ui-primitives",
			];
			for (const specifier of candidates) {
				try {
					const mod = require(specifier);
					if (mod && isValidReactComponent(mod.MarkdownText)) {
						cachedHostMarkdownText = mod.MarkdownText;
						return cachedHostMarkdownText;
					}
				} catch {
					// Host primitives module unavailable under this specifier; fall back gracefully.
				}
			}
			cachedHostMarkdownText = null;
			return null;
		}

		const NS = "agyRuns";
		const PLUGIN_ID = "@local/dsh-agy-subagent";
		const TAB_ID = "@local/dsh-agy-subagent/runs";
		const TAB_KIND = "agy-runs";
		const COMPOSER_SLOT_ID = "agy-partner";
		const AGY_TOOL_NAME = "subagent_agy";
		const UNSUPPORTED_PRESETS = new Set(["chat", "minimal"]);

		const LIST_POLL_MS = 1800;
		const LIST_HIDDEN_POLL_MS = 4500;
		const DETAIL_POLL_MS = 700;

		const zh = {
			title: "AGY 搭档",
			guideDesc: "与 AGY 搭档协作：查看上下文、过程与账号额度",
			quotaTitle: "AGY 账号额度",
			quotaRefresh: "刷新",
			quotaRefreshing: "刷新中…",
			quotaLoading: "正在读取额度…",
			quotaUnavailable: "额度暂不可用",
			quotaStaleHint: "刷新失败，显示上次数据",
			quotaResetAt: "重置：{time}",
			quotaUpdated: "更新于 {time}",
			quotaGroupGeminiModels: "Gemini 模型",
			quotaGroupClaudeGptModels: "Claude / GPT 模型",
			quotaGroupDefault: "额度",
			quotaBucketWeeklyRemaining: "周额度剩余",
			quotaBucketFiveHourRemaining: "5 小时剩余",
			quotaBucketDefault: "额度",
			modelSettingsTitle: "搭档模型",
			modelLabel: "模型",
			thoughtLevelLabel: "思考等级",
			thoughtLevelShort: "思考",
			optionDefault: "默认",
			optionDefaultNamed: "默认（{name}）",
			thoughtOptLow: "低",
			thoughtOptMedium: "中",
			thoughtOptHigh: "高",
			thoughtOptXhigh: "极高",
			settingsHintNextRun: "更改对后续轮次生效",
			settingsSaving: "正在保存…",
			settingsLoadFailed: "读取模型设置失败",
			settingsSaveFailed: "保存模型设置失败",
			settingsLoading: "读取模型配置…",
			configErrorTitle: "模型配置未生效",
			thoughtPillLabel: "思考：{level}",
			runsTitle: "协作记录",
			runsCount: "{n} 轮",
			runsEmpty: "当前会话尚未与 AGY 搭档协作。调用 subagent_agy 后将在此实时显示。",
			runsEmptyPruned: "本会话已绑定 AGY 搭档（{id}，已续跑 {n} 次），早期本地协作记录已被清理；下次调用 subagent_agy 后将在此显示新记录。",
			runsEmptyPrunedInitial: "本会话已绑定 AGY 搭档（{id}），早期本地协作记录已被清理；下次调用 subagent_agy 后将在此显示新记录。",
			rawLogExpiredBanner: "该轮原始过程日志已按磁盘空间预算清理，当前保留轮次摘要、Prompt、用量与回复预览。",
			rawLogBudgetLabel: "日志上限",
			rawLogBudgetUnlimited: "不限制",
			rawLogBudgetTooltip: "原始过程日志磁盘上限（当前占用 {used} / {limit}）。超限后仅回收最旧的原始过程日志，所有轮次摘要与回复预览永久保留。",
			turnNumberTitle: "第 {n} 轮",
			runTokensShort: "{n} tok",
			contextTitle: "AGY 上下文",
			contextUsedOf: "{used} / {size}",
			contextUsedOnly: "{used} tokens",
			contextUpdated: "更新于 {time}",
			contextSourceRun: "最近轮次 #{id}",
			contextCompactHint: "支持自动压缩 · 可用 /compact",
			contextCompactTooltip: "接近模型上下文上限时 agy 会自动摘要压缩历史；也可在提示词开头使用 /compact 手动压缩，或通过环境变量 AGY_CLI_AUTO_COMPACT_OVERRIDE 调整阈值（默认上限由 agy 按模型决定，此处百分比按模型原始窗口容量计算）",
			contextRunSnapshotLabel: "本轮结束时上下文",
			noDescription: "（无任务描述）",
			loading: "加载中…",
			offline: "无法连接 AGY 搭档服务（/api/agy-runs）。请确认插件已启用；若刚启用或更新，请刷新页面。",
			retry: "重试",
			statusRunning: "运行中",
			statusCompleted: "已完成",
			statusCompletedStale: "已完成（无退出记录）",
			statusFailed: "失败",
			statusFailedStale: "失败（记录不完整）",
			statusStopped: "已停止",
			statusStale: "已中断",
			exitCodeLabel: "退出码：{code}",
			signalLabel: "信号：{signal}",
			promptLabel: "任务 Prompt",
			timelineTitle: "过程",
			timelineEmpty: "等待 AGY 搭档输出…",
			timelineEmptyDone: "本轮没有记录事件",
			thoughtLabel: "思考过程",
			messageLabel: "搭档输出",
			toolActionFallback: "工具调用",
			toolInput: "输入参数",
			toolOutput: "输出结果",
			toolContent: "输出内容",
			toolKindRead: "读取",
			toolKindEdit: "编辑",
			toolKindExecute: "执行",
			toolKindSearch: "搜索",
			toolKindDelete: "删除",
			toolKindMove: "移动",
			toolKindFetch: "获取",
			toolKindThink: "思考",
			toolKindSwitchMode: "切换模式",
			toolKindOther: "其他",
			toolStatusPending: "待执行",
			toolStatusInProgress: "进行中",
			toolStatusCompleted: "已完成",
			toolStatusFailed: "失败",
			toolStatusError: "错误",
			toolStatusCancelled: "已取消",
			planLabel: "执行计划",
			planStatusCompleted: "已完成",
			planStatusInProgress: "进行中",
			planStatusPending: "待办",
			permissionLabel: "权限请求",
			modeLabel: "模式切换",
			otherLabel: "事件",
			usageLabel: "本轮 Token 用量",
			resultLabel: "结束原因",
			errorLabel: "错误详情",
			showMore: "展开",
			showLess: "收起",
			backToTop: "回到顶部",
			jumpToBottom: "跳到底部",
			justNow: "刚刚",
			minsAgo: "{n} 分钟前",
			hoursAgo: "{n} 小时前",
			daysAgo: "{n} 天前",
			secsAgo: "{n} 秒前",
			noDetail: "请选择一轮协作记录查看详情",
			detailFailed: "加载协作详情失败",
			tokensTotal: "总计 {n}",
			tokensIn: "输入 {n}",
			tokensOut: "输出 {n}",
			tokensCached: "缓存 {n}",
			tokensThought: "思考 {n}",
			sessionBadgeNew: "新会话",
			sessionBadgeResumed: "续跑 #{n}",
			sessionCardNew: "新会话 · {id}",
			sessionCardResumed: "续跑 #{n} · {id}",
			sessionCardId: "会话 {id}",
			sessionPillResumed: "续跑第 {n} 次 · {id}",
			sessionPillNew: "AGY 会话 {id}",
			resumeFallbackTitle: "续跑失败，已自动新建 AGY 会话",
			composerBtnIdle: "AGY 搭档",
			composerBtnActive: "AGY 搭档",
			composerBtnToggleOffTitle: "开启 AGY 搭档常驻模式（自动挂 /agy，发完后继续保持；点击开启）",
			composerBtnToggleOnTitle: "AGY 搭档常驻模式已开启（每条消息自动走 /agy；点击关闭）",
			composerSendFailed: "切换 AGY 搭档模式失败",
			directSourceBadge: "直连",
			directSourceTitle: "通过侧栏直连发给 AGY 搭档（未经过 lead）",
			directPlaceholder: "直连 AGY 搭档（不经过 lead，Enter 发送）…",
			directPlaceholderNoSession: "打开一个 DSH 会话后即可直连 AGY 搭档",
			directSend: "发送",
			directSendTitle: "直接发送给当前会话绑定的 AGY 搭档（Enter 发送，Shift+Enter 换行）",
			directSending: "正在发给 AGY 搭档…",
			directQueued: "当前已有轮次进行中，已加入队列按顺序执行",
			directStop: "停止",
			directStopTitle: "停止当前正在进行的直连轮次",
			directStopping: "正在停止…",
			directSendFailed: "直连发送失败",
			directCancelFailed: "停止失败",
			mdCopy: "复制",
			mdCopied: "已复制",
			mdCodeBlock: "代码",
			mdWrap: "自动换行",
			mdUnwrap: "取消换行",
			mdFootnotes: "脚注",
		};

		const en = {
			title: "AGY partner",
			guideDesc: "Collaborate with AGY partner: view context, progress, and quota",
			quotaTitle: "AGY Quota",
			quotaRefresh: "Refresh",
			quotaRefreshing: "Refreshing…",
			quotaLoading: "Loading quota…",
			quotaUnavailable: "Quota unavailable",
			quotaStaleHint: "Refresh failed, showing cached data",
			quotaResetAt: "Resets: {time}",
			quotaUpdated: "Updated {time}",
			quotaGroupGeminiModels: "Gemini Models",
			quotaGroupClaudeGptModels: "Claude & GPT Models",
			quotaGroupDefault: "Quota",
			quotaBucketWeeklyRemaining: "Weekly Limit Remaining",
			quotaBucketFiveHourRemaining: "5-Hour Remaining",
			quotaBucketDefault: "Quota",
			modelSettingsTitle: "Partner Model",
			modelLabel: "Model",
			thoughtLevelLabel: "Thinking",
			thoughtLevelShort: "Effort",
			optionDefault: "Default",
			optionDefaultNamed: "Default ({name})",
			thoughtOptLow: "Low",
			thoughtOptMedium: "Medium",
			thoughtOptHigh: "High",
			thoughtOptXhigh: "Extra",
			settingsHintNextRun: "Applies to subsequent turns",
			settingsSaving: "Saving…",
			settingsLoadFailed: "Failed to load model settings",
			settingsSaveFailed: "Failed to save model settings",
			settingsLoading: "Loading model settings…",
			configErrorTitle: "Model config warning",
			thoughtPillLabel: "Thinking: {level}",
			runsTitle: "Turns",
			runsCount: "{n}",
			runsEmpty: "No AGY partner turns in this session yet. Calling subagent_agy will appear here live.",
			runsEmptyPruned: "Bound to AGY partner ({id}, {n} resume(s)), but earlier local turn logs were pruned; new turns will appear here on the next subagent_agy call.",
			runsEmptyPrunedInitial: "Bound to AGY partner ({id}), but earlier local turn logs were pruned; new turns will appear here on the next subagent_agy call.",
			rawLogExpiredBanner: "Raw step-by-step trace for this turn was reclaimed under the disk budget; summary, prompt, usage, and reply preview remain preserved.",
			rawLogBudgetLabel: "Log cap",
			rawLogBudgetUnlimited: "Unlimited",
			rawLogBudgetTooltip: "Disk budget for cold raw trace logs (currently {used} / {limit}). Only oldest raw step traces are reclaimed; turn summaries and reply previews stay permanently.",
			turnNumberTitle: "Turn {n}",
			runTokensShort: "{n} tok",
			contextTitle: "AGY Context",
			contextUsedOf: "{used} / {size}",
			contextUsedOnly: "{used} tokens",
			contextUpdated: "Updated {time}",
			contextSourceRun: "Latest turn #{id}",
			contextCompactHint: "Auto-compacts · /compact available",
			contextCompactTooltip: "agy automatically summarizes older turns when nearing the model context ceiling; you can also start a prompt with /compact to compact on demand, or set AGY_CLI_AUTO_COMPACT_OVERRIDE to adjust the threshold (the default ceiling is model-dependent; percentage here is against the raw window size)",
			contextRunSnapshotLabel: "Context at turn end",
			noDescription: "(no description)",
			loading: "Loading…",
			offline: "Cannot reach the AGY partner service (/api/agy-runs). Ensure the plugin is enabled; refresh the page after enabling or updating it.",
			retry: "Retry",
			statusRunning: "Running",
			statusCompleted: "Completed",
			statusCompletedStale: "Completed (no exit record)",
			statusFailed: "Failed",
			statusFailedStale: "Failed (incomplete log)",
			statusStopped: "Stopped",
			statusStale: "Stale",
			exitCodeLabel: "Exit code: {code}",
			signalLabel: "Signal: {signal}",
			promptLabel: "Prompt",
			timelineTitle: "Progress",
			timelineEmpty: "Waiting for AGY partner output…",
			timelineEmptyDone: "No events were recorded for this turn.",
			thoughtLabel: "Thought",
			messageLabel: "Partner",
			toolActionFallback: "Tool",
			toolInput: "Input",
			toolOutput: "Output",
			toolContent: "Content",
			toolKindRead: "Read",
			toolKindEdit: "Edit",
			toolKindExecute: "Execute",
			toolKindSearch: "Search",
			toolKindDelete: "Delete",
			toolKindMove: "Move",
			toolKindFetch: "Fetch",
			toolKindThink: "Think",
			toolKindSwitchMode: "Switch mode",
			toolKindOther: "Other",
			toolStatusPending: "Pending",
			toolStatusInProgress: "In progress",
			toolStatusCompleted: "Completed",
			toolStatusFailed: "Failed",
			toolStatusError: "Error",
			toolStatusCancelled: "Cancelled",
			planLabel: "Plan",
			planStatusCompleted: "Done",
			planStatusInProgress: "In progress",
			planStatusPending: "Pending",
			permissionLabel: "Permission",
			modeLabel: "Mode",
			otherLabel: "Event",
			usageLabel: "Turn token usage",
			resultLabel: "Result",
			errorLabel: "Error",
			showMore: "Expand",
			showLess: "Collapse",
			backToTop: "Back to top",
			jumpToBottom: "Jump to bottom",
			justNow: "just now",
			minsAgo: "{n}m ago",
			hoursAgo: "{n}h ago",
			daysAgo: "{n}d ago",
			secsAgo: "{n}s ago",
			noDetail: "Select a turn to inspect its progress",
			detailFailed: "Failed to load turn details",
			tokensTotal: "total {n}",
			tokensIn: "in {n}",
			tokensOut: "out {n}",
			tokensCached: "cached {n}",
			tokensThought: "thought {n}",
			sessionBadgeNew: "New session",
			sessionBadgeResumed: "Resumed #{n}",
			sessionCardNew: "New · {id}",
			sessionCardResumed: "Resumed #{n} · {id}",
			sessionCardId: "Session {id}",
			sessionPillResumed: "Resumed #{n} · {id}",
			sessionPillNew: "AGY session {id}",
			resumeFallbackTitle: "Session resume failed; started a new AGY session",
			composerBtnIdle: "AGY partner",
			composerBtnActive: "AGY partner",
			composerBtnToggleOffTitle: "Turn on sticky AGY partner mode (auto-arms /agy after every send; click to enable)",
			composerBtnToggleOnTitle: "Sticky AGY partner mode is ON (every message routes via /agy; click to turn off)",
			composerSendFailed: "Failed to toggle AGY partner mode",
			directSourceBadge: "Direct",
			directSourceTitle: "Sent directly to AGY partner from the sidebar (bypassing lead)",
			directPlaceholder: "Message AGY partner directly (Enter to send)…",
			directPlaceholderNoSession: "Open a DSH session to chat directly with AGY partner",
			directSend: "Send",
			directSendTitle: "Send directly to this session's bound AGY partner (Enter to send, Shift+Enter for newline)",
			directSending: "Sending to AGY partner…",
			directQueued: "Another turn is running; queued FIFO to run next",
			directStop: "Stop",
			directStopTitle: "Stop the active direct turn",
			directStopping: "Stopping…",
			directSendFailed: "Failed to send direct message",
			directCancelFailed: "Failed to stop turn",
			mdCopy: "Copy",
			mdCopied: "Copied",
			mdCodeBlock: "Code",
			mdWrap: "Wrap lines",
			mdUnwrap: "Unwrap lines",
			mdFootnotes: "Footnotes",
		};

		const CSS = `
.agy-root {
  box-sizing: border-box;
  position: relative;
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  color: var(--dsw-alias-label-primary, #1f2328);
  background: var(--dsw-alias-bg-base, transparent);
  font-size: 12.5px;
  line-height: 1.5;
  overflow: hidden;
}
.agy-root * { box-sizing: border-box; }
.agy-scroll-wrap {
  position: relative;
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.agy-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 10px 10px 44px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.agy-direct-dock {
  flex: none;
  padding: 8px 10px;
  border-top: 1px solid var(--dsw-alias-border-l1, rgba(127, 127, 127, 0.22));
  background: var(--dsw-alias-bg-layer-1, var(--dsw-alias-bg-base, transparent));
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.agy-direct-box {
  display: flex;
  align-items: flex-end;
  gap: 6px;
  padding: 5px 6px 5px 9px;
  border-radius: var(--dsw-radius-lg, 10px);
  border: 1px solid var(--dsw-alias-border-l1, rgba(127, 127, 127, 0.28));
  background: var(--dsw-alias-bg-elevated, rgba(127, 127, 127, 0.06));
  transition: border-color 0.14s, box-shadow 0.14s;
}
.agy-direct-box:focus-within {
  border-color: var(--dsw-alias-state-business-primary, #2563eb);
  box-shadow: 0 0 0 1px var(--dsw-alias-state-business-tertiary, rgba(37, 99, 235, 0.2));
}
.agy-direct-input {
  flex: 1;
  min-width: 0;
  border: none;
  background: transparent;
  color: var(--dsw-alias-label-primary, inherit);
  font: inherit;
  font-size: 12px;
  line-height: 1.45;
  resize: none;
  outline: none;
  padding: 2px 0;
  min-height: 22px;
  max-height: 96px;
  overflow-y: auto;
}
.agy-direct-input::placeholder {
  color: var(--dsw-alias-label-tertiary, #7a828e);
}
.agy-direct-input:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}
.agy-direct-actions {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex: none;
}
.agy-direct-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  padding: 0;
  border-radius: 7px;
  border: 1px solid transparent;
  cursor: pointer;
  transition: background-color 0.14s, opacity 0.14s, border-color 0.14s;
}
.agy-direct-send {
  background: var(--dsw-alias-state-business-primary, #2563eb);
  color: var(--dsw-alias-label-on-accent, #ffffff);
}
.agy-direct-send:hover:not(:disabled) {
  opacity: 0.9;
}
.agy-direct-send:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
.agy-direct-stop {
  background: var(--dsw-alias-state-error-tertiary, rgba(207, 34, 46, 0.12));
  color: var(--dsw-alias-state-error-primary, #cf222e);
  border-color: var(--dsw-alias-border-l1, rgba(207, 34, 46, 0.3));
}
.agy-direct-stop:hover:not(:disabled) {
  background: var(--dsw-alias-state-error-secondary, rgba(207, 34, 46, 0.2));
}
.agy-direct-stop:disabled {
  opacity: 0.5;
  cursor: wait;
}
.agy-direct-status {
  font-size: 11px;
  line-height: 1.35;
  color: var(--dsw-alias-label-tertiary, #7a828e);
  padding: 0 2px;
}
.agy-chip-direct {
  font-size: 10.5px;
  line-height: 1.35;
  padding: 1px 5px;
  border-radius: 5px;
  font-weight: 600;
  color: var(--dsw-alias-state-success-primary, #2da44e);
  background: var(--dsw-alias-state-success-tertiary, rgba(45, 164, 78, 0.12));
  white-space: nowrap;
  flex: none;
}
.agy-card {
  border: 1px solid var(--dsw-alias-border-l1, rgba(127, 127, 127, 0.22));
  border-radius: var(--dsw-radius-lg, 10px);
  background: var(--dsw-alias-bg-elevated, rgba(127, 127, 127, 0.05));
  padding: 10px 12px;
}
body[data-ds-dark-theme] .agy-card {
  background: var(--dsw-alias-bg-elevated, rgba(255, 255, 255, 0.04));
}
.agy-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  margin-bottom: 6px;
}
.agy-head-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--dsw-alias-label-primary, inherit);
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  white-space: nowrap;
}
.agy-muted {
  color: var(--dsw-alias-label-tertiary, #7a828e);
  font-size: 11.5px;
}
.agy-secondary {
  color: var(--dsw-alias-label-secondary, #57606a);
  font-size: 12px;
}
.agy-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  height: 24px;
  padding: 0 8px;
  border-radius: var(--dsw-radius-sm, 6px);
  border: 1px solid var(--dsw-alias-border-l2, rgba(127, 127, 127, 0.3));
  background: var(--dsw-alias-button-floating-fill, transparent);
  color: var(--dsw-alias-label-secondary, inherit);
  font: inherit;
  font-size: 11.5px;
  line-height: 1;
  cursor: pointer;
  flex: none;
  white-space: nowrap;
}
.agy-btn-xs {
  height: 22px;
  padding: 0 7px;
  font-size: 11px;
}
.agy-btn:hover:not(:disabled) {
  background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, 0.1));
  color: var(--dsw-alias-label-primary, inherit);
}
.agy-btn:disabled {
  opacity: 0.55;
  cursor: default;
}

/* Unified Overview Surface (Model Controls + Borderless Quota Matrix + Context Ring) */
.agy-overview-card {
  display: flex;
  flex-direction: column;
  padding: 10px 12px;
}
.agy-overview-band + .agy-overview-band {
  margin-top: 9px;
  padding-top: 9px;
  border-top: 1px solid var(--dsw-alias-border-l1, rgba(127, 127, 127, 0.18));
}

/* Band 1: Inline Model & Thinking Pills + Refresh Icon Button */
.agy-controls-bar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  min-width: 0;
}
.agy-select-pill {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  height: 28px;
  padding: 0 6px 0 8px;
  border-radius: var(--dsw-radius-sm, 6px);
  border: 1px solid var(--dsw-alias-border-l2, rgba(127, 127, 127, 0.28));
  background: var(--dsw-alias-bg-base, #ffffff);
  transition: border-color 0.15s ease;
}
.agy-select-pill-model {
  flex: 1.45 1 118px;
}
.agy-select-pill-thought {
  flex: 0.95 1 86px;
}
.agy-select-pill:hover {
  border-color: var(--dsw-alias-label-tertiary, rgba(127, 127, 127, 0.5));
}
.agy-select-pill:focus-within {
  border-color: var(--dsw-alias-state-business-primary, #2563eb);
}
body[data-ds-dark-theme] .agy-select-pill {
  background: var(--dsw-alias-bg-base, rgba(255, 255, 255, 0.04));
}
.agy-field-label {
  font-size: 11.5px;
  font-weight: 500;
  color: var(--dsw-alias-label-tertiary, #7a828e);
  line-height: 1;
  white-space: nowrap;
  flex: none;
}
.agy-select {
  flex: 1;
  width: 100%;
  min-width: 0;
  height: 100%;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--dsw-alias-label-primary, #1f2328);
  font: inherit;
  font-size: 12px;
  font-weight: 500;
  line-height: 1.25;
  outline: none;
  cursor: pointer;
  text-overflow: ellipsis;
}
.agy-select:disabled {
  opacity: 0.6;
  cursor: default;
}
body[data-ds-dark-theme] .agy-select,
body[data-ds-dark-theme] .agy-select option {
  color-scheme: dark;
  background: var(--dsw-alias-bg-elevated, #1e222a);
  color: var(--dsw-alias-label-primary, #e6edf3);
}
.agy-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border-radius: var(--dsw-radius-sm, 6px);
  border: 1px solid var(--dsw-alias-border-l2, rgba(127, 127, 127, 0.28));
  background: var(--dsw-alias-bg-base, transparent);
  color: var(--dsw-alias-label-secondary, #57606a);
  cursor: pointer;
  flex: none;
  transition: background-color 0.12s ease, color 0.12s ease, border-color 0.12s ease;
}
.agy-icon-btn:hover:not(:disabled) {
  background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, 0.12));
  color: var(--dsw-alias-label-primary, #1f2328);
}
.agy-icon-btn:disabled {
  opacity: 0.55;
  cursor: default;
}
.agy-settings-foot {
  margin-top: 6px;
  font-size: 11px;
  line-height: 1.35;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

/* Band 2: Airy Borderless Quota Matrix */
.agy-quota-groups {
  display: flex;
  flex-direction: column;
  gap: 9px;
}
.agy-quota-group {
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 0;
}
.agy-quota-group-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
}
.agy-quota-group-title {
  font-size: 11.5px;
  font-weight: 600;
  line-height: 1.35;
  color: var(--dsw-alias-label-secondary, #57606a);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.agy-quota-updated {
  font-size: 11px;
  line-height: 1.3;
  color: var(--dsw-alias-label-tertiary, #7a828e);
  white-space: nowrap;
  flex: none;
  font-variant-numeric: tabular-nums;
}
.agy-quota-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  column-gap: 14px;
  row-gap: 8px;
  min-width: 0;
}
.agy-quota-tile {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}
.agy-quota-tile-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 6px;
  min-width: 0;
}
.agy-quota-name {
  font-size: 12px;
  font-weight: 400;
  line-height: 1.35;
  color: var(--dsw-alias-label-primary, inherit);
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.agy-quota-pct {
  font-size: 12px;
  font-weight: 600;
  line-height: 1.3;
  font-variant-numeric: tabular-nums;
  flex: none;
}
.agy-quota-tile-reset {
  font-size: 11px;
  line-height: 1.3;
  color: var(--dsw-alias-label-tertiary, #7a828e);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.agy-bar {
  height: 4px;
  width: 100%;
  border-radius: 999px;
  background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, 0.18));
  overflow: hidden;
}
.agy-bar-fill {
  height: 100%;
  border-radius: 999px;
  transition: width 0.25s ease;
}

/* Band 3: DSH-Native SVG Context Ring Row */
.agy-ctx-row {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}
.agy-ctx-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
}
.agy-ctx-top-left {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  overflow: hidden;
}
.agy-ctx-ring {
  flex: none;
  display: block;
}
.agy-ctx-ring-track {
  stroke: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, 0.22));
}
.agy-ctx-ring-fill {
  stroke: currentColor;
  transition: stroke-dashoffset 0.25s ease;
}
.agy-ctx-amount {
  font-size: 12px;
  font-weight: 500;
  color: var(--dsw-alias-label-secondary, #57606a);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-variant-numeric: tabular-nums;
}
.agy-ctx-top-right {
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
  flex: none;
  font-variant-numeric: tabular-nums;
}
.agy-ctx-pct {
  font-size: 12px;
  font-weight: 600;
  line-height: 1.3;
  flex: none;
}
.agy-ctx-sid {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11px;
  line-height: 1.3;
  color: var(--dsw-alias-label-secondary, #57606a);
  white-space: nowrap;
  flex: none;
}
.agy-ctx-foot {
  padding-left: 22px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 2px 8px;
  font-size: 11px;
  line-height: 1.35;
  color: var(--dsw-alias-label-tertiary, #7a828e);
  font-variant-numeric: tabular-nums;
  min-width: 0;
}
.agy-ctx-source {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.agy-ctx-compact-hint {
  flex: none;
  white-space: nowrap;
  color: var(--dsw-alias-label-tertiary, #7a828e);
  cursor: help;
  text-decoration: underline dotted var(--dsw-alias-border-l2, rgba(127, 127, 127, 0.45));
  text-underline-offset: 2px;
}

.agy-run-prompt-empty {
  color: var(--dsw-alias-label-tertiary, #7a828e);
  font-weight: 400;
  font-style: italic;
}
.agy-run-id {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 10.5px;
  color: var(--dsw-alias-label-tertiary, #7a828e);
}
.agy-tab-title {
  font-size: 11.5px;
  letter-spacing: -0.01em;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}
.agy-tone-ok { color: var(--dsw-alias-state-success-primary, #2da44e); }
.agy-tone-warn { color: var(--dsw-alias-state-warn-primary, #d97706); }
.agy-tone-bad { color: var(--dsw-alias-state-error-primary, #cf222e); }
.agy-tone-run { color: var(--dsw-alias-state-business-primary, #2563eb); }
.agy-fill-ok { background: var(--dsw-alias-state-success-primary, #2da44e); }
.agy-fill-warn { background: var(--dsw-alias-state-warn-primary, #d97706); }
.agy-fill-bad { background: var(--dsw-alias-state-error-primary, #cf222e); }
.agy-warn-box {
  font-size: 11px;
  padding: 5px 8px;
  border-radius: 6px;
  margin-top: 5px;
  color: var(--dsw-alias-state-warn-primary, #b45309);
  background: var(--dsw-alias-state-warn-tertiary, rgba(217, 119, 6, 0.12));
  border: 1px solid var(--dsw-alias-border-l1, rgba(217, 119, 6, 0.3));
  overflow-wrap: anywhere;
}
.agy-info-box {
  font-size: 11px;
  line-height: 1.45;
  padding: 5px 8px;
  border-radius: 6px;
  margin-bottom: 6px;
  color: var(--dsw-alias-label-secondary, #57606a);
  background: var(--dsw-alias-bg-layer-2, rgba(128, 128, 128, 0.08));
  border: 1px solid var(--dsw-alias-border-l2, rgba(128, 128, 128, 0.16));
  overflow-wrap: anywhere;
}
.agy-error-box {
  font-size: 11.5px;
  padding: 6px 8px;
  border-radius: 7px;
  color: var(--dsw-alias-state-error-primary, #cf222e);
  background: var(--dsw-alias-state-error-tertiary, rgba(207, 34, 46, 0.1));
  border: 1px solid var(--dsw-alias-border-l1, rgba(207, 34, 46, 0.25));
  overflow-wrap: anywhere;
}
.agy-runs-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-height: 152px;
  overflow-y: auto;
  scroll-snap-type: y mandatory;
}
.agy-head-right {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.agy-budget-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1px 6px;
  border-radius: 6px;
  border: 1px solid var(--dsw-alias-border-l1, rgba(127, 127, 127, 0.22));
  background: var(--dsw-alias-bg-layer-2, rgba(127, 127, 127, 0.06));
  font-size: 11px;
  color: var(--dsw-alias-label-secondary, #57606a);
  max-width: 170px;
}
.agy-budget-pill:focus-within {
  border-color: var(--dsw-alias-state-business-primary, #2563eb);
}
.agy-budget-label {
  flex: none;
  color: var(--dsw-alias-label-tertiary, #7a828e);
  white-space: nowrap;
}
.agy-budget-select {
  appearance: auto;
  border: none;
  background: transparent;
  color: var(--dsw-alias-label-primary, inherit);
  font: inherit;
  font-size: 11px;
  font-weight: 500;
  padding: 1px 0;
  cursor: pointer;
  min-width: 0;
  outline: none;
}
.agy-budget-select option {
  background: var(--dsw-alias-bg-layer-1, #1e1e24);
  color: var(--dsw-alias-label-primary, #f0f3f6);
}
.agy-run-row {
  width: 100%;
  height: 48px;
  flex-shrink: 0;
  scroll-snap-align: start;
  text-align: left;
  font: inherit;
  color: inherit;
  padding: 5px 8px;
  border-radius: var(--dsw-radius-md, 8px);
  border: 1px solid var(--dsw-alias-border-l1, rgba(127, 127, 127, 0.18));
  background: transparent;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 2px;
  overflow: hidden;
  transition: background-color 0.12s, border-color 0.12s;
}
.agy-run-row:hover {
  background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, 0.08));
}
.agy-run-row-active {
  border-color: var(--dsw-alias-state-business-primary, #2563eb);
  background: var(--dsw-alias-state-business-tertiary, rgba(37, 99, 235, 0.08));
}
.agy-run-top {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.agy-dot {
  width: 7px;
  height: 7px;
  border-radius: 999px;
  flex: none;
}
.agy-dot-running {
  background: var(--dsw-alias-state-business-primary, #2563eb);
  animation: agy-pulse 1.4s ease-out infinite;
}
.agy-dot-completed { background: var(--dsw-alias-state-success-primary, #2da44e); }
.agy-dot-failed { background: var(--dsw-alias-state-error-primary, #cf222e); }
.agy-dot-stopped { background: var(--dsw-alias-state-warn-primary, #d97706); }
.agy-dot-neutral { background: var(--dsw-alias-label-tertiary, #7a828e); }
@keyframes agy-pulse {
  0% { box-shadow: 0 0 0 0 rgba(37, 99, 235, 0.55); }
  70% { box-shadow: 0 0 0 5px rgba(37, 99, 235, 0); }
  100% { box-shadow: 0 0 0 0 rgba(37, 99, 235, 0); }
}
.agy-run-turn {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11px;
  font-weight: 600;
  line-height: 1.3;
  color: var(--dsw-alias-label-tertiary, #7a828e);
  font-variant-numeric: tabular-nums;
  flex: none;
}
.agy-run-row-active .agy-run-turn {
  color: var(--dsw-alias-state-business-primary, #2563eb);
}
.agy-run-prompt {
  font-size: 12px;
  font-weight: 500;
  line-height: 1.35;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  flex: 1;
  min-width: 0;
}
.agy-run-tokens {
  font-size: 11px;
  font-weight: 500;
  line-height: 1.3;
  color: var(--dsw-alias-label-secondary, #57606a);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  flex: none;
}
.agy-run-meta {
  display: flex;
  align-items: center;
  flex-wrap: nowrap;
  overflow: hidden;
  gap: 2px 6px;
  padding-left: 13px;
  font-size: 11px;
  line-height: 1.35;
  color: var(--dsw-alias-label-tertiary, #7a828e);
  font-variant-numeric: tabular-nums;
  min-width: 0;
}
.agy-run-status-tag {
  font-weight: 500;
  white-space: nowrap;
  flex: none;
}
.agy-run-model-chip {
  padding: 0 5px;
  border-radius: 4px;
  background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, 0.12));
  color: var(--dsw-alias-label-secondary, #57606a);
  max-width: 120px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.agy-run-session-chip {
  padding: 0 5px;
  border-radius: 4px;
  background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, 0.12));
  color: var(--dsw-alias-label-secondary, #57606a);
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.agy-run-resume-chip {
  background: var(--dsw-alias-state-business-tertiary, rgba(37, 99, 235, 0.1));
  color: var(--dsw-alias-state-business-primary, #2563eb);
}
.agy-run-time {
  margin-left: auto;
  white-space: nowrap;
  flex: none;
}
.agy-pill {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 1px 6px;
  border-radius: 999px;
  font-size: 10.5px;
  font-weight: 500;
  line-height: 1.35;
  border: 1px solid var(--dsw-alias-border-l1, rgba(127, 127, 127, 0.25));
  color: var(--dsw-alias-label-secondary, inherit);
  white-space: nowrap;
  flex: none;
}
.agy-pill-running {
  color: var(--dsw-alias-state-business-primary, #2563eb);
  background: var(--dsw-alias-state-business-tertiary, rgba(37, 99, 235, 0.1));
}
.agy-pill-completed {
  color: var(--dsw-alias-state-success-primary, #2da44e);
  background: var(--dsw-alias-state-success-tertiary, rgba(45, 164, 78, 0.1));
}
.agy-pill-failed {
  color: var(--dsw-alias-state-error-primary, #cf222e);
  background: var(--dsw-alias-state-error-tertiary, rgba(207, 34, 46, 0.1));
}
.agy-pill-stopped {
  color: var(--dsw-alias-state-warn-primary, #d97706);
  background: var(--dsw-alias-state-warn-tertiary, rgba(217, 119, 6, 0.1));
}
.agy-detail-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px;
  margin-bottom: 7px;
}
.agy-section-label {
  font-size: 11px;
  font-weight: 600;
  color: var(--dsw-alias-label-tertiary, #7a828e);
  margin-bottom: 4px;
}
.agy-prompt-box {
  padding: 6px 8px;
  border-radius: 7px;
  background: var(--dsw-alias-bg-base, rgba(127, 127, 127, 0.06));
  border: 1px solid var(--dsw-alias-border-l1, rgba(127, 127, 127, 0.18));
  font-size: 12px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  max-height: 120px;
  overflow-y: auto;
}

/* Redesigned Execution Timeline */
.agy-timeline {
  display: flex;
  flex-direction: column;
  gap: 5px;
  margin-top: 8px;
}
.agy-timeline-list {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding-left: 14px;
}
.agy-timeline-list::before {
  content: "";
  position: absolute;
  left: 4px;
  top: 10px;
  bottom: 10px;
  width: 1.5px;
  background: var(--dsw-alias-border-l1, rgba(127, 127, 127, 0.24));
  border-radius: 1px;
}
.agy-tl-entry {
  position: relative;
  min-width: 0;
}
.agy-tl-node {
  position: absolute;
  left: -13px;
  top: 10px;
  width: 7px;
  height: 7px;
  border-radius: 999px;
  border: 1.5px solid var(--dsw-alias-bg-elevated, #ffffff);
}
body[data-ds-dark-theme] .agy-tl-node {
  border-color: var(--dsw-alias-bg-elevated, #1e222a);
}
.agy-tl-thought {
  border: 1px solid var(--dsw-alias-border-l1, rgba(127, 127, 127, 0.2));
  border-left: 2px solid var(--dsw-alias-border-l2, rgba(127, 127, 127, 0.42));
  padding: 5px 8px;
  background: var(--dsw-alias-bg-base, rgba(127, 127, 127, 0.04));
  border-radius: 6px;
}
.agy-tl-toggle {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  width: 100%;
  background: transparent;
  border: 0;
  padding: 0;
  font: inherit;
  font-size: 11.5px;
  color: var(--dsw-alias-label-secondary, inherit);
  cursor: pointer;
  text-align: left;
}
.agy-tl-toggle:hover {
  color: var(--dsw-alias-label-primary, inherit);
}
.agy-thought-preview {
  margin-top: 3px;
  font-size: 11px;
  color: var(--dsw-alias-label-tertiary, #7a828e);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.agy-tl-msg {
  padding: 7px 9px;
  border-radius: 8px;
  border: 1px solid var(--dsw-alias-border-l1, rgba(127, 127, 127, 0.22));
  border-left: 2.5px solid var(--dsw-alias-state-business-primary, #2563eb);
  background: var(--dsw-alias-bg-base, rgba(127, 127, 127, 0.03));
  font-size: 12px;
  line-height: 1.5;
  overflow-wrap: anywhere;
  min-width: 0;
}
.agy-tl-msg-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  margin-bottom: 4px;
}
.agy-tl-msg-body {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.agy-tl-msg-body-clamped {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 8;
  overflow: hidden;
}
.agy-tl-msg-md {
  min-width: 0;
  max-width: 100%;
  white-space: normal;
  overflow-wrap: anywhere;
}
.agy-tl-msg-md > div {
  font-size: 12.5px;
  line-height: 1.55;
  --dsl-markdown-paragraph-gap: 8px;
  --dsl-markdown-image-half-gap: 4px;
}
.agy-tl-msg-md > div > :first-child {
  margin-top: 0;
}
.agy-tl-msg-md > div > :last-child {
  margin-bottom: 0;
}
.agy-tl-msg-md h1 {
  font-size: 15px;
  line-height: 1.35;
  margin: 10px 0 6px;
}
.agy-tl-msg-md h2 {
  font-size: 14px;
  line-height: 1.35;
  margin: 10px 0 5px;
}
.agy-tl-msg-md h3 {
  font-size: 13px;
  line-height: 1.4;
  margin: 8px 0 4px;
}
.agy-tl-msg-md h4,
.agy-tl-msg-md h5,
.agy-tl-msg-md h6 {
  font-size: 12.5px;
  line-height: 1.45;
  margin: 6px 0 4px;
}
.agy-tl-msg-md p {
  margin: 6px 0;
}
.agy-tl-msg-md ul,
.agy-tl-msg-md ol {
  margin: 6px 0;
  padding-left: 18px;
}
.agy-tl-msg-md li > p {
  margin: 3px 0;
}
.agy-tl-msg-md blockquote {
  margin: 6px 0;
  padding-left: 9px;
}
.agy-tl-msg-md hr {
  margin: 8px 0;
}
.agy-tl-msg-md pre {
  max-width: 100%;
  overflow-x: auto;
  font-size: 11.5px;
}
.agy-tl-msg-md table {
  font-size: 11.5px;
}
.agy-tl-msg-md .md-code-block {
  margin: 6px 0;
  max-width: 100%;
}
.agy-tl-msg-md .md-code-block > div:has(> [data-code-block-banner]) {
  position: static;
  z-index: auto;
}
.agy-tl-msg-md-clamped {
  max-height: 176px;
  overflow: hidden;
  -webkit-mask-image: linear-gradient(180deg, #000 72%, transparent 100%);
  mask-image: linear-gradient(180deg, #000 72%, transparent 100%);
}
.agy-tl-tool {
  border: 1px solid var(--dsw-alias-border-l1, rgba(127, 127, 127, 0.22));
  border-radius: 8px;
  padding: 7px 9px;
  background: var(--dsw-alias-bg-base, rgba(127, 127, 127, 0.03));
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 0;
}
.agy-tool-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  min-width: 0;
}
.agy-tool-head-left {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  flex: 1;
  overflow: hidden;
}
.agy-tool-head-right {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex: none;
}
.agy-tool-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  border-radius: 4px;
  background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, 0.12));
  color: var(--dsw-alias-label-secondary, #57606a);
  flex: none;
}
.agy-tool-kind-label {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--dsw-alias-label-primary, inherit);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.agy-tool-fn-name {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 10.5px;
  color: var(--dsw-alias-label-tertiary, #7a828e);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}
.agy-tool-subject {
  font-size: 11.5px;
  line-height: 1.42;
  color: var(--dsw-alias-label-secondary, #57606a);
  overflow-wrap: anywhere;
  word-break: break-word;
  white-space: pre-wrap;
}
.agy-tool-subject-code {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11px;
  padding: 4px 6px;
  border-radius: 5px;
  background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, 0.08));
  color: var(--dsw-alias-label-primary, inherit);
}
.agy-tool-subject-clamped {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  overflow: hidden;
}
.agy-tool-locs {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}
.agy-loc-chip {
  display: inline-flex;
  align-items: baseline;
  gap: 4px;
  max-width: 100%;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 10.5px;
  padding: 2px 6px;
  border-radius: 5px;
  background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, 0.09));
  color: var(--dsw-alias-label-primary, inherit);
  overflow-wrap: anywhere;
  word-break: break-all;
}
.agy-loc-dir {
  color: var(--dsw-alias-label-tertiary, #7a828e);
}
.agy-loc-file {
  font-weight: 500;
  color: var(--dsw-alias-label-primary, inherit);
}
.agy-tool-details {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding-top: 5px;
  border-top: 1px dashed var(--dsw-alias-border-l1, rgba(127, 127, 127, 0.22));
}
.agy-plan-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-top: 2px;
}
.agy-plan-row {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  font-size: 11.5px;
  line-height: 1.4;
}
.agy-pre {
  margin: 3px 0 0;
  padding: 6px 8px;
  border-radius: 6px;
  background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, 0.08));
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11px;
  line-height: 1.45;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  max-height: 220px;
  overflow-y: auto;
}
.agy-empty {
  padding: 12px 8px;
  text-align: center;
  color: var(--dsw-alias-label-tertiary, #7a828e);
  font-size: 12px;
}
.agy-spin {
  display: inline-block;
  animation: agy-rotate 1s linear infinite;
}
@keyframes agy-rotate {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}
.agy-usage-line,
.agy-context-line {
  margin-top: 6px;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.agy-scroll-nav {
  position: absolute;
  left: 50%;
  bottom: 12px;
  transform: translateX(-50%);
  z-index: 10;
  max-width: calc(100% - 24px);
  display: inline-flex;
  align-items: center;
  overflow: hidden;
  border-radius: 999px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(127, 127, 127, 0.32));
  background: var(--dsw-alias-button-floating-fill, var(--dsw-alias-bg-elevated, #ffffff));
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.14);
}
body[data-ds-dark-theme] .agy-scroll-nav {
  background: var(--dsw-alias-button-floating-fill, var(--dsw-alias-bg-elevated, #22272e));
  box-shadow: 0 2px 12px rgba(0, 0, 0, 0.44);
}
.agy-scroll-nav-btn {
  width: 32px;
  height: 28px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #57606a);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  flex: none;
  transition: background-color 0.15s ease, color 0.15s ease;
}
.agy-scroll-nav-btn + .agy-scroll-nav-btn {
  border-left: 1px solid var(--dsw-alias-border-l1, rgba(127, 127, 127, 0.22));
}
.agy-scroll-nav-btn:hover {
  background: var(--dsw-alias-button-floating-hover, var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, 0.14)));
  color: var(--dsw-alias-label-primary, #1f2328);
}
.agy-scroll-nav-btn:focus-visible {
  outline: 2px solid var(--dsw-alias-state-business-primary, #2563eb);
  outline-offset: -2px;
}
body[data-ds-dark-theme] .agy-scroll-nav-btn {
  color: var(--dsw-alias-label-secondary, #adbac7);
}
body[data-ds-dark-theme] .agy-scroll-nav-btn:hover {
  color: var(--dsw-alias-label-primary, #e6edf3);
}
@media (prefers-reduced-motion: reduce) {
  .agy-spin {
    animation: none;
  }
  .agy-scroll-nav-btn {
    transition: none;
  }
}

/* Composer Quick-Send Button (conversation.input.right) */
.agy-composer-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  min-width: 0;
  height: 28px;
  padding: 0 8px;
  border: 1px solid transparent;
  border-radius: var(--dsw-radius-sm, 6px);
  outline: none;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #57606a);
  font: inherit;
  font-size: 12.5px;
  font-weight: 500;
  line-height: 20px;
  white-space: nowrap;
  cursor: pointer;
  flex: none;
  transition: background-color 0.12s ease, color 0.12s ease, border-color 0.12s ease;
}
.agy-composer-btn:hover:not(:disabled) {
  background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, 0.12));
  color: var(--dsw-alias-label-primary, #1f2328);
}
.agy-composer-btn-active {
  background: var(--dsw-alias-state-business-tertiary, rgba(37, 99, 235, 0.14));
  color: var(--dsw-alias-state-business-primary, #2563eb);
  border-color: var(--dsw-alias-state-business-primary, rgba(37, 99, 235, 0.45));
}
.agy-composer-btn-active:hover:not(:disabled) {
  background: var(--dsw-alias-state-business-tertiary, rgba(37, 99, 235, 0.22));
  color: var(--dsw-alias-state-business-primary, #2563eb);
}
.agy-composer-btn:focus-visible {
  box-shadow: 0 0 0 2px var(--dsw-alias-state-business-primary, #2563eb);
}
.agy-composer-btn:disabled {
  opacity: 0.45;
  cursor: default;
}
.agy-composer-btn-label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
@container (max-width: 540px) {
  .agy-composer-btn-label {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }
  .agy-composer-btn {
    padding: 0 6px;
  }
}
`;

		// Original 1A-3 perspective orbit ribbon emblem (identical geometry to package icon.svg; no third-party assets).
		const AGY_ICON_RIBBON_D = "M -23.6 0 A 23.6 10.6 0 1 0 23.6 0 A 23.6 10.6 0 1 0 -23.6 0 Z M -20.0 -1.05 A 20.0 7.25 0 1 0 20.0 -1.05 A 20.0 7.25 0 1 0 -20.0 -1.05 Z";
		const AGY_ICON_STAR_D = "M32 12.5 C33.7 24.1 36.9 27.3 48.5 29 C36.9 30.7 33.7 33.9 32 45.5 C30.3 33.9 27.1 30.7 15.5 29 C27.1 27.3 30.3 24.1 32 12.5 Z";
		let nextAgyIconUid = 0;

		function AgyGuideIcon({ size = 22 }) {
			const uidRef = react.useRef(null);
			if (uidRef.current === null) {
				nextAgyIconUid += 1;
				uidRef.current = `agy-orb-${nextAgyIconUid}`;
			}
			const p = uidRef.current;
			const bgId = `${p}-bg`;
			const auraId = `${p}-aura`;
			const ribbonId = `${p}-ribbon`;
			const rearShadeId = `${p}-rear`;
			const starId = `${p}-star`;
			const starClipId = `${p}-star-clip`;
			const backClipId = `${p}-back-clip`;
			const frontClipId = `${p}-front-clip`;

			return jsxs("svg", {
				width: size,
				height: size,
				viewBox: "0 0 64 64",
				fill: "none",
				"aria-hidden": true,
				style: { display: "block", flex: "none" },
				children: [
					jsxs("defs", {
						children: [
							jsxs("linearGradient", {
								id: bgId,
								x1: "4",
								y1: "4",
								x2: "60",
								y2: "60",
								gradientUnits: "userSpaceOnUse",
								children: [
									jsx("stop", { offset: "0%", stopColor: "#1e1b4b" }),
									jsx("stop", { offset: "55%", stopColor: "#111827" }),
									jsx("stop", { offset: "100%", stopColor: "#0b1120" }),
								],
							}),
							jsxs("radialGradient", {
								id: auraId,
								cx: "32",
								cy: "29.5",
								r: "22",
								gradientUnits: "userSpaceOnUse",
								children: [
									jsx("stop", { offset: "0%", stopColor: "#38bdf8", stopOpacity: 0.28 }),
									jsx("stop", { offset: "60%", stopColor: "#8b5cf6", stopOpacity: 0.1 }),
									jsx("stop", { offset: "100%", stopColor: "#0f172a", stopOpacity: 0 }),
								],
							}),
							jsxs("linearGradient", {
								id: ribbonId,
								x1: "-22",
								y1: "-10",
								x2: "22",
								y2: "11",
								gradientUnits: "userSpaceOnUse",
								children: [
									jsx("stop", { offset: "0%", stopColor: "#4c2889" }),
									jsx("stop", { offset: "32%", stopColor: "#7c4dff" }),
									jsx("stop", { offset: "66%", stopColor: "#38bdf8" }),
									jsx("stop", { offset: "100%", stopColor: "#22d3ee" }),
								],
							}),
							jsxs("linearGradient", {
								id: rearShadeId,
								x1: "0",
								y1: "-10.8",
								x2: "0",
								y2: "-1.2",
								gradientUnits: "userSpaceOnUse",
								children: [
									jsx("stop", { offset: "0%", stopColor: "#0b1120", stopOpacity: 0.48 }),
									jsx("stop", { offset: "100%", stopColor: "#0b1120", stopOpacity: 0 }),
								],
							}),
							jsxs("linearGradient", {
								id: starId,
								x1: "22",
								y1: "12.5",
								x2: "42",
								y2: "46.5",
								gradientUnits: "userSpaceOnUse",
								children: [
									jsx("stop", { offset: "0%", stopColor: "#ffffff" }),
									jsx("stop", { offset: "50%", stopColor: "#bae6fd" }),
									jsx("stop", { offset: "100%", stopColor: "#c4b5fd" }),
								],
							}),
							jsx("clipPath", {
								id: starClipId,
								children: jsx("path", { d: AGY_ICON_STAR_D }),
							}),
							jsx("clipPath", {
								id: backClipId,
								children: jsx("rect", { x: -30, y: -18, width: 60, height: 18.35 }),
							}),
							jsx("clipPath", {
								id: frontClipId,
								children: jsx("rect", { x: -30, y: -0.35, width: 60, height: 18.35 }),
							}),
						],
					}),
					jsx("rect", { width: 64, height: 64, rx: 15, fill: `url(#${bgId})` }),
					jsx("rect", { width: 64, height: 64, rx: 15, fill: `url(#${auraId})` }),
					jsx("rect", {
						x: 1.5,
						y: 1.5,
						width: 61,
						height: 61,
						rx: 13.5,
						stroke: "#38bdf8",
						strokeOpacity: 0.28,
						strokeWidth: 1.5,
					}),
					jsxs("g", {
						transform: "translate(32 32) rotate(-24)",
						clipPath: `url(#${backClipId})`,
						children: [
							jsx("path", { fillRule: "evenodd", fill: `url(#${ribbonId})`, d: AGY_ICON_RIBBON_D }),
							jsx("path", { fillRule: "evenodd", fill: `url(#${rearShadeId})`, d: AGY_ICON_RIBBON_D }),
						],
					}),
					jsx("path", { d: AGY_ICON_STAR_D, fill: `url(#${starId})` }),
					jsx("g", {
						clipPath: `url(#${starClipId})`,
						children: jsx("g", {
							transform: "translate(32 32) rotate(-24)",
							clipPath: `url(#${frontClipId})`,
							children: jsx("path", {
								fillRule: "evenodd",
								fill: "#090d1a",
								fillOpacity: 0.58,
								stroke: "#090d1a",
								strokeOpacity: 0.52,
								strokeWidth: 2.2,
								transform: "translate(0 0.7)",
								d: AGY_ICON_RIBBON_D,
							}),
						}),
					}),
					jsx("g", {
						transform: "translate(32 32) rotate(-24)",
						clipPath: `url(#${frontClipId})`,
						children: jsx("path", { fillRule: "evenodd", fill: `url(#${ribbonId})`, d: AGY_ICON_RIBBON_D }),
					}),
					jsxs("g", {
						transform: "translate(32 32) rotate(-24)",
						children: [
							jsx("circle", { cx: 21.6, cy: -1.4, r: 5.1, fill: "#22d3ee", fillOpacity: 0.22 }),
							jsx("circle", { cx: 21.6, cy: -1.4, r: 3, fill: "#67e8f9" }),
						],
					}),
				],
			});
		}

		function ToolKindIcon({ kind }) {
			const k = String(kind || "").toLowerCase();
			let pathEl;
			if (k === "read") {
				pathEl = jsx("path", { d: "M4 2.5h5l3 3V13.5H4V2.5zm4.5 0V6H12M6 8.5h4M6 10.8h3", stroke: "currentColor", strokeWidth: 1.3, strokeLinecap: "round", strokeLinejoin: "round", fill: "none" });
			} else if (k === "edit") {
				pathEl = jsx("path", { d: "M3 12.5h2.2l6.2-6.2-2.2-2.2L3 10.3v2.2zm5.6-7.8l2.2 2.2", stroke: "currentColor", strokeWidth: 1.3, strokeLinecap: "round", strokeLinejoin: "round", fill: "none" });
			} else if (k === "execute") {
				pathEl = jsx("path", { d: "M3 4.5l3 3-3 3M7.5 11h5.5", stroke: "currentColor", strokeWidth: 1.4, strokeLinecap: "round", strokeLinejoin: "round", fill: "none" });
			} else if (k === "search") {
				pathEl = jsxs(Fragment, {
					children: [
						jsx("circle", { cx: 7, cy: 7, r: 3.8, stroke: "currentColor", strokeWidth: 1.3, fill: "none" }),
						jsx("path", { d: "M10 10l3 3", stroke: "currentColor", strokeWidth: 1.4, strokeLinecap: "round" }),
					],
				});
			} else if (k === "delete") {
				pathEl = jsx("path", { d: "M3.5 4.5h9M5.5 4.5V3h5v1.5M5 4.5l.6 8h4.8l.6-8", stroke: "currentColor", strokeWidth: 1.3, strokeLinecap: "round", strokeLinejoin: "round", fill: "none" });
			} else if (k === "fetch") {
				pathEl = jsxs(Fragment, {
					children: [
						jsx("circle", { cx: 8, cy: 8, r: 5, stroke: "currentColor", strokeWidth: 1.2, fill: "none" }),
						jsx("path", { d: "M3.2 8h9.6M8 3c1.6 1.5 1.6 8.5 0 10M8 3C6.4 4.5 6.4 11.5 8 13", stroke: "currentColor", strokeWidth: 1.1, fill: "none" }),
					],
				});
			} else {
				pathEl = jsx("path", { d: "M4 5h8M4 8h8M4 11h5", stroke: "currentColor", strokeWidth: 1.3, strokeLinecap: "round" });
			}
			return jsx("span", {
				className: "agy-tool-icon",
				"aria-hidden": true,
				children: jsx("svg", {
					width: 12,
					height: 12,
					viewBox: "0 0 16 16",
					fill: "none",
					children: pathEl,
				}),
			});
		}

		function formatTemplate(tpl, vars) {
			if (!vars) return tpl;
			return String(tpl).replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined ? String(vars[k]) : ""));
		}

		function formatRelativeTime(ms, tr) {
			if (!ms || !Number.isFinite(ms)) return "";
			const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
			if (diffSec < 10) return tr("justNow");
			if (diffSec < 60) return tr("secsAgo", { n: diffSec });
			const diffMin = Math.floor(diffSec / 60);
			if (diffMin < 60) return tr("minsAgo", { n: diffMin });
			const diffHr = Math.floor(diffMin / 60);
			if (diffHr < 24) return tr("hoursAgo", { n: diffHr });
			return tr("daysAgo", { n: Math.floor(diffHr / 24) });
		}

		function formatDuration(ms) {
			if (typeof ms !== "number" || !Number.isFinite(ms) || ms < 0) return "";
			if (ms < 1000) return `${ms}ms`;
			const sec = ms / 1000;
			if (sec < 60) return `${sec.toFixed(1)}s`;
			const mins = Math.floor(sec / 60);
			const rem = Math.round(sec % 60);
			return `${mins}m${rem}s`;
		}

		function formatResetTime(iso) {
			if (!iso) return "";
			const d = new Date(iso);
			if (Number.isNaN(d.getTime())) return String(iso);
			try {
				return d.toLocaleString([], {
					month: "2-digit",
					day: "2-digit",
					hour: "2-digit",
					minute: "2-digit",
				});
			} catch {
				return d.toISOString();
			}
		}

		function formatClockTime(ms) {
			if (!ms) return "";
			const d = new Date(ms);
			if (Number.isNaN(d.getTime())) return "";
			try {
				return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
			} catch {
				return "";
			}
		}

		function shortCwd(cwd) {
			if (!cwd) return "";
			const normalized = String(cwd).replace(/[\\/]+$/, "");
			const parts = normalized.split(/[\\/]/).filter(Boolean);
			if (parts.length <= 2) return normalized;
			return `…/${parts.slice(-2).join("/")}`;
		}

		function normalizeDisplayPath(rawPath) {
			if (typeof rawPath !== "string") return "";
			let p = rawPath.trim();
			// Normalize leading slash on Windows drive paths like "/C:/workspace/..."
			if (/^\/[A-Za-z]:[\\/]/.test(p)) p = p.slice(1);
			return p.replace(/\\/g, "/");
		}

		function splitShortPath(rawPath) {
			const norm = normalizeDisplayPath(rawPath);
			if (!norm) return { dir: "", file: "", full: "" };
			const parts = norm.split("/").filter(Boolean);
			if (parts.length <= 1) return { dir: "", file: norm, full: norm };
			const file = parts[parts.length - 1];
			const parentParts = parts.slice(Math.max(0, parts.length - 3), parts.length - 1);
			const prefix = parts.length > 3 ? "…/" : "";
			return {
				dir: `${prefix}${parentParts.join("/")}/`,
				file,
				full: norm,
			};
		}

		function safeJsonPretty(val) {
			if (val === undefined) return "";
			if (typeof val === "string") return val;
			try {
				return JSON.stringify(val, null, 2);
			} catch {
				return String(val);
			}
		}

		function formatExactNumber(value) {
			if (typeof value !== "number" || !Number.isFinite(value)) return "";
			const clamped = value < 0 ? 0 : Math.round(value);
			try {
				return clamped.toLocaleString("en-US");
			} catch {
				return String(clamped);
			}
		}

		function formatTokenCount(value) {
			if (typeof value !== "number" || !Number.isFinite(value)) return "";
			if (value <= 0) return "0";
			const n = Math.round(value);
			if (n < 1000) return String(n);
			if (n < 999_950) {
				const k = n / 1000;
				const digits = n < 10_000 ? 2 : 1;
				return `${k.toFixed(digits).replace(/(\.\d*?[1-9])0+$|\.0+$/, "$1")}K`;
			}
			const m = n / 1_000_000;
			const digits = n < 100_000_000 ? 2 : 1;
			return `${m.toFixed(digits).replace(/(\.\d*?[1-9])0+$|\.0+$/, "$1")}M`;
		}

		function formatPercent(fraction) {
			const pct = Math.max(0, Math.min(100, (Number(fraction) || 0) * 100));
			return pct > 0 && pct < 10 ? `${pct.toFixed(1)}%` : `${Math.round(pct)}%`;
		}

		function quotaToneClass(fraction) {
			if (fraction >= 0.5) return "ok";
			if (fraction >= 0.2) return "warn";
			return "bad";
		}

		function contextToneClass(usedFraction) {
			if (usedFraction >= 0.8) return "bad";
			if (usedFraction >= 0.6) return "warn";
			return "ok";
		}

		function formatContextPercent(used, size) {
			if (typeof used !== "number" || !Number.isFinite(used) || used < 0) return "";
			if (typeof size !== "number" || !Number.isFinite(size) || size <= 0) return "";
			const pct = Math.max(0, Math.min(100, (used / size) * 100));
			if (pct === 0) return "0%";
			if (pct < 10) return `${pct.toFixed(1)}%`;
			if (pct < 100) return `${pct.toFixed(1).replace(/\.0$/, "")}%`;
			return "100%";
		}

		function shortRunId(id) {
			const s = String(id || "");
			return s.length > 8 ? s.slice(0, 8) : s;
		}

		function extractClientSummary(text, maxLen = 64) {
			const raw = String(text || "").replace(/\r\n?/g, "\n").trim();
			if (!raw) return "";
			const stripped = raw
				.replace(/^#{1,6}\s*(?:本轮目标|本轮任务|任务目标|目标|需求|goal|objective|task|context|requirements?)\s*[:：]?\s*/i, "")
				.replace(/^(?:(?:请调用\s*`?subagent_agy`?\s*(?:将以下任务|把以下任务|将附带的内容)?交给\s*AGY\s*搭档(?:处理)?\s*[:：]?)|(?:please\s+call\s+`?subagent_agy`?\s+to\s+hand\s+(?:the\s+following\s+task|the\s+attached\s+content)\s+to\s+the\s+AGY\s+partner\s*[:：]?))\s*/i, "")
				.replace(/^#{1,6}\s*(?:(?:本轮)?(?:目标|任务|需求)|修改[一二三四五六七八九十\d]*|task|goal|objective|requirement)\s*[:：]\s*/i, "")
				.replace(/^#{1,6}\s+/, "")
				.replace(/^[-*•>]\s+/, "")
				.replace(/^\d+[.)、]\s*/, "")
				.replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
				.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
				.replace(/`([^`]*)`/g, "$1")
				.replace(/\*\*([^*]+)\*\*/g, "$1")
				.replace(/__([^_]+)__/g, "$1")
				.replace(/\s+/g, " ")
				.trim();
			if (!stripped) return "";
			let quoteDepth = 0;
			let parenDepth = 0;
			let sentence = stripped;
			for (let i = 0; i < stripped.length; i += 1) {
				const ch = stripped[i];
				if (ch === "「" || ch === "『" || ch === "“") { quoteDepth += 1; continue; }
				if (ch === "」" || ch === "』" || ch === "”") { if (quoteDepth > 0) quoteDepth -= 1; continue; }
				if (ch === "(" || ch === "（" || ch === "[" || ch === "【") { parenDepth += 1; continue; }
				if (ch === ")" || ch === "）" || ch === "]" || ch === "】") { if (parenDepth > 0) parenDepth -= 1; continue; }
				if (quoteDepth > 0 || parenDepth > 0) continue;
				if ((ch === "。" || ch === "；") && i >= 6) {
					sentence = stripped.slice(0, i).trim();
					break;
				}
				if ((ch === "！" || ch === "？") && i >= 6) {
					sentence = stripped.slice(0, i + 1).trim();
					break;
				}
				if ((ch === "." || ch === "!" || ch === "?") && i >= 8) {
					const next = stripped[i + 1] || "";
					const isListNumber = ch === "." && /^\d+$/.test(stripped.slice(0, i).trim());
					if (!isListNumber && (i === stripped.length - 1 || next === " ")) {
						sentence = (ch === "." ? stripped.slice(0, i) : stripped.slice(0, i + 1)).trim();
						break;
					}
				}
			}
			sentence = sentence.replace(/[:：]\s*$/, "").trim();
			if (sentence.length <= maxLen) return sentence;
			return `${sentence.slice(0, maxLen - 1).replace(/[\s,，、:：;；]+$/, "")}…`;
		}

		function resolveRunSummary(run) {
			if (!run || typeof run !== "object") return "";
			for (const field of [run.summary, run.label, run.title]) {
				if (typeof field === "string" && field.trim()) return field.trim();
			}
			if (typeof run.promptPreview === "string" && run.promptPreview.trim()) {
				return extractClientSummary(run.promptPreview);
			}
			return "";
		}

		function formatRunCardTokens(tu, tr) {
			if (!tu || typeof tu !== "object") return null;
			const pick = (k) => (typeof tu[k] === "number" && Number.isFinite(tu[k]) && tu[k] >= 0 ? tu[k] : undefined);
			const inputTokens = pick("inputTokens");
			const outputTokens = pick("outputTokens");
			const cachedReadTokens = pick("cachedReadTokens");
			const thoughtTokens = pick("thoughtTokens");
			let totalTokens = pick("totalTokens");
			if (totalTokens === undefined && (inputTokens !== undefined || outputTokens !== undefined || cachedReadTokens !== undefined)) {
				totalTokens = (inputTokens ?? 0) + (outputTokens ?? 0) + (cachedReadTokens ?? 0);
			}
			if (totalTokens === undefined) return null;
			const parts = [tr("tokensTotal", { n: formatExactNumber(totalTokens) })];
			if (inputTokens !== undefined) parts.push(tr("tokensIn", { n: formatExactNumber(inputTokens) }));
			if (outputTokens !== undefined) parts.push(tr("tokensOut", { n: formatExactNumber(outputTokens) }));
			if (cachedReadTokens !== undefined && cachedReadTokens > 0) parts.push(tr("tokensCached", { n: formatExactNumber(cachedReadTokens) }));
			if (thoughtTokens !== undefined && thoughtTokens > 0) parts.push(tr("tokensThought", { n: formatExactNumber(thoughtTokens) }));
			return {
				short: tr("runTokensShort", { n: formatTokenCount(totalTokens) }),
				tooltip: `${tr("usageLabel")}: ${parts.join(" · ")}`,
			};
		}

		function statusToneClass(status, stale) {
			if (status === "running") return "run";
			if (status === "failed") return "bad";
			if (status === "stopped" || stale) return "warn";
			return "ok";
		}

		function buildRunSessionChip(run, bindings, tr) {
			if (!run || typeof run !== "object") return null;
			const dshSessionId = typeof run.dshSessionId === "string" && run.dshSessionId.trim()
				? run.dshSessionId.trim()
				: "";
			const binding = dshSessionId && bindings && typeof bindings === "object"
				? bindings[dshSessionId] || null
				: null;
			const matchingBinding = binding && binding.lastRunId === run.id ? binding : null;

			let agySessionId = typeof run.agySessionId === "string" && run.agySessionId.trim()
				? run.agySessionId.trim()
				: "";
			if (!agySessionId && matchingBinding && typeof matchingBinding.agySessionId === "string") {
				agySessionId = matchingBinding.agySessionId.trim();
			}

			let resumed = typeof run.resumed === "boolean" ? run.resumed : undefined;
			if (resumed === undefined && matchingBinding) {
				resumed = matchingBinding.resumeCount > 0;
			}

			if (!agySessionId && resumed === undefined) return null;

			const shortSid = agySessionId ? shortRunId(agySessionId) : "";
			let resumeCount = typeof run.resumeCount === "number" && Number.isInteger(run.resumeCount) && run.resumeCount > 0
				? run.resumeCount
				: (matchingBinding && matchingBinding.resumeCount > 0 ? matchingBinding.resumeCount : 1);

			let label;
			if (resumed === true) {
				label = shortSid
					? tr("sessionCardResumed", { n: resumeCount, id: shortSid })
					: tr("sessionBadgeResumed", { n: resumeCount });
			} else if (resumed === false) {
				label = shortSid
					? tr("sessionCardNew", { id: shortSid })
					: tr("sessionBadgeNew");
			} else {
				label = tr("sessionCardId", { id: shortSid });
			}

			const tooltipParts = [];
			if (agySessionId) tooltipParts.push(`AGY: ${agySessionId}`);
			if (dshSessionId) tooltipParts.push(`DSH: ${dshSessionId}`);

			return {
				label,
				title: tooltipParts.length > 0 ? tooltipParts.join(" · ") : label,
				className: resumed === true
					? "agy-run-session-chip agy-run-resume-chip"
					: "agy-run-session-chip",
			};
		}

		function statusLabel(status, stale, tr) {
			if (status === "running") return tr("statusRunning");
			if (status === "completed") return stale ? tr("statusCompletedStale") : tr("statusCompleted");
			if (status === "failed") return stale ? tr("statusFailedStale") : tr("statusFailed");
			if (stale) return tr("statusStale");
			return tr("statusStopped");
		}

		const QUOTA_GROUP_KEYS = {
			"gemini models": "quotaGroupGeminiModels",
			"claude and gpt models": "quotaGroupClaudeGptModels",
		};
		const QUOTA_BUCKET_ID_KEYS = {
			"gemini-weekly": "quotaBucketWeeklyRemaining",
			"3p-weekly": "quotaBucketWeeklyRemaining",
			"gemini-5h": "quotaBucketFiveHourRemaining",
			"3p-5h": "quotaBucketFiveHourRemaining",
		};
		const QUOTA_BUCKET_NAME_KEYS = {
			"weekly limit remaining": "quotaBucketWeeklyRemaining",
			"five hour limit remaining": "quotaBucketFiveHourRemaining",
		};

		function localizeQuotaGroupName(group, tr) {
			const raw = typeof group?.name === "string" ? group.name.trim() : "";
			if (!raw) return tr("quotaGroupDefault");
			const key = QUOTA_GROUP_KEYS[raw.toLowerCase()];
			return key ? tr(key) : raw;
		}

		function localizeQuotaBucketName(bucket, tr) {
			const rawId = typeof bucket?.id === "string" ? bucket.id.trim() : "";
			const rawName = typeof bucket?.name === "string" ? bucket.name.trim() : "";
			const key = (rawId && QUOTA_BUCKET_ID_KEYS[rawId.toLowerCase()])
				|| (rawName && QUOTA_BUCKET_NAME_KEYS[rawName.toLowerCase()]);
			if (key) return tr(key);
			return rawName || rawId || tr("quotaBucketDefault");
		}

		const THOUGHT_LEVEL_KEYS = {
			low: "thoughtOptLow",
			medium: "thoughtOptMedium",
			high: "thoughtOptHigh",
			xhigh: "thoughtOptXhigh",
		};

		function localizeThoughtLevel(value, options, tr) {
			const raw = typeof value === "string" ? value.trim() : "";
			if (!raw) return "";
			const key = THOUGHT_LEVEL_KEYS[raw.toLowerCase()];
			if (key) return tr(key);
			if (Array.isArray(options)) {
				const found = options.find((o) => o && o.value === raw);
				if (found && found.name) return found.name;
			}
			return raw;
		}

		function resolveModelDisplayName(modelId, settings) {
			const raw = typeof modelId === "string" ? modelId.trim() : "";
			if (!raw) return "";
			const models = settings?.options?.models;
			if (Array.isArray(models)) {
				const found = models.find((m) => m && m.value === raw);
				if (found && found.name) return found.name;
			}
			return raw;
		}

		const TOOL_KIND_KEYS = {
			read: "toolKindRead",
			edit: "toolKindEdit",
			execute: "toolKindExecute",
			search: "toolKindSearch",
			delete: "toolKindDelete",
			move: "toolKindMove",
			fetch: "toolKindFetch",
			think: "toolKindThink",
			switch_mode: "toolKindSwitchMode",
			other: "toolKindOther",
		};

		const TOOL_STATUS_KEYS = {
			pending: "toolStatusPending",
			in_progress: "toolStatusInProgress",
			completed: "toolStatusCompleted",
			failed: "toolStatusFailed",
			error: "toolStatusError",
			cancelled: "toolStatusCancelled",
			canceled: "toolStatusCancelled",
		};

		function localizeToolKind(kind, tr) {
			const raw = typeof kind === "string" ? kind.trim() : "";
			if (!raw) return "";
			const key = TOOL_KIND_KEYS[raw.toLowerCase()];
			return key ? tr(key) : raw;
		}

		function localizeToolStatus(status, tr) {
			const raw = typeof status === "string" ? status.trim() : "";
			if (!raw) return "";
			const key = TOOL_STATUS_KEYS[raw.toLowerCase()];
			return key ? tr(key) : raw;
		}

		function resolveSessionContextSnapshot(sessionRuns, binding, detail) {
			const boundAgyId = typeof binding?.agySessionId === "string" && binding.agySessionId.trim()
				? binding.agySessionId.trim()
				: "";

			let best = null;
			if (Array.isArray(sessionRuns)) {
				for (const run of sessionRuns) {
					if (!run || !run.contextUsage) continue;
					const cu = run.contextUsage;
					if (typeof cu.used !== "number" || !Number.isFinite(cu.used) || cu.used < 0) continue;
					const runAgyId = typeof run.agySessionId === "string" ? run.agySessionId.trim() : "";
					if (boundAgyId && runAgyId && runAgyId !== boundAgyId) continue;
					const candUpdatedAt = typeof cu.updatedAt === "number" && Number.isFinite(cu.updatedAt)
						? cu.updatedAt
						: (run.startedAt || 0);
					if (!best || candUpdatedAt >= (best.updatedAt || 0)) {
						best = {
							used: cu.used,
							size: typeof cu.size === "number" && Number.isFinite(cu.size) && cu.size > 0 ? cu.size : null,
							updatedAt: candUpdatedAt,
							runId: run.id,
							runTitle: resolveRunSummary(run) || run.title || run.promptPreview || "",
							agySessionId: runAgyId || boundAgyId,
						};
					}
				}
			}

			// If the currently viewed run detail belongs to this session's bound AGY session and has a fresher usage_update, prefer it.
			if (detail && detail.usage && typeof detail.usage.used === "number" && Number.isFinite(detail.usage.used) && detail.usage.used >= 0) {
				const detailAgyId = typeof detail.meta?.sessionId === "string" ? detail.meta.sessionId.trim() : "";
				const matchesSession = Array.isArray(sessionRuns) && sessionRuns.some((r) => r && r.id === detail.id);
				const matchesBound = !boundAgyId || !detailAgyId || detailAgyId === boundAgyId;
				if (matchesSession && matchesBound) {
					const detailUpdatedAt = typeof detail.usage.updatedAt === "number" && Number.isFinite(detail.usage.updatedAt)
						? detail.usage.updatedAt
						: (detail.meta?.endedAt || detail.meta?.startedAt || 0);
					if (!best || detail.id === best.runId || detailUpdatedAt > (best.updatedAt || 0)) {
						best = {
							used: detail.usage.used,
							size: typeof detail.usage.size === "number" && Number.isFinite(detail.usage.size) && detail.usage.size > 0
								? detail.usage.size
								: null,
							updatedAt: detailUpdatedAt,
							runId: detail.id,
							runTitle: detail.meta?.title || detail.prompt || "",
							agySessionId: detailAgyId || boundAgyId,
						};
					}
				}
			}

			return best;
		}

		function createRunsClientStore(ctx) {
			let state = {
				listStatus: "loading",
				listError: null,
				runs: [],
				bindings: {},
				activeDirectRuns: [],
				mountedSessionId: ctx.sidebarRight?.mounted?.getSnapshot?.() ?? null,
				quota: null,
				quotaLoading: false,
				settings: null,
				settingsStatus: "idle",
				settingsError: null,
				settingsSaving: false,
				settingsSaveError: null,
				settingsSavedAt: 0,
				autoOpen: true,
				lastListAt: 0,
				focusRun: null,
			};
			const listeners = new Set();
			const seenRunIds = new Set();
			const handledAutoOpenIds = new Set();
			const pendingAutoOpenIds = new Set();
			let initialized = false;
			let visiblePanels = 0;
			let quotaPromise = null;
			let listPromise = null;
			let settingsPromise = null;

			const emit = () => {
				for (const listener of [...listeners]) {
					try { listener(); } catch {}
				}
			};

			const setState = (patch) => {
				state = { ...state, ...patch };
				emit();
			};

			const tryFlushAutoOpen = () => {
				if (!state.autoOpen || pendingAutoOpenIds.size === 0) return;
				// Never steal focus while the user is typing or the page is hidden.
				if (typeof document !== "undefined") {
					if (document.visibilityState === "hidden") return;
					const focused = document.activeElement;
					if (focused && (focused.tagName === "INPUT" || focused.tagName === "TEXTAREA"
						|| focused.tagName === "SELECT" || focused.isContentEditable)) return;
				}
				// Narrow windows turn the right sidebar into a full-screen overlay; do not force it open.
				if (typeof window !== "undefined" && window.innerWidth < 768) return;
				const mountedSession = ctx.sidebarRight?.mounted?.getSnapshot?.();
				if (mountedSession === undefined) return;
				// Only switch an already-expanded right sidebar: never expand a collapsed column just to show a run.
				let expanded = true;
				try {
					if (typeof ctx.sidebarRight?.isExpanded === "function") expanded = ctx.sidebarRight.isExpanded();
				} catch {
					expanded = false;
				}
				if (!expanded) return;
				for (const id of [...pendingAutoOpenIds]) {
					const run = state.runs.find((item) => item.id === id);
					if (!run || run.status !== "running") {
						pendingAutoOpenIds.delete(id);
						handledAutoOpenIds.add(id);
						continue;
					}
					// Only auto-open the right sidebar for the DSH session currently on screen.
					if (typeof run.dshSessionId === "string" && run.dshSessionId && run.dshSessionId !== mountedSession) {
						continue;
					}
					try {
						ctx.sidebarRight.openTab(TAB_KIND);
						handledAutoOpenIds.add(id);
						pendingAutoOpenIds.delete(id);
						setState({
							focusRun: {
								id,
								dshSessionId: (typeof run.dshSessionId === "string" && run.dshSessionId) || mountedSession || null,
							},
						});
					} catch {
						// Mounted session surface may not be adopted yet; keep pending to retry on next poll.
					}
				}
			};

			const fetchQuota = async (force = false) => {
				if (quotaPromise !== null && !force) return quotaPromise;
				setState({ quotaLoading: true });
				const url = force ? "/api/agy-runs/quota?force=1" : "/api/agy-runs/quota";
				let current = null;
				current = (async () => {
					try {
						const res = await fetch(url, { cache: "no-store" });
						if (!res.ok) throw new Error(`HTTP ${res.status}`);
						const data = await res.json();
						setState({ quota: data, quotaLoading: false });
					} catch (err) {
						const prev = state.quota;
						setState({
							quotaLoading: false,
							quota: prev
								? { ...prev, ok: false, stale: true, error: err?.message || String(err) }
								: { fetchedAt: Date.now(), ok: false, error: err?.message || String(err), groups: [] },
						});
					} finally {
						if (quotaPromise === current) quotaPromise = null;
					}
				})();
				quotaPromise = current;
				return current;
			};

			const fetchSettings = async (force = false) => {
				if (settingsPromise !== null && !force) return settingsPromise;
				if (state.settings === null) setState({ settingsStatus: "loading", settingsError: null });
				let current = null;
				current = (async () => {
					try {
						const res = await fetch("/api/agy-runs/settings", { cache: "no-store" });
						if (!res.ok) throw new Error(`HTTP ${res.status}`);
						const data = await res.json();
						setState({
							settings: data,
							settingsStatus: "ready",
							settingsError: null,
						});
					} catch (err) {
						setState({
							settingsStatus: state.settings ? "ready" : "error",
							settingsError: err?.message || String(err),
						});
					} finally {
						if (settingsPromise === current) settingsPromise = null;
					}
				})();
				settingsPromise = current;
				return current;
			};

			const saveSettings = async (patch) => {
				setState({ settingsSaving: true, settingsSaveError: null });
				try {
					const res = await fetch("/api/agy-runs/settings", {
						method: "POST",
						headers: { "content-type": "application/json" },
						body: JSON.stringify(patch),
						cache: "no-store",
					});
					let data = null;
					try { data = await res.json(); } catch {}
					if (!res.ok) {
						throw new Error(data?.error || `HTTP ${res.status}`);
					}
					setState({
						settings: data,
						settingsStatus: "ready",
						settingsError: null,
						settingsSaving: false,
						settingsSaveError: null,
						settingsSavedAt: Date.now(),
					});
					return true;
				} catch (err) {
					setState({
						settingsSaving: false,
						settingsSaveError: err?.message || String(err),
					});
					return false;
				}
			};

			const fetchList = async () => {
				if (listPromise !== null) return listPromise;
				let current = null;
				current = (async () => {
					try {
						const res = await fetch("/api/agy-runs/list", { cache: "no-store" });
						if (!res.ok) throw new Error(`HTTP ${res.status}`);
						const data = await res.json();
						const runs = Array.isArray(data.runs) ? data.runs : [];
						const autoOpen = data.config?.autoOpen !== false;
						let discoveredNewRun = false;

						if (!initialized) {
							initialized = true;
							for (const run of runs) seenRunIds.add(run.id);
							if (data.quota === null && visiblePanels > 0) {
								void fetchQuota(false);
							}
							if (state.settings === null && visiblePanels > 0) {
								void fetchSettings(false);
							}
						} else {
							for (const run of runs) {
								if (!seenRunIds.has(run.id)) {
									seenRunIds.add(run.id);
									discoveredNewRun = true;
									if (autoOpen && run.status === "running" && !handledAutoOpenIds.has(run.id)) {
										pendingAutoOpenIds.add(run.id);
									}
								}
							}
							if (!autoOpen) {
								pendingAutoOpenIds.clear();
							}
						}

						const hasListQuota = data.quota !== undefined && data.quota !== null;
						const nextQuota = hasListQuota ? data.quota : state.quota;
						const nextBindings = data.bindings && typeof data.bindings === "object" && !Array.isArray(data.bindings)
							? data.bindings
							: state.bindings;
						const nextActiveDirect = Array.isArray(data.activeDirectRuns)
							? data.activeDirectRuns
							: state.activeDirectRuns;
						setState({
							listStatus: "ready",
							listError: null,
							runs,
							bindings: nextBindings,
							activeDirectRuns: nextActiveDirect,
							mountedSessionId: ctx.sidebarRight?.mounted?.getSnapshot?.() ?? state.mountedSessionId,
							autoOpen,
							quota: nextQuota,
							quotaLoading: hasListQuota && quotaPromise === null ? false : state.quotaLoading,
							lastListAt: Date.now(),
						});
						if (discoveredNewRun && visiblePanels > 0 && !state.settingsSaving) {
							void fetchSettings(true);
						}
						tryFlushAutoOpen();
					} catch (err) {
						setState({
							listStatus: "offline",
							listError: err?.message || String(err),
						});
					} finally {
						if (listPromise === current) listPromise = null;
					}
				})();
				listPromise = current;
				return current;
			};

			const setPanelVisible = (visible) => {
				visiblePanels += visible ? 1 : -1;
				if (visiblePanels < 0) visiblePanels = 0;
				if (visible) {
					void fetchList();
					if (state.quota === null) void fetchQuota(false);
					if (state.settings === null) void fetchSettings(false);
				}
			};

			const sendDirectMessage = async ({ dshSessionId, text }) => {
				const res = await fetch("/api/agy-runs/direct", {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify({ dshSessionId, text }),
				});
				let data = null;
				try {
					data = await res.json();
				} catch {}
				if (!res.ok) {
					throw new Error(data?.error || `HTTP ${res.status}`);
				}
				void fetchList();
				return data;
			};

			const cancelDirectRun = async ({ id, dshSessionId }) => {
				const res = await fetch("/api/agy-runs/cancel", {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify({ id, dshSessionId }),
				});
				let data = null;
				try {
					data = await res.json();
				} catch {}
				if (!res.ok) {
					throw new Error(data?.error || `HTTP ${res.status}`);
				}
				void fetchList();
				return data;
			};

			return {
				subscribe(listener) {
					listeners.add(listener);
					return () => listeners.delete(listener);
				},
				getSnapshot: () => state,
				fetchList,
				fetchQuota,
				fetchSettings,
				saveSettings,
				sendDirectMessage,
				cancelDirectRun,
				setPanelVisible,
				syncMountedSession: () => {
					const next = ctx.sidebarRight?.mounted?.getSnapshot?.() ?? null;
					if (next !== state.mountedSessionId) setState({ mountedSessionId: next });
				},
				tryFlushAutoOpen,
				clearFocusRun: (id) => {
					if (state.focusRun?.id === id) setState({ focusRun: null });
				},
				shouldPoll: () => state.autoOpen || visiblePanels > 0,
			};
		}

		function SendIcon() {
			return jsx("svg", {
				width: 14,
				height: 14,
				viewBox: "0 0 16 16",
				fill: "none",
				"aria-hidden": true,
				children: jsx("path", {
					d: "M8 13V3.2M8 3.2L4.2 7M8 3.2L11.8 7",
					stroke: "currentColor",
					strokeWidth: 1.75,
					strokeLinecap: "round",
					strokeLinejoin: "round",
				}),
			});
		}

		function StopIcon() {
			return jsx("svg", {
				width: 11,
				height: 11,
				viewBox: "0 0 12 12",
				fill: "currentColor",
				"aria-hidden": true,
				children: jsx("rect", {
					x: 2,
					y: 2,
					width: 8,
					height: 8,
					rx: 1.8,
				}),
			});
		}

		function DirectChatDock({
			currentSessionId,
			activeDirectRuns,
			onSend,
			onCancel,
			tr,
		}) {
			const draftsRef = react.useRef(new Map());
			const prevSessRef = react.useRef(currentSessionId);
			const [text, setText] = react.useState(() => (currentSessionId ? draftsRef.current.get(currentSessionId) || "" : ""));
			const [sending, setSending] = react.useState(false);
			const [cancelling, setCancelling] = react.useState(false);
			const [notice, setNotice] = react.useState("");
			const [errorMsg, setErrorMsg] = react.useState("");
			const composingRef = react.useRef(false);
			const textareaRef = react.useRef(null);

			// Preserve drafts independently per DSH session when switching sessions.
			react.useEffect(() => {
				if (prevSessRef.current === currentSessionId) return;
				if (prevSessRef.current) {
					draftsRef.current.set(prevSessRef.current, text);
				}
				prevSessRef.current = currentSessionId;
				const restored = currentSessionId ? draftsRef.current.get(currentSessionId) || "" : "";
				setText(restored);
				setErrorMsg("");
				setNotice("");
			}, [currentSessionId]);

			// Auto-size textarea up to ~4 lines.
			react.useEffect(() => {
				const el = textareaRef.current;
				if (!el) return;
				el.style.height = "auto";
				const next = Math.min(96, Math.max(22, el.scrollHeight));
				el.style.height = `${next}px`;
			}, [text]);

			const sessionDirectActive = Array.isArray(activeDirectRuns)
				? activeDirectRuns.filter((item) => item && item.dshSessionId === currentSessionId)
				: [];
			const canSend = Boolean(currentSessionId && text.trim() !== "" && !sending);

			const handleSend = async () => {
				if (!canSend) return;
				const payload = text.trim();
				setSending(true);
				setErrorMsg("");
				setNotice(tr("directSending"));
				try {
					const res = await onSend(payload);
					setText("");
					if (currentSessionId) draftsRef.current.delete(currentSessionId);
					setNotice(res?.queued ? tr("directQueued") : "");
				} catch (err) {
					setNotice("");
					setErrorMsg(`${tr("directSendFailed")}: ${err?.message || String(err)}`);
				} finally {
					setSending(false);
				}
			};

			const handleStop = async () => {
				if (!currentSessionId || cancelling || sessionDirectActive.length === 0) return;
				setCancelling(true);
				setErrorMsg("");
				try {
					await onCancel(sessionDirectActive[sessionDirectActive.length - 1]);
					setNotice("");
				} catch (err) {
					setErrorMsg(`${tr("directCancelFailed")}: ${err?.message || String(err)}`);
				} finally {
					setCancelling(false);
				}
			};

			const handleKeyDown = (e) => {
				if (e.key !== "Enter" || e.shiftKey) return;
				if (composingRef.current || e.nativeEvent?.isComposing || e.keyCode === 229) return;
				e.preventDefault();
				void handleSend();
			};

			return jsxs("div", {
				className: "agy-direct-dock",
				children: [
					errorMsg ? jsx("div", { className: "agy-error-box", style: { margin: 0 }, children: errorMsg }) : null,
					notice ? jsx("div", { className: "agy-direct-status", children: notice }) : null,
					jsxs("div", {
						className: "agy-direct-box",
						children: [
							jsx("textarea", {
								ref: textareaRef,
								className: "agy-direct-input",
								rows: 1,
								value: text,
								disabled: !currentSessionId || sending,
								placeholder: currentSessionId ? tr("directPlaceholder") : tr("directPlaceholderNoSession"),
								"aria-label": tr("directPlaceholder"),
								onCompositionStart: () => { composingRef.current = true; },
								onCompositionEnd: () => { composingRef.current = false; },
								onChange: (e) => {
									const next = e?.target?.value ?? "";
									setText(next);
									if (currentSessionId) draftsRef.current.set(currentSessionId, next);
									if (errorMsg) setErrorMsg("");
									if (notice) setNotice("");
								},
								onKeyDown: handleKeyDown,
							}),
							jsxs("div", {
								className: "agy-direct-actions",
								children: [
									sessionDirectActive.length > 0 ? jsx("button", {
										type: "button",
										className: "agy-direct-btn agy-direct-stop",
										disabled: cancelling,
										"aria-label": tr("directStop"),
										title: cancelling ? tr("directStopping") : tr("directStopTitle"),
										onClick: () => { void handleStop(); },
										children: jsx(StopIcon, {}),
									}) : null,
									jsx("button", {
										type: "button",
										className: "agy-direct-btn agy-direct-send",
										disabled: !canSend,
										"aria-label": tr("directSend"),
										title: tr("directSendTitle"),
										onClick: () => { void handleSend(); },
										children: jsx(SendIcon, {}),
									}),
								],
							}),
						],
					}),
				],
			});
		}

		function RefreshIcon({ spinning }) {
			return jsx("svg", {
				width: 14,
				height: 14,
				viewBox: "0 0 16 16",
				fill: "none",
				className: spinning ? "agy-spin" : undefined,
				"aria-hidden": true,
				children: jsx("path", {
					d: "M13.2 8a5.2 5.2 0 1 1-1.45-3.6M13.2 3v2.6h-2.6",
					stroke: "currentColor",
					strokeWidth: 1.45,
					strokeLinecap: "round",
					strokeLinejoin: "round",
				}),
			});
		}

		function ContextRing({ fraction, tone }) {
			const r = 6;
			const c = 2 * Math.PI * r;
			const clamped = Math.max(0, Math.min(1, Number(fraction) || 0));
			const dashOffset = c * (1 - clamped);
			return jsxs("svg", {
				width: 16,
				height: 16,
				viewBox: "0 0 16 16",
				fill: "none",
				className: `agy-ctx-ring agy-tone-${tone}`,
				"aria-hidden": true,
				children: [
					jsx("circle", {
						cx: 8,
						cy: 8,
						r,
						strokeWidth: 2.1,
						className: "agy-ctx-ring-track",
					}),
					jsx("circle", {
						cx: 8,
						cy: 8,
						r,
						strokeWidth: 2.1,
						strokeLinecap: "round",
						strokeDasharray: `${c.toFixed(2)}`,
						strokeDashoffset: `${dashOffset.toFixed(2)}`,
						transform: "rotate(-90 8 8)",
						className: "agy-ctx-ring-fill",
					}),
				],
			});
		}

		function classifyModelQuotaFamily(modelId, settings) {
			const raw = typeof modelId === "string" ? modelId.trim() : "";
			const displayName = raw ? resolveModelDisplayName(raw, settings) : "";
			const combined = `${raw} ${displayName}`.toLowerCase();
			if (!combined.trim()) return "gemini";
			if (/\b(?:claude|gpt|openai|o[134])\b|claude-|gpt-/.test(combined)) return "3p";
			if (/gemini|orchestrator|neon|carbon|helium|hydrogen|argon/.test(combined)) return "gemini";
			return null;
		}

		function matchesQuotaGroupFamily(group, buckets, family) {
			if (!family) return true;
			const name = String(group?.name || "").toLowerCase();
			const bucketIds = (Array.isArray(buckets) ? buckets : []).map((b) => String(b?.id || "").toLowerCase());
			if (family === "3p") {
				return /claude|gpt|3p/.test(name) || bucketIds.some((id) => id.startsWith("3p-") || /claude|gpt/.test(id));
			}
			if (family === "gemini") {
				return name.includes("gemini") || bucketIds.some((id) => id.startsWith("gemini-"));
			}
			return true;
		}

		function QuotaBand({ quota, loading, settings, fallbackModel, tr }) {
			const groups = Array.isArray(quota?.groups) ? quota.groups : [];
			const allNonEmptyGroups = [];
			for (let gi = 0; gi < groups.length; gi += 1) {
				const group = groups[gi];
				const buckets = Array.isArray(group?.buckets) ? group.buckets : [];
				if (buckets.length === 0) continue;
				allNonEmptyGroups.push({ group, buckets, gi });
			}

			const effectiveModelId = (typeof settings?.model === "string" && settings.model.trim() !== "")
				? settings.model.trim()
				: ((typeof settings?.defaults?.model === "string" && settings.defaults.model.trim() !== "")
					? settings.defaults.model.trim()
					: (typeof fallbackModel === "string" ? fallbackModel.trim() : ""));
			const targetFamily = classifyModelQuotaFamily(effectiveModelId, settings);
			const matchedGroups = targetFamily
				? allNonEmptyGroups.filter(({ group, buckets }) => matchesQuotaGroupFamily(group, buckets, targetFamily))
				: allNonEmptyGroups;
			const nonEmptyGroups = matchedGroups.length > 0 ? matchedGroups : allNonEmptyGroups;

			const flatBuckets = [];
			for (const { group, buckets, gi } of nonEmptyGroups) {
				for (let bi = 0; bi < buckets.length; bi += 1) {
					flatBuckets.push({ group, bucket: buckets[bi], key: buckets[bi]?.id || `${gi}-${bi}` });
				}
			}

			const updatedStr = quota?.fetchedAt ? formatClockTime(quota.fetchedAt) : "";
			const allSingleBucketGroups = nonEmptyGroups.length > 0
				&& nonEmptyGroups.every((entry) => entry.buckets.length === 1);

			const renderTile = (group, bucket, key, showGroupHeader) => {
				const frac = typeof bucket?.remaining_fraction === "number" ? bucket.remaining_fraction : 0;
				const tone = quotaToneClass(frac);
				const pctText = formatPercent(frac);
				const bucketLabel = localizeQuotaBucketName(bucket, tr);
				const resetText = bucket?.reset_time ? formatResetTime(bucket.reset_time) : "";
				const groupTitle = localizeQuotaGroupName(group, tr);
				const groupTooltip = [group?.name, group?.description].filter(Boolean).join(" — ");
				const tileTooltip = [
					group?.name && bucket?.name ? `${group.name} — ${bucket.name}` : (bucket?.name || group?.name || ""),
					bucket?.id ? `(${bucket.id})` : "",
					bucket?.description || group?.description || "",
					resetText ? tr("quotaResetAt", { time: resetText }) : "",
				].filter(Boolean).join(" ");

				return jsxs("div", {
					className: "agy-quota-tile",
					title: tileTooltip || undefined,
					children: [
						showGroupHeader ? jsx("div", {
							className: "agy-quota-group-title",
							title: groupTooltip || undefined,
							children: groupTitle,
						}) : null,
						jsxs("div", {
							className: "agy-quota-tile-head",
							children: [
								jsx("span", {
									className: "agy-quota-name",
									title: bucket?.name || bucket?.id || undefined,
									children: bucketLabel,
								}),
								jsx("span", {
									className: `agy-quota-pct agy-tone-${tone}`,
									children: pctText,
								}),
							],
						}),
						jsx("div", {
							className: "agy-bar",
							children: jsx("div", {
								className: `agy-bar-fill agy-fill-${tone}`,
								style: { width: `${Math.max(0, Math.min(100, frac * 100))}%` },
							}),
						}),
						resetText ? jsx("div", {
							className: "agy-quota-tile-reset",
							title: tr("quotaResetAt", { time: resetText }),
							children: tr("quotaResetAt", { time: resetText }),
						}) : null,
					],
				}, key);
			};

			return jsxs("div", {
				className: "agy-overview-band agy-quota-band",
				"aria-label": tr("quotaTitle"),
				children: [
					flatBuckets.length > 0 ? (
						allSingleBucketGroups
							? jsxs("div", {
								className: "agy-quota-group",
								children: [
									updatedStr ? jsxs("div", {
										className: "agy-quota-group-head",
										children: [
											jsx("span", { className: "agy-head-title", children: tr("quotaTitle") }),
											jsx("span", {
												className: "agy-quota-updated",
												title: tr("quotaUpdated", { time: updatedStr }),
												children: tr("quotaUpdated", { time: updatedStr }),
											}),
										],
									}) : null,
									jsx("div", {
										className: "agy-quota-grid",
										children: flatBuckets.map((entry) => renderTile(entry.group, entry.bucket, entry.key, true)),
									}),
								],
							})
							: jsx("div", {
								className: "agy-quota-groups",
								children: nonEmptyGroups.map(({ group, buckets, gi }, idx) => {
									const groupTitle = localizeQuotaGroupName(group, tr);
									const groupTooltip = [group?.name, group?.description].filter(Boolean).join(" — ");
									return jsxs("div", {
										className: "agy-quota-group",
										children: [
											jsxs("div", {
												className: "agy-quota-group-head",
												children: [
													jsx("div", {
														className: "agy-quota-group-title",
														title: groupTooltip || undefined,
														children: groupTitle,
													}),
													idx === 0 && updatedStr ? jsx("span", {
														className: "agy-quota-updated",
														title: tr("quotaUpdated", { time: updatedStr }),
														children: tr("quotaUpdated", { time: updatedStr }),
													}) : null,
												],
											}),
											jsx("div", {
												className: "agy-quota-grid",
												children: buckets.map((bucket, bi) => renderTile(
													group,
													bucket,
													bucket?.id || `${gi}-${bi}`,
													false,
												)),
											}),
										],
									}, group?.name || gi);
								}),
							})
					) : null,
					quota && quota.ok === false ? jsx("div", {
						className: "agy-warn-box",
						children: flatBuckets.length > 0
							? `${tr("quotaStaleHint")}${quota.error ? `: ${quota.error}` : ""}`
							: `${tr("quotaUnavailable")}${quota.error ? `: ${quota.error}` : ""}`,
					}) : null,
					quota === null ? jsxs("div", {
						className: "agy-quota-group-head",
						children: [
							jsx("span", { className: "agy-head-title", children: tr("quotaTitle") }),
							jsx("span", { className: "agy-muted", children: loading ? tr("quotaLoading") : tr("quotaUnavailable") }),
						],
					}) : flatBuckets.length === 0 && quota.ok !== false ? jsxs("div", {
						className: "agy-quota-group-head",
						children: [
							jsx("span", { className: "agy-head-title", children: tr("quotaTitle") }),
							jsx("span", { className: "agy-muted", children: tr("quotaUnavailable") }),
						],
					}) : null,
				],
			});
		}

		function formatBytesCompact(bytes, tr, showDecimal = false) {
			if (bytes === 0) return tr("rawLogBudgetUnlimited");
			const n = Number(bytes);
			if (!Number.isFinite(n) || n < 0) return "—";
			if (n < 1024) return `${Math.round(n)} B`;
			if (n < 1024 * 1024) return `${(n / 1024).toFixed(showDecimal ? 1 : 0)} KB`;
			if (n < 1024 * 1024 * 1024) {
				const mb = n / (1024 * 1024);
				const decimals = showDecimal ? 1 : (Math.abs(mb - Math.round(mb)) < 0.05 ? 0 : 1);
				return `${mb.toFixed(decimals)} MB`;
			}
			const gb = n / (1024 * 1024 * 1024);
			const decimals = showDecimal ? 2 : (Math.abs(gb - Math.round(gb)) < 0.05 ? 0 : 1);
			return `${gb.toFixed(decimals)} GB`;
		}

		const FALLBACK_MAX_RUNS_BYTES_OPTIONS = [
			{ value: 50 * 1024 * 1024, label: "50 MB" },
			{ value: 100 * 1024 * 1024, label: "100 MB" },
			{ value: 200 * 1024 * 1024, label: "200 MB" },
			{ value: 500 * 1024 * 1024, label: "500 MB" },
			{ value: 1024 * 1024 * 1024, label: "1 GB" },
			{ value: 2 * 1024 * 1024 * 1024, label: "2 GB" },
			{ value: 0, label: "Unlimited" },
		];

		function RawLogBudgetControl({ settings, saving, onSave, tr }) {
			const presets = Array.isArray(settings?.options?.maxRunsBytes) && settings.options.maxRunsBytes.length > 0
				? settings.options.maxRunsBytes
				: FALLBACK_MAX_RUNS_BYTES_OPTIONS;
			const savedVal = typeof settings?.maxRunsBytes === "number" && Number.isFinite(settings.maxRunsBytes)
				? String(settings.maxRunsBytes)
				: "";
			const defaultBytes = typeof settings?.defaults?.maxRunsBytes === "number" && Number.isFinite(settings.defaults.maxRunsBytes)
				? settings.defaults.maxRunsBytes
				: 200 * 1024 * 1024;
			const effectiveBytes = typeof settings?.effectiveMaxRunsBytes === "number" && Number.isFinite(settings.effectiveMaxRunsBytes)
				? settings.effectiveMaxRunsBytes
				: (savedVal !== "" ? Number(savedVal) : defaultBytes);
			const usedBytes = typeof settings?.runsUsageBytes === "number" && Number.isFinite(settings.runsUsageBytes)
				? settings.runsUsageBytes
				: null;
			const hasCustom = savedVal !== "" && !presets.some((opt) => String(opt.value) === savedVal);
			const defaultLabel = tr("optionDefaultNamed", { name: formatBytesCompact(defaultBytes, tr, false) });
			const tooltip = tr("rawLogBudgetTooltip", {
				used: usedBytes !== null ? formatBytesCompact(usedBytes, tr, true) : "—",
				limit: formatBytesCompact(effectiveBytes, tr, false),
			});

			return jsxs("label", {
				className: "agy-budget-pill",
				title: tooltip,
				children: [
					jsx("span", { className: "agy-budget-label", children: tr("rawLogBudgetLabel") }),
					jsxs("select", {
						className: "agy-budget-select",
						"aria-label": tr("rawLogBudgetLabel"),
						value: savedVal,
						disabled: Boolean(saving),
						onChange: (e) => {
							const raw = e?.target?.value ?? "";
							void onSave({ maxRunsBytes: raw === "" ? null : Number(raw) });
						},
						children: [
							jsx("option", { value: "", children: defaultLabel }),
							presets.map((opt) => jsx("option", {
								value: String(opt.value),
								children: opt.value === 0 ? tr("rawLogBudgetUnlimited") : (opt.label || formatBytesCompact(opt.value, tr, false)),
							}, String(opt.value))),
							hasCustom ? jsx("option", {
								value: savedVal,
								children: formatBytesCompact(Number(savedVal), tr, false),
							}, `custom:${savedVal}`) : null,
						],
					}),
				],
			});
		}

		function ControlsBand({
			settings,
			status,
			loadError,
			saving,
			saveError,
			savedAt,
			onSave,
			onRetryLoad,
			quotaLoading,
			quotaUpdatedAt,
			onRefreshQuota,
			tr,
		}) {
			const [lastFailedPatch, setLastFailedPatch] = react.useState(null);

			const modelOptions = Array.isArray(settings?.options?.models) ? settings.options.models : [];
			const thoughtOptions = Array.isArray(settings?.options?.thoughtLevels) ? settings.options.thoughtLevels : [];
			const selectedModel = typeof settings?.model === "string" && settings.model ? settings.model : "";
			const selectedThought = typeof settings?.thoughtLevel === "string" && settings.thoughtLevel ? settings.thoughtLevel : "";

			const defaultModelId = settings?.defaults?.model || null;
			const defaultThoughtId = settings?.defaults?.thoughtLevel || null;
			const defaultModelLabel = defaultModelId
				? tr("optionDefaultNamed", { name: resolveModelDisplayName(defaultModelId, settings) })
				: tr("optionDefault");
			const defaultThoughtLabel = defaultThoughtId
				? tr("optionDefaultNamed", { name: localizeThoughtLevel(defaultThoughtId, thoughtOptions, tr) })
				: tr("optionDefault");

			const hasCustomModelOption = selectedModel !== "" && !modelOptions.some((o) => o && o.value === selectedModel);
			const hasCustomThoughtOption = selectedThought !== "" && !thoughtOptions.some((o) => o && o.value === selectedThought);

			const handlePatch = async (patch) => {
				const ok = await onSave(patch);
				if (!ok) setLastFailedPatch(patch);
				else setLastFailedPatch(null);
			};

			const updatedStr = quotaUpdatedAt ? formatClockTime(quotaUpdatedAt) : "";
			const refreshTooltip = updatedStr
				? `${tr("quotaTitle")} · ${tr("quotaRefresh")} (${tr("quotaUpdated", { time: updatedStr })})`
				: `${tr("quotaTitle")} · ${tr("quotaRefresh")}`;
			const showSettingsFoot = Boolean(saving || (!settings && status === "loading"));

			if (status === "error" && !settings) {
				return jsxs("div", {
					className: "agy-overview-band agy-settings-card",
					title: tr("settingsHintNextRun"),
					children: [
						jsxs("div", {
							className: "agy-controls-bar",
							children: [
								jsxs("div", {
									className: "agy-error-box",
									style: { flex: 1, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 },
									children: [
										jsx("span", { children: `${tr("settingsLoadFailed")}${loadError ? `: ${loadError}` : ""}` }),
										jsx("button", {
											type: "button",
											className: "agy-btn agy-btn-xs",
											onClick: onRetryLoad,
											children: tr("retry"),
										}),
									],
								}),
								jsx("button", {
									type: "button",
									className: "agy-icon-btn",
									"aria-label": tr("quotaRefresh"),
									title: refreshTooltip,
									disabled: quotaLoading,
									onClick: onRefreshQuota,
									children: jsx(RefreshIcon, { spinning: quotaLoading }),
								}),
							],
						}),
					],
				});
			}

			return jsxs("div", {
				className: "agy-overview-band agy-settings-card",
				title: tr("settingsHintNextRun"),
				children: [
					jsxs("div", {
						className: "agy-controls-bar",
						children: [
							jsxs("label", {
								className: "agy-select-pill agy-select-pill-model",
								children: [
									jsx("span", { className: "agy-field-label", children: tr("modelLabel") }),
									jsxs("select", {
										className: "agy-select",
										"aria-label": tr("modelLabel"),
										value: selectedModel,
										disabled: saving || (!settings && status === "loading"),
										onChange: (e) => {
											const val = e?.target?.value ?? "";
											void handlePatch({ model: val === "" ? null : val });
										},
										children: [
											jsx("option", { value: "", children: defaultModelLabel }),
											modelOptions.map((opt) => jsx("option", {
												value: opt.value,
												children: opt.name || opt.value,
											}, opt.value)),
											hasCustomModelOption ? jsx("option", {
												value: selectedModel,
												children: selectedModel,
											}, `custom:${selectedModel}`) : null,
										],
									}),
								],
							}),
							jsxs("label", {
								className: "agy-select-pill agy-select-pill-thought",
								children: [
									jsx("span", { className: "agy-field-label", children: tr("thoughtLevelShort") }),
									jsxs("select", {
										className: "agy-select",
										"aria-label": tr("thoughtLevelLabel"),
										value: selectedThought,
										disabled: saving || (!settings && status === "loading"),
										onChange: (e) => {
											const val = e?.target?.value ?? "";
											void handlePatch({ thoughtLevel: val === "" ? null : val });
										},
										children: [
											jsx("option", { value: "", children: defaultThoughtLabel }),
											thoughtOptions.map((opt) => jsx("option", {
												value: opt.value,
												children: localizeThoughtLevel(opt.value, thoughtOptions, tr),
											}, opt.value)),
											hasCustomThoughtOption ? jsx("option", {
												value: selectedThought,
												children: localizeThoughtLevel(selectedThought, thoughtOptions, tr),
											}, `custom:${selectedThought}`) : null,
										],
									}),
								],
							}),
							jsx("button", {
								type: "button",
								className: "agy-icon-btn",
								"aria-label": quotaLoading ? tr("quotaRefreshing") : tr("quotaRefresh"),
								title: refreshTooltip,
								disabled: quotaLoading,
								onClick: onRefreshQuota,
								children: jsx(RefreshIcon, { spinning: quotaLoading }),
							}),
						],
					}),
					saveError ? jsxs("div", {
						className: "agy-error-box",
						style: { marginTop: 6, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 },
						children: [
							jsx("span", { children: `${tr("settingsSaveFailed")}: ${saveError}` }),
							lastFailedPatch ? jsx("button", {
								type: "button",
								className: "agy-btn agy-btn-xs",
								disabled: saving,
								onClick: () => { void handlePatch(lastFailedPatch); },
								children: tr("retry"),
							}) : null,
						],
					}) : showSettingsFoot ? jsxs("div", {
						className: "agy-settings-foot",
						children: [
							saving
								? jsx("span", { className: "agy-tone-run", children: tr("settingsSaving") })
								: jsx("span", { className: "agy-muted", children: tr("settingsLoading") }),
						],
					}) : null,
				],
			});
		}

		function buildToolPresentation(item, tr) {
			const kindLabel = item.toolKind ? localizeToolKind(item.toolKind, tr) : "";
			const fnName = typeof item.name === "string" ? item.name.trim() : "";
			const rawTitle = typeof item.title === "string" ? item.title.trim() : "";
			const locs = Array.isArray(item.locations) ? item.locations : [];

			const actionLabel = kindLabel || fnName || tr("toolActionFallback");
			const showFnSubtle = Boolean(kindLabel && fnName && fnName.toLowerCase() !== String(item.toolKind || "").toLowerCase());

			// Avoid duplicating a single file location when agy sets title to "File <same path>".
			let subjectText = rawTitle;
			if (subjectText && locs.length === 1 && typeof locs[0]?.path === "string" && locs[0].path.trim() !== "") {
				const stripped = subjectText.replace(/^File\s+/i, "");
				const normTitle = normalizeDisplayPath(stripped).toLowerCase();
				const normLoc = normalizeDisplayPath(locs[0].path).toLowerCase();
				if (normTitle === normLoc || normLoc.endsWith(`/${normTitle}`)) {
					subjectText = "";
				}
			}
			if (!subjectText && locs.length === 0 && !kindLabel && !fnName) {
				subjectText = item.toolCallId || "";
			}

			const isCodeLike = item.toolKind === "execute" || (subjectText && subjectText.includes("\n"));
			const isLongSubject = subjectText.length > 160 || (subjectText.match(/\n/g) || []).length >= 3;

			return {
				actionLabel,
				fnName,
				showFnSubtle,
				subjectText,
				locs,
				isCodeLike,
				isLongSubject,
			};
		}

		function ToolTimelineItem({ item, expanded, onToggle, tr }) {
			const hasPayloadDetails = item.rawInput !== undefined
				|| item.rawOutput !== undefined
				|| (typeof item.contentText === "string" && item.contentText !== "");
			const statusCls = item.status === "completed"
				? "completed"
				: item.status === "failed" || item.status === "error"
					? "failed"
					: item.status === "cancelled" || item.status === "canceled"
						? "stopped"
						: "running";

			const pres = buildToolPresentation(item, tr);
			const canToggle = hasPayloadDetails || pres.isLongSubject;

			return jsxs("div", {
				className: "agy-tl-entry",
				children: [
					jsx("span", { className: `agy-tl-node agy-dot-${statusCls}`, "aria-hidden": true }),
					jsxs("div", {
						className: "agy-tl-tool",
						children: [
							jsxs("div", {
								className: "agy-tool-head",
								children: [
									jsxs("div", {
										className: "agy-tool-head-left",
										children: [
											jsx(ToolKindIcon, { kind: item.toolKind }),
											jsx("span", {
												className: "agy-tool-kind-label",
												title: item.toolKind || pres.actionLabel,
												children: pres.actionLabel,
											}),
											pres.showFnSubtle ? jsx("span", {
												className: "agy-tool-fn-name",
												title: pres.fnName,
												children: pres.fnName,
											}) : null,
										],
									}),
									jsxs("div", {
										className: "agy-tool-head-right",
										children: [
											item.status ? jsx("span", {
												className: `agy-pill agy-pill-${statusCls}`,
												title: item.status,
												children: localizeToolStatus(item.status, tr),
											}) : null,
											canToggle ? jsx("button", {
												type: "button",
												className: "agy-btn agy-btn-xs",
												onClick: onToggle,
												children: expanded ? tr("showLess") : tr("showMore"),
											}) : null,
										],
									}),
								],
							}),
							pres.subjectText ? jsx("div", {
								className: [
									"agy-tool-subject",
									pres.isCodeLike ? "agy-tool-subject-code" : "",
									!expanded && pres.isLongSubject ? "agy-tool-subject-clamped" : "",
								].filter(Boolean).join(" "),
								title: pres.isLongSubject && !expanded ? pres.subjectText.slice(0, 300) : undefined,
								children: pres.subjectText,
							}) : null,
							pres.locs.length > 0 ? jsx("div", {
								className: "agy-tool-locs",
								children: pres.locs.map((loc, idx) => {
									if (!loc || typeof loc.path !== "string" || !loc.path) {
										return jsx("span", { className: "agy-loc-chip", children: safeJsonPretty(loc) }, idx);
									}
									const parts = splitShortPath(loc.path);
									const lineSuffix = loc.line ? `:${loc.line}` : "";
									return jsxs("span", {
										className: "agy-loc-chip",
										title: `${parts.full}${lineSuffix}`,
										children: [
											parts.dir ? jsx("span", { className: "agy-loc-dir", children: parts.dir }) : null,
											jsx("span", { className: "agy-loc-file", children: `${parts.file}${lineSuffix}` }),
										],
									}, idx);
								}),
							}) : null,
							expanded && hasPayloadDetails ? jsxs("div", {
								className: "agy-tool-details",
								children: [
									item.rawInput !== undefined ? jsxs("div", {
										children: [
											jsx("div", { className: "agy-muted", children: tr("toolInput") }),
											jsx("pre", { className: "agy-pre", children: safeJsonPretty(item.rawInput) }),
										],
									}) : null,
									item.rawOutput !== undefined ? jsxs("div", {
										children: [
											jsx("div", { className: "agy-muted", children: tr("toolOutput") }),
											jsx("pre", { className: "agy-pre", children: safeJsonPretty(item.rawOutput) }),
										],
									}) : null,
									item.contentText ? jsxs("div", {
										children: [
											jsx("div", { className: "agy-muted", children: tr("toolContent") }),
											jsx("pre", { className: "agy-pre", children: item.contentText }),
										],
									}) : null,
								],
							}) : null,
						],
					}),
				],
			});
		}

		function PlanTimelineCard({ item, tr }) {
			const entries = item.entries;
			const isStructured = Array.isArray(entries)
				&& entries.length > 0
				&& entries.every((e) => e && typeof e === "object" && (typeof e.content === "string" || typeof e.title === "string"));

			const planStatusInfo = (rawStatus) => {
				const s = String(rawStatus || "").toLowerCase();
				if (s === "completed" || s === "done") return { cls: "completed", text: tr("planStatusCompleted") };
				if (s === "in_progress" || s === "running") return { cls: "running", text: tr("planStatusInProgress") };
				return { cls: "stopped", text: tr("planStatusPending") };
			};

			return jsxs("div", {
				className: "agy-tl-entry",
				children: [
					jsx("span", { className: "agy-tl-node agy-dot-running", "aria-hidden": true }),
					jsxs("div", {
						className: "agy-tl-tool",
						children: [
							jsx("div", { className: "agy-section-label", style: { marginBottom: 0 }, children: tr("planLabel") }),
							isStructured
								? jsx("div", {
									className: "agy-plan-list",
									children: entries.map((entry, idx) => {
										const st = planStatusInfo(entry.status);
										return jsxs("div", {
											className: "agy-plan-row",
											children: [
												jsx("span", { className: `agy-pill agy-pill-${st.cls}`, children: st.text }),
												jsx("span", { style: { flex: 1, minWidth: 0, overflowWrap: "anywhere" }, children: entry.content || entry.title }),
											],
										}, idx);
									}),
								})
								: jsx("pre", { className: "agy-pre", children: safeJsonPretty(entries) }),
						],
					}),
				],
			});
		}

		function buildMarkdownLabels(tr) {
			return {
				code: {
					copyLabel: tr("mdCopy"),
					copiedLabel: tr("mdCopied"),
					toolbarLabels: {
						codeLabel: tr("mdCodeBlock"),
						wrapLabel: tr("mdWrap"),
						unwrapLabel: tr("mdUnwrap"),
					},
				},
				footnotes: tr("mdFootnotes"),
			};
		}

		class MarkdownErrorBoundary extends react.Component {
			constructor(props) {
				super(props);
				this.state = { hasError: false };
			}
			static getDerivedStateFromError() {
				return { hasError: true };
			}
			componentDidUpdate(prevProps) {
				if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
					this.setState({ hasError: false });
				}
			}
			render() {
				if (this.state.hasError) {
					return this.props.fallback;
				}
				return this.props.children;
			}
		}

		function PartnerMarkdown({ text, streaming, clamped, labels }) {
			const plainFallback = jsx("div", {
				className: clamped ? "agy-tl-msg-body agy-tl-msg-body-clamped" : "agy-tl-msg-body",
				children: text,
			});
			const HostMarkdownText = getHostMarkdownText();
			if (!HostMarkdownText) {
				return plainFallback;
			}
			return jsx(MarkdownErrorBoundary, {
				resetKey: text,
				fallback: plainFallback,
				children: jsx("div", {
					className: clamped ? "agy-tl-msg-md agy-tl-msg-md-clamped" : "agy-tl-msg-md",
					children: jsx(HostMarkdownText, {
						text,
						streaming: Boolean(streaming),
						labels,
						variant: "body",
						omitHtml: true,
					}),
				}),
			});
		}

		function TimelineItem({ item, expandedMap, onToggle, tr, streaming, markdownLabels }) {
			if (!item || typeof item !== "object") return null;
			if (item.kind === "thought") {
				const key = `thought:${item.ts}:${item.id || ""}`;
				const isOpen = Boolean(expandedMap[key]);
				const text = item.text || "";
				const preview = text.replace(/\s+/g, " ").trim().slice(0, 120);
				return jsxs("div", {
					className: "agy-tl-entry",
					children: [
						jsx("span", { className: "agy-tl-node agy-dot-neutral", "aria-hidden": true }),
						jsxs("div", {
							className: "agy-tl-thought",
							children: [
								jsxs("button", {
									type: "button",
									className: "agy-tl-toggle",
									onClick: () => onToggle(key),
									children: [
										jsx("span", { style: { fontWeight: 500 }, children: `${tr("thoughtLabel")} (${text.length})` }),
										jsx("span", { className: "agy-muted", children: isOpen ? tr("showLess") : tr("showMore") }),
									],
								}),
								!isOpen && preview ? jsx("div", { className: "agy-thought-preview", children: preview }) : null,
								isOpen ? jsx("pre", { className: "agy-pre", children: text }) : null,
							],
						}),
					],
				});
			}
			if (item.kind === "message") {
				const key = `msg:${item.ts}:${item.id || ""}`;
				const text = item.text || "";
				const isLong = text.length > 360 || (text.match(/\n/g) || []).length >= 8;
				const isOpen = Boolean(expandedMap[key]);
				return jsxs("div", {
					className: "agy-tl-entry",
					children: [
						jsx("span", { className: "agy-tl-node agy-dot-running", "aria-hidden": true }),
						jsxs("div", {
							className: "agy-tl-msg",
							children: [
								jsxs("div", {
									className: "agy-tl-msg-head",
									children: [
										jsx("div", { className: "agy-section-label", style: { marginBottom: 0 }, children: tr("messageLabel") }),
										isLong ? jsx("button", {
											type: "button",
											className: "agy-btn agy-btn-xs",
											onClick: () => onToggle(key),
											children: isOpen ? tr("showLess") : tr("showMore"),
										}) : null,
									],
								}),
								jsx(PartnerMarkdown, {
									text,
									streaming,
									clamped: isLong && !isOpen,
									labels: markdownLabels,
								}),
							],
						}),
					],
				});
			}
			if (item.kind === "tool_call") {
				const key = `tool:${item.toolCallId}`;
				return jsx(ToolTimelineItem, {
					item,
					expanded: Boolean(expandedMap[key]),
					onToggle: () => onToggle(key),
					tr,
				});
			}
			if (item.kind === "plan") {
				return jsx(PlanTimelineCard, { item, tr });
			}
			if (item.kind === "permission") {
				const key = `perm:${item.ts}`;
				const isOpen = Boolean(expandedMap[key]);
				const body = safeJsonPretty(item.request);
				const isLong = body.length > 180;
				return jsxs("div", {
					className: "agy-tl-entry",
					children: [
						jsx("span", { className: "agy-tl-node agy-dot-stopped", "aria-hidden": true }),
						jsxs("div", {
							className: "agy-tl-tool",
							children: [
								jsxs("div", {
									className: "agy-tool-head",
									children: [
										jsx("div", { className: "agy-section-label", style: { marginBottom: 0 }, children: tr("permissionLabel") }),
										isLong ? jsx("button", {
											type: "button",
											className: "agy-btn agy-btn-xs",
											onClick: () => onToggle(key),
											children: isOpen ? tr("showLess") : tr("showMore"),
										}) : null,
									],
								}),
								!isLong || isOpen ? jsx("pre", { className: "agy-pre", children: body }) : null,
							],
						}),
					],
				});
			}
			if (item.kind === "mode") {
				return jsxs("div", {
					className: "agy-tl-entry",
					children: [
						jsx("span", { className: "agy-tl-node agy-dot-neutral", "aria-hidden": true }),
						jsx("div", {
							className: "agy-muted",
							style: { padding: "3px 0" },
							children: `${tr("modeLabel")}: ${item.mode || ""}`,
						}),
					],
				});
			}
			const otherKey = `other:${item.ts}:${item.sessionUpdate || ""}`;
			const otherOpen = Boolean(expandedMap[otherKey]);
			const otherText = safeJsonPretty(item.data);
			const otherLong = otherText.length > 180;
			return jsxs("div", {
				className: "agy-tl-entry",
				children: [
					jsx("span", { className: "agy-tl-node agy-dot-neutral", "aria-hidden": true }),
					jsxs("div", {
						className: "agy-tl-tool",
						children: [
							jsxs("div", {
								className: "agy-tool-head",
								children: [
									jsx("div", { className: "agy-section-label", style: { marginBottom: 0 }, children: `${tr("otherLabel")}: ${item.sessionUpdate || "unknown"}` }),
									otherLong ? jsx("button", {
										type: "button",
										className: "agy-btn agy-btn-xs",
										onClick: () => onToggle(otherKey),
										children: otherOpen ? tr("showLess") : tr("showMore"),
									}) : null,
								],
							}),
							!otherLong || otherOpen ? jsx("pre", { className: "agy-pre", children: otherText }) : null,
						],
					}),
				],
			});
		}

		function hasTokenMetrics(obj) {
			if (!obj || typeof obj !== "object") return false;
			return typeof obj.totalTokens === "number"
				|| typeof obj.inputTokens === "number"
				|| typeof obj.outputTokens === "number"
				|| typeof obj.cachedReadTokens === "number"
				|| typeof obj.thoughtTokens === "number";
		}

		function ContextBand({ contextSnap, tr }) {
			if (!contextSnap || typeof contextSnap.used !== "number" || !Number.isFinite(contextSnap.used) || contextSnap.used < 0) {
				return null;
			}
			const hasSize = typeof contextSnap.size === "number" && Number.isFinite(contextSnap.size) && contextSnap.size > 0;
			const frac = hasSize ? Math.max(0, Math.min(1, contextSnap.used / contextSnap.size)) : 0;
			const tone = hasSize ? contextToneClass(frac) : "ok";
			const pctText = hasSize ? formatContextPercent(contextSnap.used, contextSnap.size) : "";
			const amountText = hasSize
				? tr("contextUsedOf", {
					used: formatTokenCount(contextSnap.used),
					size: formatTokenCount(contextSnap.size),
				})
				: tr("contextUsedOnly", { used: formatTokenCount(contextSnap.used) });
			const exactDetail = hasSize
				? `${formatExactNumber(contextSnap.used)} / ${formatExactNumber(contextSnap.size)} tokens (${pctText})`
				: `${formatExactNumber(contextSnap.used)} tokens`;
			const updatedStr = contextSnap.updatedAt ? formatClockTime(contextSnap.updatedAt) : "";
			const shortSid = contextSnap.agySessionId ? shortRunId(contextSnap.agySessionId) : "";
			const shortRid = contextSnap.runId ? shortRunId(contextSnap.runId) : "";
			const sourceLabel = updatedStr
				? tr("contextUpdated", { time: updatedStr })
				: (shortRid ? tr("contextSourceRun", { id: shortRid }) : "");
			const sourceTooltip = [
				exactDetail,
				updatedStr ? tr("contextUpdated", { time: updatedStr }) : "",
				shortRid ? tr("contextSourceRun", { id: shortRid }) : "",
				contextSnap.agySessionId ? `AGY: ${contextSnap.agySessionId}` : "",
				contextSnap.runTitle ? contextSnap.runTitle : (contextSnap.runId || ""),
			].filter(Boolean).join(" · ");

			return jsx("div", {
				className: "agy-overview-band agy-ctx-card",
				children: jsxs("div", {
					className: "agy-ctx-row",
					children: [
						jsxs("div", {
							className: "agy-ctx-top",
							title: sourceTooltip || exactDetail,
							children: [
								jsxs("div", {
									className: "agy-ctx-top-left",
									children: [
										hasSize ? jsx(ContextRing, { fraction: frac, tone }) : null,
										jsx("span", { className: "agy-head-title", children: tr("contextTitle") }),
										jsx("span", { className: "agy-ctx-amount", children: amountText }),
									],
								}),
								pctText ? jsxs("div", {
									className: "agy-ctx-top-right",
									title: sourceTooltip || exactDetail,
									children: [
										jsx("span", {
											className: `agy-ctx-pct agy-tone-${tone}`,
											title: exactDetail,
											children: pctText,
										}),
									],
								}) : null,
							],
						}),
						jsxs("div", {
							className: "agy-ctx-foot",
							style: hasSize ? undefined : { paddingLeft: 0 },
							children: [
								jsxs("span", {
									className: "agy-ctx-source",
									title: sourceTooltip || undefined,
									children: [
										shortSid ? jsx("span", {
											className: "agy-ctx-sid",
											title: contextSnap.agySessionId,
											children: shortSid,
										}) : null,
										shortSid && sourceLabel ? " · " : null,
										sourceLabel || null,
									],
								}),
								jsx("span", {
									className: "agy-ctx-compact-hint",
									title: tr("contextCompactTooltip"),
									children: tr("contextCompactHint"),
								}),
							],
						}),
					],
				}),
			});
		}

		function UsageBadges({ usage, tr }) {
			if (!usage || typeof usage !== "object") return null;
			const tu = hasTokenMetrics(usage.final)
				? usage.final
				: (hasTokenMetrics(usage.turnUsage) ? usage.turnUsage : usage);
			const items = [];
			const pushMetric = (key, rawVal, requirePositive = false) => {
				if (typeof rawVal !== "number" || !Number.isFinite(rawVal) || rawVal < 0) return;
				if (requirePositive && rawVal <= 0) return;
				items.push({
					display: tr(key, { n: formatTokenCount(rawVal) }),
					exact: tr(key, { n: formatExactNumber(rawVal) }),
				});
			};
			pushMetric("tokensTotal", tu.totalTokens);
			pushMetric("tokensIn", tu.inputTokens);
			pushMetric("tokensOut", tu.outputTokens);
			pushMetric("tokensCached", tu.cachedReadTokens, true);
			pushMetric("tokensThought", tu.thoughtTokens, true);

			const hasContextUsed = typeof usage.used === "number" && Number.isFinite(usage.used) && usage.used >= 0;
			const hasContextSize = typeof usage.size === "number" && Number.isFinite(usage.size) && usage.size > 0;
			let contextNode = null;
			if (hasContextUsed) {
				const ctxPct = hasContextSize ? formatContextPercent(usage.used, usage.size) : "";
				const ctxDisplay = hasContextSize
					? `${formatTokenCount(usage.used)} / ${formatTokenCount(usage.size)}${ctxPct ? ` (${ctxPct})` : ""}`
					: tr("contextUsedOnly", { used: formatTokenCount(usage.used) });
				const ctxExact = hasContextSize
					? `${formatExactNumber(usage.used)} / ${formatExactNumber(usage.size)} tokens${ctxPct ? ` (${ctxPct})` : ""}`
					: `${formatExactNumber(usage.used)} tokens`;
				contextNode = jsx("div", {
					className: "agy-muted agy-context-line",
					title: `${tr("contextRunSnapshotLabel")}: ${ctxExact}`,
					children: `${tr("contextRunSnapshotLabel")}: ${ctxDisplay}`,
				});
			}

			if (items.length === 0 && contextNode === null) return null;
			const exactSummary = items.length > 0
				? `${tr("usageLabel")}: ${items.map((it) => it.exact).join(" · ")}`
				: "";

			return jsxs(Fragment, {
				children: [
					contextNode,
					items.length > 0 ? jsxs("div", {
						className: "agy-muted agy-usage-line",
						title: exactSummary,
						children: [
							jsx("span", { children: `${tr("usageLabel")}: ` }),
							items.map((it, idx) => jsxs(Fragment, {
								children: [
									idx > 0 ? " · " : null,
									jsx("span", { title: it.exact, children: it.display }),
								],
							}, idx)),
						],
					}) : null,
				],
			});
		}

		function ScrollTopIcon() {
			return jsx("svg", {
				width: 14,
				height: 14,
				viewBox: "0 0 16 16",
				fill: "none",
				"aria-hidden": true,
				children: jsx("path", {
					d: "M8 12.5V3.5M4 7.5L8 3.5L12 7.5",
					stroke: "currentColor",
					strokeWidth: 1.6,
					strokeLinecap: "round",
					strokeLinejoin: "round",
				}),
			});
		}

		function ScrollBottomIcon() {
			return jsx("svg", {
				width: 14,
				height: 14,
				viewBox: "0 0 16 16",
				fill: "none",
				"aria-hidden": true,
				children: jsx("path", {
					d: "M8 3.5V12.5M4 8.5L8 12.5L12 8.5",
					stroke: "currentColor",
					strokeWidth: 1.6,
					strokeLinecap: "round",
					strokeLinejoin: "round",
				}),
			});
		}

		function isAlreadyAgyDelegation(text) {
			const trimmed = String(text || "").trim();
			if (!trimmed) return false;
			if (new RegExp(`(?:^|[^A-Za-z0-9_])${AGY_TOOL_NAME}(?:$|[^A-Za-z0-9_])`, "i").test(trimmed)) {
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

		const STICKY_AGY_STORAGE_PREFIX = "dsh-agy-subagent:sticky-agy:";
		const stickyAgyBySession = new Map();

		function readStickyAgy(sessionId) {
			if (typeof sessionId !== "string" || sessionId.trim() === "") return false;
			const key = sessionId.trim();
			if (stickyAgyBySession.has(key)) return stickyAgyBySession.get(key) === true;
			try {
				const raw = typeof sessionStorage !== "undefined"
					? sessionStorage.getItem(`${STICKY_AGY_STORAGE_PREFIX}${key}`)
					: null;
				const val = raw === "1";
				stickyAgyBySession.set(key, val);
				return val;
			} catch {
				return false;
			}
		}

		function writeStickyAgy(sessionId, enabled) {
			if (typeof sessionId !== "string" || sessionId.trim() === "") return;
			const key = sessionId.trim();
			const val = Boolean(enabled);
			stickyAgyBySession.set(key, val);
			try {
				if (typeof sessionStorage !== "undefined") {
					if (val) sessionStorage.setItem(`${STICKY_AGY_STORAGE_PREFIX}${key}`, "1");
					else sessionStorage.removeItem(`${STICKY_AGY_STORAGE_PREFIX}${key}`);
				}
			} catch {}
		}

		function stripLeadingAgyPrefix(rawDraft, claim) {
			const text = typeof rawDraft === "string" ? rawDraft : "";
			if (claim && claim.name === "agy" && typeof claim.token === "string" && text.startsWith(claim.token)) {
				return text.slice(claim.token.length).replace(/^\s+/, "");
			}
			if (/^\s*\/agy(?:\s|$)/i.test(text)) {
				return text.replace(/^\s*\/agy(?:\s+|$)/i, "");
			}
			return text;
		}

		function createComposerButton(ctx, fallbackT) {
			return function AgyComposerButton(props) {
				const tr = react.useCallback((key, vars) => {
					let raw;
					try {
						raw = typeof props?.t === "function" ? props.t(key) : fallbackT(key);
					} catch {
						raw = zh[key] ?? key;
					}
					return formatTemplate(raw, vars);
				}, [props?.t]);

				const sessionId = typeof props?.sessionId === "string" && props.sessionId.trim()
					? props.sessionId.trim()
					: "";

				const input = typeof props?.useInput === "function" ? props.useInput((s) => s) : undefined;
				const session = typeof props?.useSession === "function" ? props.useSession((s) => s) : undefined;
				const promptAllowed = typeof props?.useAccess === "function" ? props.useAccess("session/prompt") : true;
				const projectedPreset = typeof props?.useProjection === "function"
					? props.useProjection("agentPreset")
					: undefined;
				const listPreset = typeof props?.useSessions === "function" && sessionId
					? props.useSessions((s) => s?.byId?.[sessionId]?.projectionValues?.agentPreset)
					: undefined;
				const activePreset = typeof projectedPreset === "string" && projectedPreset
					? projectedPreset
					: (typeof listPreset === "string" && listPreset ? listPreset : undefined);

				const inputActions = props?.inputActions;
				const canRender = !(
					promptAllowed === false
					|| session?.removed === true
					|| (activePreset && UNSUPPORTED_PRESETS.has(activePreset))
					|| !input
					|| !inputActions
					|| typeof inputActions.setDraft !== "function"
				);

				const [stickyOn, setStickyOn] = react.useState(() => readStickyAgy(sessionId));
				const prevSessionIdRef = react.useRef(sessionId);
				const prevPhaseRef = react.useRef(input?.phase || "plain");
				const prevHadAgyPayloadRef = react.useRef(false);

				const draft = typeof input?.draft === "string" ? input.draft : "";
				const trimmed = draft.trim();
				const attachmentCount = Array.isArray(input?.attachmentIds) ? input.attachmentIds.length : 0;
				const phase = input?.phase || "plain";
				const claimName = typeof input?.claim?.name === "string" ? input.claim.name : "";
				const isFrozen = phase === "adjudicating" || phase === "submitting" || phase === "sending";

				const isClaimedAgy = claimName === "agy";
				const isOtherClaim = Boolean(claimName && claimName !== "agy");
				const isSlashAgyText = /^\/agy(?:\s|$)/i.test(trimmed);
				const agyArgsAfterSlash = isSlashAgyText ? trimmed.replace(/^\/agy\b/i, "").trim() : "";
				const isOtherSlashText = !claimName && trimmed.startsWith("/") && !isSlashAgyText;
				const claimedAgyArgs = isClaimedAgy
					? (typeof input?.claim?.token === "string" && draft.startsWith(input.claim.token)
						? draft.slice(input.claim.token.length).trim()
						: trimmed.replace(/^\/agy\b/i, "").trim())
					: "";

				const hasAgyPayload = isClaimedAgy
					? (claimedAgyArgs !== "" || attachmentCount > 0)
					: (isSlashAgyText ? (agyArgsAfterSlash !== "" || attachmentCount > 0) : false);

				// Sync per-session toggle state and auto-rearm `/agy ` after sending a message
				// without fighting manual Backspace on an empty `/agy ` draft.
				react.useEffect(() => {
					const sessionSwitched = prevSessionIdRef.current !== sessionId;
					const prevPhase = prevPhaseRef.current;
					const prevHadPayload = prevHadAgyPayloadRef.current;
					const effectiveSticky = sessionSwitched ? readStickyAgy(sessionId) : stickyOn;

					prevSessionIdRef.current = sessionId;
					prevPhaseRef.current = phase;
					prevHadAgyPayloadRef.current = hasAgyPayload;

					if (sessionSwitched && effectiveSticky !== stickyOn) {
						setStickyOn(effectiveSticky);
					}
					if (!canRender || !effectiveSticky) return;
					const isPlainEmpty = phase === "plain" && draft === "" && !claimName && attachmentCount === 0;
					if (!isPlainEmpty) return;

					const wasBusy = prevPhase === "adjudicating" || prevPhase === "submitting" || prevPhase === "sending";
					if (sessionSwitched || wasBusy || prevHadPayload) {
						try {
							inputActions.setDraft("/agy ");
						} catch {}
					}
				}, [canRender, sessionId, stickyOn, phase, draft, claimName, attachmentCount, hasAgyPayload]);

				if (!canRender) return null;

				const label = stickyOn ? tr("composerBtnActive") : tr("composerBtnIdle");
				const tooltip = stickyOn ? tr("composerBtnToggleOnTitle") : tr("composerBtnToggleOffTitle");

				const focusAndNotify = (level, text) => {
					try {
						const actx = sessionId ? ctx.get?.("sessions")?.scope?.(sessionId) : undefined;
						const sessionInput = actx ? ctx.get?.("conversation")?.input?.for?.(actx) : undefined;
						if (text && typeof sessionInput?.notify === "function") {
							sessionInput.notify(level, text);
						}
						if (typeof sessionInput?.focus === "function") {
							sessionInput.focus();
						}
					} catch {}
				};

				const handleClick = () => {
					if (isFrozen) return;
					try {
						if (!stickyOn) {
							setStickyOn(true);
							writeStickyAgy(sessionId, true);
							if (!isClaimedAgy && !isSlashAgyText && !isOtherClaim && !isOtherSlashText) {
								if (trimmed === "") {
									inputActions.setDraft("/agy ");
								} else {
									let applied = false;
									if (typeof inputActions.insertText === "function" && typeof input.draftRev === "number") {
										try {
											applied = inputActions.insertText("/agy ", { start: 0, end: 0, draftRev: input.draftRev }) === true;
										} catch {
											applied = false;
										}
									}
									if (!applied) {
										inputActions.setDraft(`/agy ${draft}`);
									}
								}
							}
							focusAndNotify("info", "");
							return;
						}

						setStickyOn(false);
						writeStickyAgy(sessionId, false);
						if (isClaimedAgy || isSlashAgyText) {
							inputActions.setDraft(stripLeadingAgyPrefix(draft, input.claim));
						}
						focusAndNotify("info", "");
					} catch (err) {
						focusAndNotify("error", `${tr("composerSendFailed")}: ${err?.message || String(err)}`);
					}
				};

				return jsxs("button", {
					type: "button",
					className: stickyOn ? "agy-composer-btn agy-composer-btn-active" : "agy-composer-btn",
					"aria-label": label,
					"aria-pressed": stickyOn ? "true" : "false",
					title: tooltip,
					disabled: isFrozen,
					onMouseDown: (e) => {
						if (e && typeof e.preventDefault === "function") e.preventDefault();
					},
					onClick: handleClick,
					children: [
						jsx(AgyGuideIcon, { size: 15 }),
						jsx("span", { className: "agy-composer-btn-label", children: label }),
					],
				});
			};
		}

		function createRunsPanel(store, fallbackT) {
			return function RunsPanel(props) {
				const tabInfo = typeof props?.useTabInfo === "function" ? props.useTabInfo() : undefined;
				const isVisible = tabInfo ? tabInfo.tab.visible : true;

				const tr = react.useCallback((key, vars) => {
					let raw;
					try {
						raw = typeof props?.t === "function" ? props.t(key) : fallbackT(key);
					} catch {
						raw = zh[key] ?? key;
					}
					return formatTemplate(raw, vars);
				}, [props?.t]);

				const snapshot = react.useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
				const currentSessionId = typeof props?.sessionId === "string" && props.sessionId.trim()
					? props.sessionId.trim()
					: (typeof snapshot.mountedSessionId === "string" && snapshot.mountedSessionId.trim()
						? snapshot.mountedSessionId.trim()
						: null);
				const sessionRuns = currentSessionId
					? snapshot.runs
						.filter((run) => run && typeof run.dshSessionId === "string" && run.dshSessionId === currentSessionId)
						.sort((a, b) => (a.startedAt || 0) - (b.startedAt || 0) || String(a.id || "").localeCompare(String(b.id || "")))
					: [];
				const sessionBinding = currentSessionId && snapshot.bindings
					? snapshot.bindings[currentSessionId] || null
					: null;

				const [selectedId, setSelectedId] = react.useState(null);
				const userPinnedRef = react.useRef(false);
				const prevTopRunningIdRef = react.useRef(null);
				const [detail, setDetail] = react.useState(null);
				const [detailStatus, setDetailStatus] = react.useState("idle");
				const [detailError, setDetailError] = react.useState(null);
				const [detailRetryTick, setDetailRetryTick] = react.useState(0);
				const [expandedMap, setExpandedMap] = react.useState({});
				const [, setTick] = react.useState(0);
				const scrollRef = react.useRef(null);
				const prevSessionIdRef = react.useRef(currentSessionId);
				const runsListRef = react.useRef(null);
				const prevRunsTailRef = react.useRef("");

				// Reset per-panel selection & detail when switching DSH sessions so data never leaks across sessions.
				react.useEffect(() => {
					if (prevSessionIdRef.current === currentSessionId) return;
					prevSessionIdRef.current = currentSessionId;
					userPinnedRef.current = false;
					prevTopRunningIdRef.current = null;
					prevRunsTailRef.current = "";
					setSelectedId(null);
					setDetail(null);
					setDetailStatus("idle");
					setDetailError(null);
					setExpandedMap({});
				}, [currentSessionId]);

				const scrollPanelTo = react.useCallback((direction) => {
					const el = scrollRef.current;
					if (!el) return;
					const targetTop = direction === "bottom"
						? Math.max(0, (Number(el.scrollHeight) || 0) - (Number(el.clientHeight) || 0))
						: 0;
					let reduceMotion = false;
					try {
						reduceMotion = typeof window !== "undefined"
							&& typeof window.matchMedia === "function"
							&& Boolean(window.matchMedia("(prefers-reduced-motion: reduce)")?.matches);
					} catch {}
					if (typeof el.scrollTo === "function") {
						try {
							el.scrollTo({ top: targetTop, behavior: reduceMotion ? "auto" : "smooth" });
							return;
						} catch {}
					}
					el.scrollTop = targetTop;
				}, []);

				const handleScrollToTop = react.useCallback(() => {
					scrollPanelTo("top");
				}, [scrollPanelTo]);

				const handleScrollToBottom = react.useCallback(() => {
					scrollPanelTo("bottom");
				}, [scrollPanelTo]);

				react.useEffect(() => {
					if (!isVisible) return undefined;
					store.setPanelVisible(true);
					return () => store.setPanelVisible(false);
				}, [isVisible]);

				// Refresh the quota periodically while the panel is visible; the host serves its 60s cache.
				react.useEffect(() => {
					if (!isVisible) return undefined;
					const timer = window.setInterval(() => {
						void store.fetchQuota(false);
					}, 30000);
					return () => window.clearInterval(timer);
				}, [isVisible]);
				// Auto-open focuses the run that triggered it only for the matching DSH session panel.
				react.useEffect(() => {
					const focusRun = snapshot.focusRun;
					if (!focusRun || !focusRun.id) return;
					if (focusRun.dshSessionId && currentSessionId && focusRun.dshSessionId !== currentSessionId) return;
					userPinnedRef.current = false;
					setSelectedId(focusRun.id);
					store.clearFocusRun(focusRun.id);
				}, [snapshot.focusRun, currentSessionId]);
				// Auto-select latest run in this DSH session initially (chronological order: latest is at the end),
				// and switch to newly started running run unless user explicitly pinned another.
				react.useEffect(() => {
					if (sessionRuns.length === 0) {
						setSelectedId(null);
						setDetail(null);
						return;
					}
					let newestRunning = null;
					for (let i = sessionRuns.length - 1; i >= 0; i -= 1) {
						if (sessionRuns[i].status === "running") {
							newestRunning = sessionRuns[i];
							break;
						}
					}
					if (newestRunning && newestRunning.id !== prevTopRunningIdRef.current) {
						prevTopRunningIdRef.current = newestRunning.id;
						if (!userPinnedRef.current) {
							setSelectedId(newestRunning.id);
							return;
						}
					}
					if (!selectedId || !sessionRuns.some((r) => r.id === selectedId)) {
						userPinnedRef.current = false;
						setSelectedId(sessionRuns[sessionRuns.length - 1].id);
					}
				}, [sessionRuns, selectedId]);

				// Keep the chronological list scrolled to the newest turn at the bottom unless user pinned an earlier turn.
				react.useEffect(() => {
					const tailKey = sessionRuns.length > 0
						? `${currentSessionId || ""}:${sessionRuns.length}:${sessionRuns[sessionRuns.length - 1].id}`
						: "";
					if (!tailKey || tailKey === prevRunsTailRef.current) return;
					prevRunsTailRef.current = tailKey;
					if (userPinnedRef.current) return;
					const el = runsListRef.current;
					if (el && typeof el.scrollHeight === "number") {
						el.scrollTop = el.scrollHeight;
					}
				}, [currentSessionId, sessionRuns]);

				const effectiveSelectedId = selectedId && sessionRuns.some((r) => r.id === selectedId)
					? selectedId
					: null;
				const selectedSummary = effectiveSelectedId
					? sessionRuns.find((r) => r.id === effectiveSelectedId) || null
					: null;
				const activeDetail = effectiveSelectedId && detail && detail.id === effectiveSelectedId
					? detail
					: null;
				const isSelectedRunning = selectedSummary?.status === "running" || activeDetail?.status === "running";

				// Fetch selected run detail, polling every 700ms while running and stopping once terminal.
				react.useEffect(() => {
					if (!effectiveSelectedId || !isVisible) return undefined;
					let active = true;
					let controller = null;

					const loadDetail = async (silent) => {
						if (controller) controller.abort();
						controller = new AbortController();
						if (!silent) setDetailStatus("loading");
						try {
							const detailQuery = currentSessionId
								? `/api/agy-runs/detail?id=${encodeURIComponent(effectiveSelectedId)}&dshSessionId=${encodeURIComponent(currentSessionId)}`
								: `/api/agy-runs/detail?id=${encodeURIComponent(effectiveSelectedId)}`;
							const res = await fetch(detailQuery, {
								cache: "no-store",
								signal: controller.signal,
							});
							if (!res.ok) throw new Error(`HTTP ${res.status}`);
							const data = await res.json();
							if (!active) return;
							setDetail(data);
							setDetailStatus("ready");
							setDetailError(null);
						} catch (err) {
							if (!active || err?.name === "AbortError") return;
							setDetailStatus("error");
							setDetailError(err?.message || String(err));
						}
					};

					void loadDetail(detail?.id === effectiveSelectedId);
					if (!isSelectedRunning) {
						return () => {
							active = false;
							if (controller) controller.abort();
						};
					}

					const timer = window.setInterval(() => {
						void loadDetail(true);
					}, DETAIL_POLL_MS);

					return () => {
						active = false;
						window.clearInterval(timer);
						if (controller) controller.abort();
					};
				}, [effectiveSelectedId, currentSessionId, isVisible, isSelectedRunning, detailRetryTick]);

				// Update relative timestamps and running duration once per second when visible and running.
				const hasRunning = sessionRuns.some((r) => r.status === "running");
				react.useEffect(() => {
					if (!isVisible || !hasRunning) return undefined;
					const timer = window.setInterval(() => setTick((n) => n + 1), 1000);
					return () => window.clearInterval(timer);
				}, [isVisible, hasRunning]);

				const toggleExpand = react.useCallback((key) => {
					setExpandedMap((prev) => ({ ...prev, [key]: !prev[key] }));
				}, []);
				const markdownLabels = react.useMemo(() => buildMarkdownLabels(tr), [tr]);

				const thoughtOptions = snapshot.settings?.options?.thoughtLevels;
				const sessionContextSnap = resolveSessionContextSnapshot(sessionRuns, sessionBinding, activeDetail);

				return jsxs("div", {
					className: "agy-root",
					children: [
						jsxs("div", {
							className: "agy-scroll-wrap",
							children: [
								jsxs("div", {
									ref: scrollRef,
									className: "agy-scroll",
									children: [
							jsxs("section", {
								className: "agy-card agy-overview-card",
								children: [
									jsx(ControlsBand, {
										settings: snapshot.settings,
										status: snapshot.settingsStatus,
										loadError: snapshot.settingsError,
										saving: snapshot.settingsSaving,
										saveError: snapshot.settingsSaveError,
										savedAt: snapshot.settingsSavedAt,
										onSave: (patch) => store.saveSettings(patch),
										onRetryLoad: () => { void store.fetchSettings(true); },
										quotaLoading: snapshot.quotaLoading,
										quotaUpdatedAt: snapshot.quota?.fetchedAt ?? null,
										onRefreshQuota: () => { void store.fetchQuota(true); },
										tr,
									}),
									jsx(QuotaBand, {
										quota: snapshot.quota,
										loading: snapshot.quotaLoading,
										settings: snapshot.settings,
										fallbackModel: (() => {
											for (let i = sessionRuns.length - 1; i >= 0; i -= 1) {
												if (typeof sessionRuns[i]?.model === "string" && sessionRuns[i].model.trim() !== "") {
													return sessionRuns[i].model;
												}
											}
											return "";
										})(),
										tr,
									}),
									jsx(ContextBand, {
										contextSnap: sessionContextSnap,
										tr,
									}),
								],
							}),
							snapshot.listStatus === "offline" ? jsxs("div", {
								className: "agy-error-box",
								children: [
									jsx("div", { children: tr("offline") }),
									snapshot.listError ? jsx("div", { className: "agy-muted", style: { marginTop: 3 }, children: snapshot.listError }) : null,
									jsx("button", {
										type: "button",
										className: "agy-btn",
										style: { marginTop: 6 },
										onClick: () => { void store.fetchList(); },
										children: tr("retry"),
									}),
								],
							}) : null,
							jsxs("section", {
								className: "agy-card",
								children: [
									jsxs("div", {
										className: "agy-head",
										children: [
											jsx("span", { className: "agy-head-title", children: tr("runsTitle") }),
											jsxs("div", {
												className: "agy-head-right",
												children: [
													jsx(RawLogBudgetControl, {
														settings: snapshot.settings,
														saving: snapshot.settingsSaving,
														onSave: (patch) => store.saveSettings(patch),
														tr,
													}),
													jsx("span", { className: "agy-muted", children: tr("runsCount", { n: sessionRuns.length }) }),
												],
											}),
										],
									}),
									snapshot.listStatus === "loading" && sessionRuns.length === 0
										? jsx("div", { className: "agy-empty", children: tr("loading") })
										: sessionRuns.length === 0
											? jsx("div", {
												className: "agy-empty",
												children: sessionBinding && sessionBinding.agySessionId
													? (typeof sessionBinding.resumeCount === "number" && sessionBinding.resumeCount > 0
														? tr("runsEmptyPruned", { id: shortRunId(sessionBinding.agySessionId), n: sessionBinding.resumeCount })
														: tr("runsEmptyPrunedInitial", { id: shortRunId(sessionBinding.agySessionId) }))
													: tr("runsEmpty"),
											})
											: jsx("div", {
												ref: runsListRef,
												className: "agy-runs-list",
												children: sessionRuns.map((run, idx) => {
													const turnNum = idx + 1;
													const active = run.id === effectiveSelectedId;
													const summaryText = resolveRunSummary(run);
													const hasDesc = summaryText !== "";
													const displayTitle = hasDesc ? summaryText : tr("noDescription");
													const shortId = shortRunId(run.id);
													const elapsed = run.status === "running"
														? Math.max(0, Date.now() - run.startedAt)
														: run.durationMs;
													const runModelName = run.model ? resolveModelDisplayName(run.model, snapshot.settings) : "";
													const sessionChip = buildRunSessionChip(run, snapshot.bindings, tr);
													const runStatusText = statusLabel(run.status, run.stale, tr);
													const showStatusTag = run.status !== "completed" || Boolean(run.stale);
													const fallbackDetailUsage = activeDetail && activeDetail.id === run.id
														? (activeDetail.usage?.final || activeDetail.usage?.turnUsage)
														: null;
													const tokenInfo = formatRunCardTokens(run.turnUsage || fallbackDetailUsage, tr);
													const timeParts = [
														formatRelativeTime(run.startedAt, tr),
														elapsed !== undefined ? formatDuration(elapsed) : "",
													].filter(Boolean);
													const rowTooltip = [
														tr("turnNumberTitle", { n: turnNum }),
														runStatusText,
														hasDesc ? displayTitle : "",
														run.cwd ? run.cwd : "",
														run.id,
													].filter(Boolean).join(" · ");

													return jsxs("button", {
														type: "button",
														className: active ? "agy-run-row agy-run-row-active" : "agy-run-row",
														title: rowTooltip,
														onClick: () => {
															userPinnedRef.current = true;
															setSelectedId(run.id);
														},
														children: [
															jsxs("div", {
																className: "agy-run-top",
																children: [
																	jsx("span", {
																		className: `agy-dot agy-dot-${run.status}`,
																		title: runStatusText,
																		"aria-label": runStatusText,
																	}),
																	jsx("span", {
																		className: "agy-run-turn",
																		title: tr("turnNumberTitle", { n: turnNum }),
																		children: `#${turnNum}`,
																	}),
																	jsx("span", {
																		className: hasDesc ? "agy-run-prompt" : "agy-run-prompt agy-run-prompt-empty",
																		title: hasDesc ? `${displayTitle} (${run.id})` : run.id,
																		children: displayTitle,
																	}),
																	tokenInfo ? jsx("span", {
																		className: "agy-run-tokens",
																		title: tokenInfo.tooltip,
																		children: tokenInfo.short,
																	}) : null,
																],
															}),
															jsxs("div", {
																className: "agy-run-meta",
																children: [
																	showStatusTag ? jsx("span", {
																		className: `agy-run-status-tag agy-tone-${statusToneClass(run.status, run.stale)}`,
																		children: runStatusText,
																	}) : null,
																	run.source === "direct" ? jsx("span", {
																		className: "agy-chip-direct",
																		title: tr("directSourceTitle"),
																		children: tr("directSourceBadge"),
																	}) : null,
																	runModelName ? jsx("span", {
																		className: "agy-run-model-chip",
																		title: run.thoughtLevel ? `${run.model} (${run.thoughtLevel})` : run.model,
																		children: runModelName,
																	}) : null,
																	sessionChip ? jsx("span", {
																		className: sessionChip.className,
																		title: sessionChip.title,
																		children: sessionChip.label,
																	}) : null,
																	!hasDesc ? jsx("span", { className: "agy-run-id", title: run.id, children: `#${shortId}` }) : null,
																	timeParts.length > 0 ? jsx("span", {
																		className: "agy-run-time",
																		children: timeParts.join(" · "),
																	}) : null,
																],
															}),
														],
													}, run.id);
												}),
											}),
								],
							}),
							effectiveSelectedId === null ? null : jsxs("section", {
								className: "agy-card",
								children: [
									detailStatus === "loading" && !activeDetail
										? jsx("div", { className: "agy-empty", children: tr("loading") })
										: detailStatus === "error" && !activeDetail
											? jsxs("div", {
												className: "agy-error-box",
												children: [
													jsx("div", { children: `${tr("detailFailed")}${detailError ? `: ${detailError}` : ""}` }),
													jsx("button", {
														type: "button",
														className: "agy-btn",
														style: { marginTop: 6 },
														onClick: () => {
															setDetailStatus("loading");
															setDetailRetryTick((n) => n + 1);
														},
														children: tr("retry"),
													}),
												],
											})
											: activeDetail
												? jsxs(Fragment, {
													children: [
														jsxs("div", {
															className: "agy-detail-meta",
															children: [
																jsx("span", {
																	className: `agy-pill agy-pill-${activeDetail.status}`,
																	children: statusLabel(activeDetail.status, activeDetail.meta?.stale, tr),
																}),
																activeDetail.meta?.source === "direct" ? jsx("span", {
																	className: "agy-chip-direct",
																	title: tr("directSourceTitle"),
																	children: tr("directSourceBadge"),
																}) : null,
																activeDetail.meta?.model ? jsx("span", {
																	className: "agy-pill",
																	title: activeDetail.meta.model,
																	children: resolveModelDisplayName(activeDetail.meta.model, snapshot.settings),
																}) : null,
																activeDetail.meta?.thoughtLevel ? jsx("span", {
																	className: "agy-pill",
																	title: activeDetail.meta.thoughtLevel,
																	children: tr("thoughtPillLabel", {
																		level: localizeThoughtLevel(activeDetail.meta.thoughtLevel, thoughtOptions, tr),
																	}),
																}) : null,
																activeDetail.meta?.tier ? jsx("span", { className: "agy-pill", children: activeDetail.meta.tier }) : null,
																activeDetail.meta?.sessionId ? jsx("span", {
																	className: "agy-pill",
																	title: activeDetail.meta.dshSessionId
																		? `AGY: ${activeDetail.meta.sessionId} · DSH: ${activeDetail.meta.dshSessionId}`
																		: activeDetail.meta.sessionId,
																	children: activeDetail.meta.resumed
																		? tr("sessionPillResumed", {
																			n: activeDetail.meta.resumeCount || 1,
																			id: shortRunId(activeDetail.meta.sessionId),
																		})
																		: tr("sessionPillNew", { id: shortRunId(activeDetail.meta.sessionId) }),
																}) : null,
																jsx("span", {
																	className: "agy-muted",
																	children: formatDuration(
																		activeDetail.status === "running"
																			? Math.max(0, Date.now() - activeDetail.meta.startedAt)
																			: activeDetail.meta?.durationMs,
																	),
																}),
															],
														}),
														Array.isArray(activeDetail.meta?.configErrors) && activeDetail.meta.configErrors.length > 0 ? jsx("div", {
															className: "agy-warn-box",
															style: { marginBottom: 6, marginTop: 0 },
															children: `${tr("configErrorTitle")}: ${activeDetail.meta.configErrors.map((ce) => [ce.configId, ce.value, ce.message].filter(Boolean).join(" / ")).join("; ")}`,
														}) : null,
														activeDetail.rawLogExpired ? jsx("div", {
															className: "agy-info-box",
															children: tr("rawLogExpiredBanner"),
														}) : null,
														activeDetail.meta?.resumeFallback ? jsx("div", {
															className: "agy-warn-box",
															style: { marginBottom: 6, marginTop: 0 },
															children: `${tr("resumeFallbackTitle")}${activeDetail.meta.resumeFallback.message ? `: ${activeDetail.meta.resumeFallback.message}` : ""}`,
														}) : null,
														activeDetail.meta?.title ? jsx("div", {
															className: "agy-secondary",
															style: { fontWeight: 600, marginBottom: 6 },
															children: activeDetail.meta.title,
														}) : null,
														activeDetail.prompt ? jsxs("div", {
															children: [
																jsx("div", { className: "agy-section-label", children: tr("promptLabel") }),
																jsx("div", { className: "agy-prompt-box", children: activeDetail.prompt }),
															],
														}) : null,
														jsxs("div", {
															className: "agy-timeline",
															children: [
																jsx("div", { className: "agy-section-label", children: tr("timelineTitle") }),
																!Array.isArray(activeDetail.timeline) || activeDetail.timeline.length === 0
																	? jsx("div", {
																		className: "agy-muted",
																		children: activeDetail.status === "running" ? tr("timelineEmpty") : tr("timelineEmptyDone"),
																	})
																	: jsx("div", {
																		className: "agy-timeline-list",
																		children: activeDetail.timeline.map((item, idx) => jsx(TimelineItem, {
																			item,
																			expandedMap,
																			onToggle: toggleExpand,
																			tr,
																			streaming: activeDetail.status === "running"
																				&& idx === activeDetail.timeline.length - 1
																				&& item.kind === "message",
																			markdownLabels,
																		}, `${item.kind}-${item.toolCallId || item.id || idx}`)),
																	}),
															],
														}),
														jsx(UsageBadges, { usage: activeDetail.usage, tr }),
														activeDetail.result?.stopReason ? jsx("div", {
															className: "agy-muted",
															style: { marginTop: 4 },
															children: `${tr("resultLabel")}: ${activeDetail.result.stopReason}`,
														}) : null,
														(() => {
															if (activeDetail.status !== "failed" && activeDetail.status !== "stopped") return null;
															const parts = [];
															if (activeDetail.meta?.exitCode !== null && activeDetail.meta?.exitCode !== undefined) {
																parts.push(tr("exitCodeLabel", { code: activeDetail.meta.exitCode }));
															}
															if (activeDetail.meta?.signal) {
																parts.push(tr("signalLabel", { signal: activeDetail.meta.signal }));
															}
															if (parts.length === 0) return null;
															return jsx("div", {
																className: activeDetail.status === "failed" ? "agy-error-box" : "agy-warn-box",
																style: { marginTop: 6 },
																children: parts.join(" · "),
															});
														})(),
														activeDetail.error ? jsx("div", {
															className: "agy-error-box",
															style: { marginTop: 6 },
															children: `${tr("errorLabel")}: ${activeDetail.error.message || safeJsonPretty(activeDetail.error)}`,
														}) : null,
													],
												})
												: jsx("div", { className: "agy-empty", children: tr("noDetail") }),
								],
							}),
						],
					}),
						jsxs("div", {
							className: "agy-scroll-nav",
							children: [
								jsx("button", {
									type: "button",
									className: "agy-scroll-nav-btn agy-scroll-top-btn",
									"aria-label": tr("backToTop"),
									title: tr("backToTop"),
									onClick: handleScrollToTop,
									children: jsx(ScrollTopIcon, {}),
								}),
								jsx("button", {
									type: "button",
									className: "agy-scroll-nav-btn agy-scroll-bottom-btn",
									"aria-label": tr("jumpToBottom"),
									title: tr("jumpToBottom"),
									onClick: handleScrollToBottom,
									children: jsx(ScrollBottomIcon, {}),
								}),
							],
						}),
						],
					}),
						jsx(DirectChatDock, {
							currentSessionId,
							activeDirectRuns: snapshot.activeDirectRuns,
							onSend: async (text) => {
								userPinnedRef.current = false;
								const res = await store.sendDirectMessage({ dshSessionId: currentSessionId, text });
								if (res?.runId) {
									setSelectedId(res.runId);
								}
								window.setTimeout(() => handleScrollToBottom(), 60);
								return res;
							},
							onCancel: async (entry) => {
								return store.cancelDirectRun({
									id: entry?.runId || entry?.handleId || "",
									dshSessionId: currentSessionId,
								});
							},
							tr,
						}),
					],
				});
			};
		}

		const inject = ["slots", "sidebarRight", "sidebarRightTabs", "locale"];

		function apply(ctx) {
			ctx.effect(() => ctx.locale.register(NS, { zh, en }), "dsh-agy-subagent: dictionaries");
			const t = ctx.locale.bind(NS);

			ctx.effect(() => {
				if (typeof document === "undefined") return () => {};
				const existing = document.querySelector(`style[data-plugin="${PLUGIN_ID}"]`);
				if (existing) existing.remove();
				const tag = document.createElement("style");
				tag.dataset.plugin = PLUGIN_ID;
				tag.textContent = CSS;
				document.head.appendChild(tag);
				return () => { tag.remove(); };
			}, "dsh-agy-subagent: styles");

			const store = createRunsClientStore(ctx);

			ctx.effect(() => ctx.sidebarRightTabs.register({
				id: TAB_ID,
				kind: TAB_KIND,
				title: () => t("title"),
				keepMounted: true,
				guide: [{
					id: "agy-runs",
					order: 60,
					title: () => t("title"),
					description: () => t("guideDesc"),
					icon: AgyGuideIcon,
				}],
			}), "dsh-agy-subagent: right-sidebar tab type");

			const RunsPanel = createRunsPanel(store, t);
			ctx.slots.inject("sidebar.right.pane.tab", () => ctx.slots.register({
				name: "sidebar.right.pane.tab",
				key: TAB_ID,
				locale: NS,
			}, RunsPanel));

			function AgyTabTitle(props) {
				const tabInfo = typeof props?.useTabInfo === "function" ? props.useTabInfo() : undefined;
				const label = tabInfo?.tab?.title || (typeof props?.t === "function" ? props.t("title") : t("title"));
				return jsx("span", {
					className: "agy-tab-title",
					title: label,
					children: label,
				});
			}

			ctx.slots.inject("sidebar.right.pane.tab.title", () => ctx.slots.register({
				name: "sidebar.right.pane.tab.title",
				key: TAB_ID,
				locale: NS,
			}, AgyTabTitle));

			const AgyComposerButton = createComposerButton(ctx, t);
			ctx.slots.inject("conversation.input.right", () => ctx.slots.register({
				name: "conversation.input.right",
				id: COMPOSER_SLOT_ID,
				locale: NS,
			}, AgyComposerButton));

			ctx.effect(() => {
				let timer = null;
				let disposed = false;

				const scheduleNext = () => {
					if (disposed) return;
					const hidden = typeof document !== "undefined" && document.visibilityState === "hidden";
					const delay = hidden ? LIST_HIDDEN_POLL_MS : LIST_POLL_MS;
					timer = window.setTimeout(() => {
						if (disposed) return;
						const finish = () => scheduleNext();
						if (store.shouldPoll()) {
							void store.fetchList().finally(finish);
						} else {
							finish();
						}
					}, delay);
				};

				void store.fetchList().finally(scheduleNext);
				void store.fetchSettings(false);

				const unsubMounted = ctx.sidebarRight?.mounted?.subscribe?.(() => {
					store.syncMountedSession();
					store.tryFlushAutoOpen();
				});

				const onVisibility = () => {
					if (typeof document !== "undefined" && document.visibilityState === "visible" && store.shouldPoll()) {
						void store.fetchList();
					}
				};
				if (typeof document !== "undefined") {
					document.addEventListener("visibilitychange", onVisibility);
				}

				return () => {
					disposed = true;
					if (timer !== null) window.clearTimeout(timer);
					if (typeof unsubMounted === "function") unsubMounted();
					if (typeof document !== "undefined") {
						document.removeEventListener("visibilitychange", onVisibility);
					}
				};
			}, "dsh-agy-subagent: run polling and auto-open");
		}

		exports.apply = apply;
		exports.inject = inject;
		return module.exports;
	},
});
