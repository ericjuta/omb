/** Which parts of upstream the bundle replaces or leaves out, and why. Paths are relative to upstream's packages/. */
import { LOGIN_ENGINES, PROVIDER_RULES } from "./provider-rules";
import type { PruneRule } from "./prune";

const CA = "coding-agent/src";

/** Whole files that a file under src/ stands in for. */
export const MODULE_REPLACEMENTS: Readonly<Record<string, string>> = {
	"natives/native/loader-state.js": "natives.ts",
	[`${CA}/extensibility/extensions/agent-run.ts`]: "replace/agent-run.ts",
	[`${CA}/judgment/index.ts`]: "replace/judgment.ts",
	[`${CA}/eval/js/shared/file-tracking.ts`]: "file-changes.ts",
	...LOGIN_ENGINES,
};

/** Classes whose objects omb owns; the build reads their public members (build/members.ts). */
export const LIVE_CLASSES: Readonly<Record<string, string>> = {
	ModelRegistry: `${CA}/config/model-registry.ts`,
	SessionManager: `${CA}/session/session-manager.ts`,
	AgentSession: `${CA}/session/agent-session.ts`,
};

const ENGINE = "starts or drives omp's own engine";

/** Texts that are ahead of the pinned commit: a file under src/ has the one of 19.9.1. They go when the pin moves. */
export const LATER_TEXTS: Readonly<Record<string, string>> = {
	[`${CA}/eval/js/shared/prelude.txt`]: "replace/eval-prelude.txt",
};

/** Files whose tool classes become proxies of omb's tools; their schemas, details and helpers stay. */
const TOOL_FILES = [
	"edit/index",
	"goals/tools/goal-tool",
	"lsp/tool",
	"task/index",
	"tools/ask",
	"tools/ast-edit",
	"tools/ast-grep",
	"tools/bash",
	"tools/checkpoint",
	"tools/context-notes",
	"tools/debug",
	"tools/eval",
	"tools/gh",
	"tools/gl",
	"tools/glob",
	"tools/grep",
	"tools/jfind/index",
	"tools/learn",
	"tools/manage-skill",
	"tools/memory-edit",
	"tools/memory-recall",
	"tools/memory-reflect",
	"tools/memory-retain",
	"tools/read",
	"tools/security-scan",
	"tools/think",
	"tools/todo",
	"tools/vibe",
	"tools/video-read",
	"tools/wait",
	"tools/write",
	"tools/yield",
];
const TOOLS: Record<string, PruneRule> = Object.fromEntries(
	TOOL_FILES.map(name => [`${CA}/${name}.ts`, { drop: ["*Tool"], tools: true, reason: "omb runs its own tools" }]),
);

export const PRUNE: Readonly<Record<string, PruneRule>> = {
	...TOOLS,
	...PROVIDER_RULES,
	[`${CA}/thread/services/model-registry-mirror.ts`]: { drop: [], expose: ["workerFetch"], reason: "requests of extensions cross the same way" },
	[`${CA}/web/search/index.ts`]: { tools: true, drop: ["*Tool", "runSearchQuery", "webSearchCustomTool", "getSearchTools"], reason: "omb runs its own tools" },
	[`${CA}/session/settings.ts`]: {
		edits: [
			[
				"effect(cfgProvidersMaxInFlightRequests, limits =>\n\tconfigureProviderMaxInFlightRequests(normalizeProviderMaxInFlightRequests(limits)),\n);",
				"",
			],
			["installDaemonProviderSlotBroker();", ""],
			["effect(cfgProvidersAntigravityCliConversationSweep, enabled => configureAgyConversationSweep(enabled));", ""],
		],
		reason: "these settings act on providers, which omb runs",
	},
	[`${CA}/config/model-registry.ts`]: { replace: { ModelRegistry: "replace/model-registry.ts" }, reason: "omb owns the registry" },
	[`${CA}/session/agent-session.ts`]: { replace: { AgentSession: "replace/agent-session.ts" }, reason: "omb runs sessions" },
	[`${CA}/sdk.ts`]: {
		drop: ["loadCliExtensionProviders", "discoverMCPServers", "createAutoLearnCaptureRunner", "buildSystemPrompt", "discoverAuthStorage"],
		replace: { createAgentSession: "replace/create-agent-session.ts" },
		expose: ["createCustomToolsExtension", "createFileCustomToolsExtension", "isCustomTool"],
		reason: ENGINE,
	},
	[`${CA}/extensibility/extensions/runner.ts`]: {
		edits: [
			[
				"			...this.createContext(),\n",
				"			...this.#withoutLive(),\n" +
					"			get model() {\n				return getModel();\n			},\n" +
					"			get sessionModes() {\n				return getSessionModes();\n			},\n",
			],
			[
				"	createCommandContext(extensionPath?: string): ExtensionCommandContext {\n",
				"	#withoutLive(): Omit<ExtensionContext, \"model\" | \"sessionModes\" | \"skills\"> {\n" +
					"		const context = this.createContext();\n" +
					"		const names = Object.keys(context).filter(name => !LIVE.has(name)) as (keyof ExtensionContext)[];\n" +
					"		return Object.fromEntries(names.map(name => [name, context[name]])) as never;\n" +
					"	}\n" +
					"	createCommandContext(extensionPath?: string): ExtensionCommandContext {\n" +
					"		const getModel = this.#getModel;\n" +
					"		const getSessionModes = () => (this.agent.kind === \"sub\" ? undefined : this.#sessionModes);\n",
			],
			[
				"		const bound: ExtensionUIContext = Object.create(ui, {\n",
				"		const named = (ui as { named?(owner: string): ExtensionHostUIContext }).named?.(owner) ?? ui;\n" +
					"		const bound: ExtensionUIContext = Object.create(named, {\n",
			],
			[
				"export class ExtensionRunner {\n",
				"const LIVE: ReadonlySet<string> = new Set([\"model\", \"sessionModes\", \"skills\"]);\nexport class ExtensionRunner {\n",
			],
		],
		reason: "the spread reads the model and the skills in omb for every command, also for one that uses neither; omb names the extension that asks",
	},
	[`${CA}/extensibility/extensions/loader.ts`]: {
		edits: [
			[
				"		return this.runtime.sendUserMessage(content, options);",
				"		return (this.runtime.sendUserMessage as (...args: unknown[]) => Promise<void>)(content, options, this.extension.path);",
			],
		],
		reason: "omb says from which extension a message is",
	},
	[`${CA}/extensibility/plugins/legacy-pi-compat.ts`]: {
		edits: [
			[
				"	return getResolvedSpecifier(remappedSpecifier);",
				"	if (USE_BUNDLED_PI_MODULES && /^@oh-my-pi\\/pi-(?:coding-agent|catalog)\\//.test(remappedSpecifier))\n" +
					"		return legacyPiPackageRootOverrides[remappedSpecifier.replace(/\\.[jt]s$/, \"\")] ?? bundledModuleVirtualSpecifier(remappedSpecifier);\n" +
					"	return getResolvedSpecifier(remappedSpecifier);",
			],
			[
				"	const resolved = Bun.resolveSync(specifier, import.meta.dir);",
				'	throw new (require("omb-engine") as { MissingModuleError: new (key: string) => Error }).MissingModuleError(specifier);\n\tconst resolved = "";',
			],
			[
				"			return commonJsGraphModulePaths.has(graphPath) ? evaluateGraphCommonJs(graphPath) : nativeRequire(specifier);",
				"			if (commonJsGraphModulePaths.has(graphPath)) (globalThis as { __ombCheckFile?(file: string, by?: string): void }).__ombCheckFile?.(graphPath, modulePath);\n\t\t\treturn commonJsGraphModulePaths.has(graphPath) ? evaluateGraphCommonJs(graphPath) : nativeRequire(specifier);",
			],
			[
				'		const source = rewriteExtensionSpecifiersFromCache(fs.readFileSync(targetPath, "utf8"), modulePath);',
				'		(globalThis as { __ombCheckFile?(file: string): void }).__ombCheckFile?.(targetPath);\n\t\tconst source = rewriteExtensionSpecifiersFromCache(fs.readFileSync(targetPath, "utf8"), modulePath);',
			],
			[
				"		throw new Error(`omp:legacy-pi-shim: no bundled module registered for ${moduleKey}`);",
				'		throw new (require("omb-engine") as { MissingModuleError: new (key: string) => Error }).MissingModuleError(moduleKey);',
			],
		],
		reason: "a module the bundle leaves out fails by name instead of loading a copy installed beside the extension or beside this program; the guard sees what is read late",
	},
	[`${CA}/thread/rpc.ts`]: {
		edits: [['workerThreadsCache = require("node:worker_threads")', 'workerThreadsCache = require("omb-reply-port")']],
		reason: "a blocking call waits on a pipe, not on shared memory",
	},
	[`${CA}/tools/browser.ts`]: {
		keep: ["buildAriaSnapshotScript", "parseAriaRefSelector", "cmuxSnapshotToObservation", "mapWaitUntil", "serializeEval"],
		reason: ENGINE,
	},
	[`${CA}/tools/computer.ts`]: { keep: [], reason: ENGINE },
	[`${CA}/tools/computer/supervisor.ts`]: { keep: [], reason: ENGINE },
	[`${CA}/tools/eval-backends.ts`]: { keep: [], reason: ENGINE },
	[`${CA}/main.ts`]: {
		keep: ["writeStartupNotice", "writeStartupWarning", "readPipedInput", "buildModelScopeNotification", "SessionResolutionError", "toSessionScopedModels", "normalizeContinueSessionArgs"],
		reason: ENGINE,
	},
	[`${CA}/modes/index.ts`]: { drop: [], dropStars: ["./interactive-mode", "./rpc/rpc-client"], reason: ENGINE },
	[`${CA}/task/executor.ts`]: {
		drop: [
			"collectIrcPeerRoster",
			"createMCPProxyTools",
			"recordMCPToolGrants",
			"followMCPTools",
			"observeSubagentRun",
			"attachIrcWakeTurnMonitor",
			"finalizeSubagentLifecycle",
			"runSubagentFollowUpTurn",
			"runFollowUpTurnOnThisThread",
			"replayRevivedAgentStart",
			"runSubprocess",
			"subagentRunRequest",
			"runSubagentRunRequest",
		],
		reason: ENGINE,
	},
	[`${CA}/tools/registry.ts`]: { drop: ["createTools", "resolveBuiltinToolPlan", "createToolCommandState"], reason: ENGINE },
	[`${CA}/extensibility/custom-commands/loader.ts`]: {
		// omb finds the files and has the bundled commands itself.
		edits: [["await discoverCustomCommands({ cwd, agentDir })", "(options as { paths?: undefined }).paths ? (options as any) : await discoverCustomCommands({ cwd, agentDir })"]],
		drop: [],
		locals: { loadBundledCommands: "function loadBundledCommands(_api: unknown): LoadedCustomCommand[] {\n\treturn [];\n}" },
		reason: "omb lists the modules and runs the bundled commands",
	},
	[`${CA}/tools/file-write-fallback.ts`]: {
		append: `
async function consult(handlers: readonly any[], request: any): Promise<boolean> {
	for (const handler of Array.from(handlers)) {
		try {
			if (await handler(request)) return true;
		} catch (error) {
			logger.warn("File fallback handler threw; trying next handler", { dst: request.dst, error: String(error) });
		}
	}
	return false;
}
export const consultWriteFallbacks = (request: any): Promise<boolean> => consult(fallbackHandlers, request);
export const consultDeleteFallbacks = (request: any): Promise<boolean> => consult(deleteFallbackHandlers, request);
`,
		reason: "omb does the write and asks only the handlers",
	},
};

/**
 * `@oh-my-pi/pi-coding-agent/<subpath>` modules an extension can import: those that upstream's documents, examples,
 * bundled extensions, legacy-pi-compat and extension tests import, as far as they work without the engine.
 */
export const DOCUMENTED_SUBPATHS: readonly string[] = [
	"async",
	"async/job-control",
	"autolearn/settings",
	"autoresearch/storage",
	"cli/args",
	"cli/extension-flags",
	"cli/initial-message",
	"config",
	"config/keybindings/key-id",
	"config/keybindings/keybindings",
	"config/model-registry",
	"config/registry",
	"config/settings",
	"discovery",
	"discovery/helpers",
	"eval/js/shared/indirect-eval",
	"eval/js/shared/runtime",
	"eval/js/worker-core",
	"eval/js/worker-protocol",
	"export/custom-share",
	"extensibility/custom-commands/bundled/annotate",
	"extensibility/custom-commands/bundled/annotate/annotation-types",
	"extensibility/custom-commands/bundled/annotate/api",
	"extensibility/custom-commands/bundled/annotate/command",
	"extensibility/custom-commands/bundled/annotate/draft-store",
	"extensibility/custom-commands/bundled/annotate/fullscreen",
	"extensibility/custom-commands/bundled/annotate/text-review",
	"extensibility/custom-commands/bundled/annotate/text-source",
	"extensibility/custom-commands/bundled/ci-green",
	"extensibility/custom-commands/bundled/review",
	"extensibility/custom-commands/bundled/review/diff",
	"extensibility/custom-commands/bundled/review/target",
	"extensibility/custom-commands/loader",
	"extensibility/custom-commands/types",
	"extensibility/custom-tools/loader",
	"extensibility/extensions",
	"extensibility/extensions/async-jobs",
	"extensibility/extensions/flags",
	"extensibility/extensions/load-errors",
	"extensibility/extensions/loader",
	"extensibility/extensions/render-types",
	"extensibility/extensions/runner",
	"extensibility/extensions/types",
	"extensibility/extensions/wrapper",
	"extensibility/hooks",
	"extensibility/hooks/loader",
	"extensibility/hooks/tool-wrapper",
	"extensibility/hooks/types",
	"extensibility/legacy-pi-ai-shim",
	"extensibility/legacy-pi-coding-agent-shim",
	"extensibility/legacy-typebox",
	"extensibility/module-path",
	"extensibility/plugins/legacy-pi-compat",
	"extensibility/plugins/loader",
	"extensibility/plugins/manager",
	"extensibility/plugins/marketplace",
	"extensibility/plugins/marketplace/manager",
	"extensibility/plugins/types",
	"extensibility/slash-commands",
	"extensibility/utils",
	"goals",
	"goals/guided-interview",
	"internal-urls",
	"internal-urls/agent-protocol",
	"internal-urls/registry-helpers",
	"internal-urls/router",
	"judgment",
	"mcp/config-writer",
	"memory-backend/types",
	"modes/rpc/rpc-frame",
	"modes/view-model/overlays/hook-editor",
	"modes/warp-events",
	"registry/agent-registry",
	"registry/persisted-agents",
	"sdk",
	"secrets/message-transform",
	"secrets/obfuscator",
	"session/agent-session",
	"session/auth-storage",
	"session/messages",
	"session/session-entries",
	"session/session-loader",
	"session/session-manager",
	"session/session-storage",
	"slash-commands/helpers/active-oauth-account",
	"task/session-observer-registry",
	"thinking/levels",
	"tools",
	"tools/bash",
	"tools/browser/run-output",
	"tools/browser/selector-wait",
	"tools/browser/tab-worker",
	"tools/eval",
	"tools/gh",
	"tools/gh-pr-diff",
	"tools/github-cache",
	"tools/glab-mr",
	"tools/output-meta",
	"tools/prelude-arguments",
	"tools/streaming-output",
	"tools/tool-commands",
	"ui/composer/vim",
	"ui/overlays/panels/annotation-review-model",
	"ui/theme/service",
	"utils/event-bus",
	"utils/external-editor",
	"utils/fuzzy",
	"utils/github",
	"utils/gitlab",
	"utils/lang-from-path",
	"utils/ttyid",
	"web/search/providers/duckduckgo",
	"web/search/providers/firecrawl",
	"web/search/providers/tinyfish",
	"web/search/providers/xai",
];
