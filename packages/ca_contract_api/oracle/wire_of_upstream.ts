/**
 * Records messages and configurations of MCP, LSP and the daemon, and calls of the functions beside them.
 *
 * <omb>/scripts/offline .. bun wire_of_upstream.ts <omb>/packages/ca_contract_api/fixtures [how many times more]
 *
 * `members:T` has a `T` as upstream's type declares it, in the order of the declaration. `wire:T` has one with its members
 * in any order, unknown members between them and `null` for some that may be missing. The result of both is what
 * `JSON.stringify` makes of the value. `tsc` checks that each sample names every member of upstream's type.
 */
import "./scratch_only";
import * as daemon from "@oh-my-pi/pi-coding-agent/daemon/protocol";
import type * as units from "@oh-my-pi/pi-coding-agent/daemon/daemon-types";
import type * as widgets from "@oh-my-pi/pi-coding-agent/job-widgets/types";
import { TOOL_CALL_MARK, TOOLS_SOURCE_ID } from "@oh-my-pi/pi-coding-agent/job-widgets/types";
import * as mux from "@oh-my-pi/pi-coding-agent/lsp/mux/protocol";
import type { LspStartupServerInfo } from "@oh-my-pi/pi-coding-agent/lsp";
import { LSP_STARTUP_EVENT_CHANNEL, type LspStartupEvent } from "@oh-my-pi/pi-coding-agent/lsp/startup-events";
import * as lsp from "@oh-my-pi/pi-coding-agent/lsp/types";
import { MCPTool } from "@oh-my-pi/pi-coding-agent/mcp/tool-bridge";
import { RequestIdAllocator } from "@oh-my-pi/pi-coding-agent/mcp/request-id";
import * as status from "@oh-my-pi/pi-coding-agent/mcp/startup-events";
import * as mcp from "@oh-my-pi/pi-coding-agent/mcp/types";
import type * as hub from "@oh-my-pi/pi-coding-agent/registry/agent-hub-types";
import { Calls, Dice } from "./calls";

const out = process.argv[2]!;
const more = Number(process.argv[3] ?? 1);
const calls = new Calls();
const dice = new Dice(11);

/** `T` with every member named, those that may be missing as `undefined`. */
type Full<T> = T extends unknown ? { [K in keyof Required<T>]: T[K] } : never;

// ---- random values ------------------------------------------------------------------------------
let nulls = false;
const opt = <T>(make: () => T): T | undefined => {
	if (dice.below(3) !== 0) return make();
	return nulls && dice.below(3) === 0 ? (null as T) : undefined;
};
const list = <T>(make: () => T, most = 2): T[] => Array.from({ length: dice.below(most + 1) }, make);
const TEXTS = ["", "a", "x y", "é😀", 'q"\\', "line\nnext\ttab", "/work/dir", "\u2028", "\u0001", "10", "$x"];
const text = () => dice.pick(TEXTS);
const NUMBERS = [0, 1, 2, 17, -1, 1.5, 1e21, 5e-324, 123456789012, 0.1, 1767225600000, 9007199254740991];
const num = () => dice.pick(NUMBERS);
const bool = () => dice.below(2) === 0;
const texts = () => list(text);
const map = <T>(make: () => T): Record<string, T> => Object.fromEntries(list(() => [dice.pick(["A", "b", "10", "2", "file:///a.ts", "é"]), make()], 3));
const json = (depth = 2): unknown =>
	dice.pick<() => unknown>([() => null, bool, num, text, () => (depth > 0 ? list(() => json(depth - 1)) : []), () => (depth > 0 ? map(() => json(depth - 1)) : {})])();
const bag = () => map(() => json(1));
const never = () => ({}) as Record<string, never>;

/** Objects whose names are data: an unknown member there would be an entry of another type. */
const MAPS = new Set(["env", "headers", "spawnEnv", "changes", "caps", "changeAnnotations", "arguments"]);
const mix = (value: unknown, key = ""): unknown => {
	if (Array.isArray(value)) return value.map(v => mix(v));
	if (typeof value !== "object" || value === null) return value;
	const members = Object.entries(value).map(([k, v]) => [k, mix(v, k)] as [string, unknown]);
	if (!MAPS.has(key) && dice.below(2) === 0) members.push([dice.pick(["zz", "x-extra", "0", "17", "rest", "ünï", "Type"]), json(1)]);
	if (dice.below(2) === 0) for (let i = members.length - 1; i > 0; i--) {
		const j = dice.below(i + 1);
		[members[i], members[j]] = [members[j]!, members[i]!];
	}
	return Object.fromEntries(members);
};

/** Records samples of a type. `whole` says that it is always an object with its own members. */
const record = (name: string, make: () => unknown, whole = true): void => {
	for (let i = 0; i < 2 * more; i++) {
		if (whole) {
			nulls = false;
			const plain = JSON.parse(JSON.stringify(make()));
			calls.add(`members:${name}`, [plain], plain);
		}
		nulls = true;
		const mixed = JSON.parse(JSON.stringify(mix(JSON.parse(JSON.stringify(make())))));
		calls.add(`wire:${name}`, [mixed], mixed);
	}
};

// ---- MCP ----------------------------------------------------------------------------------------
{
	const id = () => dice.pick<string | number>([1, 0, -5, 1.5, 9007199254740991, "1", "", "a-b", "18f2a"]);
	const request = (): Full<mcp.JsonRpcRequest> => ({ jsonrpc: "2.0", id: id(), method: text(), params: opt(bag) });
	const notification = (): Full<mcp.JsonRpcNotification> => ({ jsonrpc: "2.0", method: text(), params: opt(bag) });
	const error = (): Full<mcp.JsonRpcError> => ({ code: num(), message: text(), data: opt(json) });
	const response = (): Full<mcp.JsonRpcResponse> => ({ jsonrpc: "2.0", id: id(), result: opt(json), error: opt(error) });
	const lspRequest = (): Full<lsp.LspJsonRpcRequest> => ({ jsonrpc: "2.0", id: id(), method: text(), params: json() });
	const lspNotification = (): Full<lsp.LspJsonRpcNotification> => ({ jsonrpc: "2.0", method: text(), params: opt(json) });
	const lspResponse = (): Full<lsp.LspJsonRpcResponse> => ({ jsonrpc: "2.0", id: opt(id), result: opt(json), error: opt(error) });
	record("JsonRpcId", id, false);
	record("JsonRpcRequest", request);
	record("JsonRpcRequest", lspRequest);
	record("JsonRpcNotification", notification);
	record("JsonRpcNotification", lspNotification);
	record("JsonRpcError", error);
	record("JsonRpcResponse", response);
	record("JsonRpcResponse", lspResponse);
	record("JsonRpcMessage", () => dice.pick<() => mcp.JsonRpcMessage>([request, notification, response])(), false);

	const auth = (): Full<mcp.MCPAuthConfig> => ({
		type: dice.pick(["oauth", "apikey"]), credentialId: opt(text), tokenUrl: opt(text), clientId: opt(text), clientSecret: opt(text), resource: opt(text),
	});
	type Oauth = NonNullable<mcp.MCPStdioServerConfig["oauth"]>;
	const oauth = (): Full<Oauth> => ({
		clientId: opt(text), clientSecret: opt(text), scope: opt(text), redirectUri: opt(text), callbackPort: opt(num), callbackPath: opt(text), prompt: opt(text),
	});
	type Shared = Omit<mcp.MCPHttpServerConfig, "type" | "url" | "headers" | "headerPolicy">;
	const shared = (): Full<Shared> => ({
		enabled: opt(bool), timeout: opt(num), requestIdFormat: opt(() => dice.pick(["string", "number"])), instructions: opt(bool),
		platforms: opt(() => list(() => dice.pick(["linux", "darwin", "win32"]))), auth: opt(auth), oauth: opt(oauth),
	});
	const stdio = (): Full<mcp.MCPStdioServerConfig> => ({
		...shared(), type: opt(() => "stdio"), command: text(), args: opt(texts), env: opt(() => map(text)), envPolicy: opt(() => "literal"), envLiteralKeys: opt(texts), cwd: opt(text),
	});
	const http = (): Full<mcp.MCPHttpServerConfig> => ({ ...shared(), type: "http", url: text(), headers: opt(() => map(text)), headerPolicy: opt(() => "origin-locked") });
	const sse = (): Full<mcp.MCPSseServerConfig> => ({ ...shared(), type: "sse", url: text(), headers: opt(() => map(text)), headerPolicy: opt(() => "origin-locked") });
	const server = () => dice.pick<() => mcp.MCPServerConfig>([stdio, http, sse])();
	const file = (): Full<mcp.MCPConfigFile> => ({ $schema: opt(text), mcpServers: opt(() => map(server)), disabledServers: opt(texts), enabledServers: opt(texts) });
	record("McpAuthConfig", auth);
	record("McpOauthConfig", oauth);
	record("McpServerOptions", shared);
	record("McpStdioServerConfig", stdio);
	record("McpRemoteServerConfig", http);
	record("McpRemoteServerConfig", sse);
	record("McpServerConfig", server, false);
	record("McpServerConfig", () => dice.pick<unknown>([{ type: "http" }, { url: "x" }, { type: "ws", url: "x" }, "odd", 3, null, [1], { command: 4 }]), false);
	record("McpConfigFile", file);

	const icon = (): Full<mcp.MCPIcon> => ({ src: text(), mimeType: opt(text), sizes: opt(texts), theme: opt(() => dice.pick(["light", "dark", "sepia" as "dark"])) });
	const icons = () => list(icon);
	const implementation = (): Full<mcp.MCPImplementation> => ({ name: text(), title: opt(text), version: text(), description: opt(text), websiteUrl: opt(text), icons: opt(icons) });
	const listed = () => ({ listChanged: opt(bool) });
	const client = (): Full<mcp.MCPClientCapabilities> => ({
		roots: opt(listed), sampling: opt(never), elicitation: opt(() => ({ form: opt(never), url: opt(never) })), experimental: opt(bag),
	});
	const offered = (): Full<mcp.MCPServerCapabilities> => ({
		tools: opt(listed), resources: opt(() => ({ subscribe: opt(bool), listChanged: opt(bool) })), prompts: opt(listed), logging: opt(never), experimental: opt(bag),
	});
	const root = (): Full<mcp.MCPRoot> => ({ uri: text(), name: opt(text) });
	record("McpIcon", icon);
	record("McpImplementation", implementation);
	record("McpClientCapabilities", client);
	record("McpServerCapabilities", offered);
	record("McpInitializeParams", (): Full<mcp.MCPInitializeParams> => ({ protocolVersion: text(), capabilities: client(), clientInfo: implementation() }));
	record("McpInitializeResult", (): Full<mcp.MCPInitializeResult> => ({ protocolVersion: text(), capabilities: offered(), serverInfo: implementation(), instructions: opt(text) }));
	record("McpRoot", root);

	const annotations = (): Full<mcp.MCPToolAnnotations> => ({ title: opt(text), readOnlyHint: opt(bool), destructiveHint: opt(bool), idempotentHint: opt(bool), openWorldHint: opt(bool) });
	const execution = (): Full<mcp.MCPToolExecution> => ({ taskSupport: opt(() => dice.pick(["forbidden", "optional", "required", "later" as "optional"])) });
	const tool = (): Full<mcp.MCPToolDefinition> => ({
		name: text(), title: opt(text), description: opt(text), icons: opt(icons), inputSchema: { type: "object", properties: opt(bag), required: opt(texts), additionalProperties: false },
		outputSchema: opt(bag), execution: opt(execution), annotations: opt(annotations), _meta: opt(bag),
	});
	const content = () => dice.pick<() => mcp.MCPToolCallResult["content"][number]>([
		() => ({ type: "text", text: text() }), () => ({ type: "image", data: text(), mimeType: text() }), () => ({ type: "audio", data: text(), mimeType: text() }),
		() => ({ type: "resource", resource: { uri: text(), mimeType: opt(text), text: opt(text), blob: opt(text) } }), () => ({ type: "video", odd: 1 }) as never,
	])();
	record("McpToolAnnotations", annotations);
	record("McpToolExecution", execution);
	record("McpToolDefinition", tool);
	record("McpToolsListResult", (): Full<mcp.MCPToolsListResult> => ({ tools: list(tool), nextCursor: opt(text) }));
	record("McpToolCallParams", (): Full<mcp.MCPToolCallParams> => ({ name: text(), arguments: opt(bag) }));
	record("McpAuthChallenge", (): Full<mcp.MCPAuthChallenge> => ({ wwwAuthenticate: texts() }));
	record("McpToolCallResult", (): Full<mcp.MCPToolCallResult> => ({ content: list(content), isError: opt(bool), structuredContent: opt(json), _meta: opt(bag) }));

	const about = (): Full<mcp.MCPAnnotations> => ({ audience: opt(() => list(() => dice.pick(["user", "assistant", "robot" as "user"]))), priority: opt(num), lastModified: opt(text) });
	const resource = (): Full<mcp.MCPResource> => ({ uri: text(), name: text(), title: opt(text), description: opt(text), mimeType: opt(text), size: opt(num), annotations: opt(about) });
	const template = (): Full<mcp.MCPResourceTemplate> => ({ uriTemplate: text(), name: text(), title: opt(text), description: opt(text), mimeType: opt(text), annotations: opt(about) });
	const item = (): Full<mcp.MCPResourceContentItem> => ({ uri: text(), mimeType: opt(text), text: opt(text), blob: opt(text) });
	record("McpAnnotations", about);
	record("McpListedResource", resource);
	record("McpResourceTemplate", template);
	record("McpResourcesListResult", (): Full<mcp.MCPResourcesListResult> => ({ resources: list(resource), nextCursor: opt(text) }));
	record("McpResourceTemplatesListResult", (): Full<mcp.MCPResourceTemplatesListResult> => ({ resourceTemplates: list(template), nextCursor: opt(text) }));
	record("McpResourceContentItem", item);
	record("McpResourceReadResult", (): Full<mcp.MCPResourceReadResult> => ({ contents: list(item) }));
	record("McpResourceParams", (): Full<mcp.MCPResourceReadParams> => ({ uri: text() }));
	record("McpResourceParams", (): Full<mcp.MCPResourceSubscribeParams> => ({ uri: text() }));

	const argument = (): Full<mcp.MCPPromptArgument> => ({ name: text(), description: opt(text), required: opt(bool) });
	const prompt = (): Full<mcp.MCPPrompt> => ({ name: text(), title: opt(text), description: opt(text), arguments: opt(() => list(argument)) });
	const message = (): Full<mcp.MCPPromptMessage> => ({ role: dice.pick(["user", "assistant"]), content: dice.pick<() => mcp.MCPPromptMessage["content"]>([content as never, () => list(content) as never])() });
	record("McpPromptArgument", argument);
	record("McpPrompt", prompt);
	record("McpPromptsListResult", (): Full<mcp.MCPPromptsListResult> => ({ prompts: list(prompt), nextCursor: opt(text) }));
	record("McpPromptMessage", message);
	record("McpGetPromptParams", (): Full<mcp.MCPGetPromptParams> => ({ name: text(), arguments: opt(() => map(text)) }));
	record("McpGetPromptResult", (): Full<mcp.MCPGetPromptResult> => ({ description: opt(text), messages: list(message) }));

	const event = () => dice.pick<() => status.McpConnectionStatusEvent>([
		() => ({ type: "connecting", serverNames: texts() }), () => ({ type: "reconnecting", serverName: text() }), () => ({ type: "connected", serverName: text(), warning: opt(text) }),
		() => ({ type: "disconnected", serverName: text() }), () => ({ type: "failed", serverName: text(), error: text(), sourcePath: opt(text) }),
	])();
	record("McpConnectionStatusEvent", event);

	// Tools as careless servers list them: the wrong things are in places that omp does not look at.
	const odd = <T>(good: () => T): unknown => dice.pick<() => unknown>([good, () => undefined, () => null, () => 5, () => "odd", () => [1, {}], () => ({ src: 1, title: 2 })])();
	const careless = (): unknown => dice.below(12) === 0 ? dice.pick<unknown>([null, 7, "tool", []]) : {
		name: dice.pick<unknown>(["a", "b_c", "d", "e", undefined, 5]), title: odd(text), description: dice.pick([undefined, "", "what it does"]), icons: odd(() => [icon(), { src: 3 }, icon()]),
		inputSchema: dice.pick<unknown>([undefined, { type: "object" }, { type: "object", properties: { a: {} } }]), execution: odd(() => ({ taskSupport: odd(text) })),
		annotations: dice.pick<unknown>([undefined, null, { readOnlyHint: true, title: 5, openWorldHint: "yes" }, { title: [], readOnlyHint: false }, { idempotentHint: true }]), _meta: odd(bag), zz: odd(text),
	};
	for (let i = 0; i < 60 * more; i++) {
		const tools = JSON.parse(JSON.stringify(list(careless, 4))) as mcp.MCPToolDefinition[];
		const shown: unknown[] = [];
		for (const definition of tools) {
			try {
				const made = new MCPTool({ name: "srv" } as mcp.MCPServerConnection, definition);
				if (typeof made.mcpToolName === "string") shown.push([made.mcpToolName, made.description, made.mcpReadOnlyHint ?? null]);
			} catch {}
		}
		calls.add("MCPTool", [tools], [shown, tools.length - shown.length]);
	}

	for (let i = 0; i < 40 * more; i++) {
		calls.call("toJsonRpcError", mcp.toJsonRpcError, dice.pick<unknown>([null, "text", 3, [], { code: num(), message: text() }, { code: "1", message: "m" }, { code: 1 }, { message: "m", code: 4, data: 1 }, bag()]));
		const code = dice.pick<unknown>([undefined, "ENOENT", num()]);
		const failure = Object.assign(new Error(text()), code === undefined ? {} : { code });
		calls.add("jsonRpcFailure", [failure.message, typeof code === "number" ? code : null], mcp.toJsonRpcError(failure));
		const formats = list(() => dice.pick([null, "string", "number"] as const), 6);
		const ids = new RequestIdAllocator();
		calls.add("RequestIdAllocator", [formats], formats.map(f => {
			const next = ids.next(f ?? undefined);
			return typeof next === "string" ? (/^[0-9a-f]{16}$/.test(next) ? "text" : "odd") : next;
		}));
	}
	for (let i = 0; i < 120 * more; i++) {
		calls.call("isMcpConnectionStatusEvent", status.isMcpConnectionStatusEvent, dice.pick<() => unknown>([
			event, json, () => ({
				type: dice.pick<unknown>(["connecting", "reconnecting", "connected", "disconnected", "failed", "other", 1]), serverName: dice.pick<unknown>(["a", 1, undefined]),
				serverNames: dice.pick<unknown>([undefined, "a", ["a", 3], ["a"], []]), warning: dice.pick<unknown>([undefined, null, "w", 2]), error: dice.pick<unknown>(["e", undefined, null]),
				sourcePath: dice.pick<unknown>([undefined, null, "/p", 42]),
			}),
		])());
	}

	// The home directory stands only where it is shortened: its length is not the same on every machine.
	const home = process.env.HOME!;
	const pieces = ["alpha", "server", " ", "\t", "\r\n", "\n", "\x1b[31mred\x1b[0m", "\x07", "é", "日本語", "😀", "x".repeat(37), "https://a.b/c ", ` ${home}/cfg `, `=${home}:`, `(${home})`, `\`${home}/a\\b\``, "ENOENT", "~/x\\y", ".", "...", " **bold** "];
	const phrase = () => dice.text(pieces, 6);
	const path = () => dice.pick([`${home}/.omp/agent/mcp.json`, `${home}`, "/etc/mcp.json", "", `${home}/a b\\c/d.json`, `/opt/${"long/".repeat(20)}mcp.json`]);
	const failed = () => ({ serverName: phrase(), error: phrase(), sourcePath: dice.below(2) ? path() : undefined });
	for (let i = 0; i < 90 * more; i++) {
		calls.call("sanitizeMcpStatusText", status.sanitizeMcpStatusText, phrase(), dice.pick([0, 1, 2, 10, 40, 80]));
		calls.call("formatMCPLoginWarning", status.formatMCPLoginWarning, phrase(), phrase());
		calls.call("formatMCPConnectingMessage", status.formatMCPConnectingMessage, list(phrase, 3));
		calls.call("formatMCPConnectionStatusMessage", status.formatMCPConnectionStatusMessage, { pendingServers: list(phrase), connectedServers: list(phrase), failedServers: list(failed) });
	}
}

// ---- LSP ----------------------------------------------------------------------------------------
{
	const position = (): Full<lsp.Position> => ({ line: num(), character: num() });
	const range = (): Full<lsp.Range> => ({ start: position(), end: position() });
	const location = (): Full<lsp.Location> => ({ uri: text(), range: range() });
	const diagnostic = (): Full<lsp.Diagnostic> => ({
		range: range(), severity: opt(() => dice.pick([1, 2, 3, 4])), code: opt(() => dice.pick<string | number>([2304, "E0308"])), codeDescription: opt(() => ({ href: text() })), source: opt(text), message: text(),
		tags: opt(() => [1, 2]), relatedInformation: opt(() => list((): Full<lsp.DiagnosticRelatedInformation> => ({ location: location(), message: text() }), 1)), data: opt(json),
	});
	const versioned = () => dice.pick([null, 0, 7]);
	record("LspPosition", position);
	record("LspRange", range);
	record("LspLocation", location);
	record("LspLocationLink", (): Full<lsp.LocationLink> => ({ originSelectionRange: opt(range), targetUri: text(), targetRange: range(), targetSelectionRange: range() }));
	record("LspDiagnostic", diagnostic);
	record("LspPublishedDiagnostics", (): Full<lsp.PublishedDiagnostics> => ({ diagnostics: list(diagnostic), version: versioned() }));
	record("LspPublishDiagnosticsParams", (): Full<lsp.PublishDiagnosticsParams> => ({ uri: text(), diagnostics: list(diagnostic), version: dice.pick([undefined, null, 3]) }));

	const edit = (): Full<lsp.AnnotatedTextEdit> => ({ range: range(), newText: text(), insertTextFormat: opt(() => dice.pick([1, 2])), annotationId: opt(text) });
	const newFile = (): Full<lsp.CreateFileOptions> & Full<lsp.RenameFileOptions> => ({ overwrite: opt(bool), ignoreIfExists: opt(bool) });
	const documentEdit = (): Full<lsp.TextDocumentEdit> => ({ textDocument: { uri: text(), version: dice.pick([undefined, null, 3]) }, edits: list(edit) });
	const create = (): Full<lsp.CreateFile> => ({ kind: "create", uri: text(), options: opt(newFile) });
	const rename = (): Full<lsp.RenameFile> => ({ kind: "rename", oldUri: text(), newUri: text(), options: opt(newFile) });
	const remove = (): Full<lsp.DeleteFile> => ({ kind: "delete", uri: text(), options: opt((): Full<lsp.DeleteFileOptions> => ({ recursive: opt(bool), ignoreIfNotExists: opt(bool) })) });
	const change = () => dice.pick<() => lsp.DocumentChange>([documentEdit, create, rename, remove])();
	const workspaceEdit = (): Full<lsp.WorkspaceEdit> => ({
		changes: opt(() => map(() => list(edit, 1))), documentChanges: opt(() => list(change)), changeAnnotations: opt(() => map(() => ({ label: text(), needsConfirmation: opt(bool), description: opt(text) }))),
	});
	record("LspTextEdit", edit);
	record("LspTextDocumentIdentifier", (): Full<lsp.TextDocumentIdentifier> => ({ uri: text() }));
	record("LspVersionedTextDocumentIdentifier", (): Full<lsp.VersionedTextDocumentIdentifier> => ({ uri: text(), version: versioned() }));
	record("LspOptionalVersionedTextDocumentIdentifier", (): Full<lsp.OptionalVersionedTextDocumentIdentifier> => ({ uri: text(), version: dice.pick([undefined, null, 3]) }));
	record("LspTextDocumentEdit", documentEdit);
	record("LspCreateFile", create);
	record("LspRenameFile", rename);
	record("LspDeleteFile", remove);
	record("LspDocumentChange", change, false);
	record("LspWorkspaceEdit", workspaceEdit);

	const command = (): Full<lsp.Command> => ({ title: text(), command: text(), arguments: opt(() => list(json)) });
	record("LspCommand", command);
	record("LspCodeAction", (): Full<lsp.CodeAction> => ({
		title: text(), kind: opt(text), diagnostics: opt(() => list(diagnostic, 1)), isPreferred: opt(bool), disabled: opt(() => ({ reason: text() })), edit: opt(workspaceEdit), command: opt(command), data: opt(json),
	}));
	record("LspCodeActionContext", (): Full<lsp.CodeActionContext> => ({ diagnostics: list(diagnostic, 1), only: opt(texts), triggerKind: opt(() => dice.pick([1, 2])) }));

	const symbol = (depth = 2): Full<lsp.DocumentSymbol> => ({
		name: text(), detail: opt(text), kind: dice.pick([1, 12, 26]), tags: opt(() => [1]), deprecated: opt(bool), range: range(), selectionRange: range(), children: opt(() => (depth > 0 ? list(() => symbol(depth - 1)) : [])),
	});
	record("LspDocumentSymbol", symbol);
	record("LspSymbolInformation", (): Full<lsp.SymbolInformation> => ({ name: text(), kind: dice.pick([1, 12, 26]), tags: opt(() => [1]), deprecated: opt(bool), location: location(), containerName: opt(text) }));
	const markup = (): Full<lsp.MarkupContent> => ({ kind: dice.pick(["plaintext", "markdown", "asciidoc" as "markdown"]), value: text() });
	const marked = () => dice.pick<() => lsp.MarkedString>([text, () => ({ language: text(), value: text() })])();
	record("LspMarkupContent", markup);
	record("LspHover", (): Full<lsp.Hover> => ({ contents: dice.pick<() => lsp.Hover["contents"]>([markup, marked, () => list(marked)])(), range: opt(range) }));

	const extras = (): Full<lsp.ServerCapabilities> => ({ flycheck: opt(bool), ssr: opt(bool), expandMacro: opt(bool), runnables: opt(bool), relatedTests: opt(bool) });
	record("LspServerExtras", extras);
	record("LspServerConfig", (): Full<Omit<lsp.ServerConfig, "createClient">> => ({
		command: text(), args: opt(texts), fileTypes: texts(), languageId: opt(text), rootMarkers: texts(), initOptions: opt(bag), settings: opt(bag), disabled: opt(bool), warmupTimeoutMs: opt(num),
		workspaceReadyTimings: opt(() => ({ timeoutMs: opt(num), pollMs: opt(num), settleMs: opt(num), statusRequestTimeoutMs: opt(num) })), capabilities: opt(extras), isLinter: opt(bool), watchFiles: opt(bool),
		resolvedCommand: opt(text),
	}));
	const provider = () => dice.pick<() => boolean>([bool, () => ({ workDoneProgress: true }) as never])();
	record("LspServerCapabilities", (): lsp.LspServerCapabilities => ({
		renameProvider: opt(() => dice.pick([true, { prepareProvider: opt(bool) }])), codeActionProvider: opt(() => dice.pick([false, { resolveProvider: opt(bool) }])), hoverProvider: opt(provider),
		definitionProvider: opt(provider), referencesProvider: opt(provider), documentSymbolProvider: opt(provider), workspaceSymbolProvider: opt(provider), diagnosticProvider: opt(() => dice.pick([true, { interFileDependencies: true }])),
		workspace: opt(() => ({ workspaceFolders: opt(() => ({ supported: opt(bool), changeNotifications: opt(() => dice.pick([true, "id"])) })) })),
	}));
	record("LspWorkProgress", (): Full<lsp.LspWorkProgress> => ({ title: text(), message: opt(text), percentage: opt(num) }));
	record("LspFileEvent", (): Full<lsp.FileEvent> => ({ uri: text(), type: dice.pick([lsp.FileChangeType.Created, lsp.FileChangeType.Changed, lsp.FileChangeType.Deleted]) }));
	const info = (): Full<LspStartupServerInfo> => ({ name: text(), status: dice.pick(["connecting", "ready", "error", "available"]), fileTypes: texts(), error: opt(text) });
	record("LspStartupServerInfo", info);
	record("LspStartupEvent", () => dice.pick<() => LspStartupEvent>([() => ({ type: "completed", servers: list(() => ({ ...info(), status: dice.pick(["ready", "error"]) })) }), () => ({ type: "failed", error: text() })])());

	const schema = lsp.lspSchema;
	calls.add("lspSchema.json", [], schema.toJsonSchema());
	for (let i = 0; i < 60 * more; i++) {
		const given = JSON.parse(JSON.stringify({
			action: dice.pick<unknown>(["hover", "rename_file", "code_actions", "status", "jump", undefined, 1]), file: dice.pick<unknown>([undefined, undefined, "a", 1, null]), line: dice.pick<unknown>([undefined, 3, "3"]),
			new_name: opt(text), apply: dice.pick<unknown>([undefined, true, "yes"]), timeout: dice.pick<unknown>([undefined, 4.9, 5, 20, 300, 301, "9"]), payload: opt(text), other: opt(json),
		}));
		calls.call("lspSchema.allows", (v: unknown) => schema.allows(v), given);
	}
}

// ---- shared language servers ----------------------------------------------------------------------
const scope = () => dice.pick<() => units.UnitScope>([() => ({ kind: "global" }), () => ({ kind: "project", dir: text() }), () => ({ kind: "session", id: text() })])();
{
	const params = (): Full<mux.LspServerParams> => ({ command: text(), args: texts(), cwd: text(), env: opt(() => map(text)), initializationOptions: opt(json) });
	const split = (): Full<mux.LspIdentitySplit> => ({ differsFrom: text(), fields: list(() => dice.pick(["args", "cwd", "env", "initializationOptions"])), keys: texts() });
	record("LspServerParams", params);
	record("LspUnitParams", (): Full<mux.LspUnitParams> => ({ ...params(), spawnEnv: map(text) }));
	record("LspIdentitySplit", split);
	record("LspAcquireResult", (): Full<mux.LspAcquireResult> => ({ scope: scope(), key: text(), token: text(), identitySplit: opt(split) }));
	record("MuxServerExit", (): Full<mux.MuxServerExit> => ({ code: num(), stderr: text() }));

	const names = ["a", "b", "10", "9", "é", "\uffee", "😀", "A_B", "nested"];
	const options = (depth: number): unknown => dice.pick<() => unknown>([
		() => dice.pick<unknown>([null, 1, "1", true, [1, 2], [2, 1], {}]), () => (depth > 0 ? Object.fromEntries(list(() => [dice.pick(names), options(depth - 1)], 4)) : 1), () => (depth > 0 ? { nested: options(depth - 1), a: 1 } : 2),
	])();
	const server = () => JSON.parse(JSON.stringify({
		command: dice.pick(["ls", "tsserver"]), args: list(() => dice.pick(["--stdio", "4"])), cwd: dice.pick(["/w", "/é"]), env: opt(() => Object.fromEntries(list(() => [dice.pick(names), dice.pick(["1", "2"])], 3))), initializationOptions: opt(() => options(3)),
	})) as mux.LspServerParams;
	nulls = false;
	for (let i = 0; i < 100 * more; i++) {
		const [a, b] = [server(), server()];
		calls.call("muxServerKey", mux.muxServerKey, a);
		calls.call("diffServerIdentity", mux.diffServerIdentity, a, dice.below(3) === 0 ? { ...a, initializationOptions: b.initializationOptions } : b);
	}
	for (const index of [0, 1, 12]) calls.call("lspInstanceKey", mux.lspInstanceKey, "sha256:ab", index);
	const frame = () => JSON.stringify({ jsonrpc: "2.0", method: dice.pick([mux.MUX_SERVER_EXITED_METHOD, mux.MUX_SERVER_EXITED_METHOD, "omp/other"]), params: dice.pick<unknown>([{ code: 1, stderr: "é\nx" }, { code: -1 }, { code: "1" }, { code: 0, stderr: 4 }, null, undefined, 3, [1], { code: 2.5, stderr: "", more: 1 }]) });
	for (let i = 0; i < 60 * more; i++) {
		const tail = Array.from({ length: dice.below(4) }, () => dice.pick([frame, frame, () => "Content-Length: 80\r\n\r\n", () => "😀{", () => " \r\n"])()).join("");
		calls.call("parseMuxServerExit", (t: string) => mux.parseMuxServerExit(t) ?? null, tail);
	}
}

// ---- the daemon -----------------------------------------------------------------------------------
{
	const ready = (): Full<units.DaemonReadySpec> => ({ log: opt(text), port: opt(num), host: opt(text), timeoutMs: num() });
	const policy = (): Full<units.UnitPolicy> => ({
		hold: dice.pick(["leases", "persist", "detached"]), idleMs: num(), onIdle: dice.pick(["stop", "flush-stop"]), cap: opt(num), restart: dice.pick(["no", "on-failure", "always"]), survive: dice.pick(["exec", "detached", "none"]),
	});
	const proc = (): Full<units.ProcSpec> => ({ application: text(), args: texts(), env: map(text), cwd: text(), pty: bool(), ready: opt(ready), notify: opt(text), window: opt(bool) });
	const unit = (): Full<units.UnitSnapshot> => ({
		id: text(), kind: text(), scope: scope(), key: text(), label: text(), generation: text(), state: dice.pick(["starting", "running", "ready", "restarting", "stopping", "exited", "failed"]), pids: list(num), createdAt: num(), startedAt: num(),
		readyAt: opt(num), exitedAt: opt(num), exitCode: opt(num), exitReason: opt(text), restartCount: num(), outputBytes: num(), owner: opt(text), readyMatch: opt(text), readyPending: opt(() => list(() => dice.pick(["log", "port"]))),
		leases: num(), idleAt: opt(num), policy: policy(), command: opt(text), cwd: opt(text), supervised: bool(), adopted: opt(bool),
	});
	const ref = () => dice.pick<() => daemon.UnitRef>([text, () => ({ kind: text(), scope: scope(), key: text() })])();
	const open = (): Full<daemon.OpenRequest> => ({
		kind: text(), scope: scope(), key: text(), label: opt(text), proc: opt(proc), adopt: opt(num), params: opt(json),
		policy: opt(() => ({ hold: opt(() => "persist" as const), idleMs: opt(num), onIdle: opt(() => "flush-stop" as const), cap: opt(num), restart: opt(() => "on-failure" as const), survive: opt(() => "none" as const) })),
		owner: opt(text), replace: opt(bool), awaitReady: opt(bool), lease: opt(bool),
	});
	type Op<K extends daemon.DaemonOp["op"]> = Full<Extract<daemon.DaemonOp, { op: K }>>;
	const ops: { [K in daemon.DaemonOp["op"]]: () => Op<K> } = {
		ping: () => ({ op: "ping" }), list: () => ({ op: "list", scope: opt(scope), kind: opt(text) }), describe: () => ({ op: "describe", unit: ref() }), watch: () => ({ op: "watch" }), open: () => ({ op: "open", ...open() }),
		release: () => ({ op: "release", lease: text() }), stop: () => ({ op: "stop", unit: ref(), timeoutMs: num(), generation: opt(text) }), detach: () => ({ op: "detach", unit: ref() }), restart: () => ({ op: "restart", unit: ref() }),
		mode: () => ({ op: "mode", unit: ref(), mode: dice.pick(["persist", "session", "detached"]) }),
		logs: () => ({ op: "logs", unit: ref(), lines: num(), head: bool(), grep: opt(text), follow: bool(), cursor: opt(num), timeoutMs: num() }),
		wait: () => ({ op: "wait", unit: ref(), for: dice.pick(["ready", "exit"]), pattern: opt(text), timeoutMs: num() }),
		send: () => ({ op: "send", unit: ref(), data: opt(text), signal: opt(() => dice.pick(["SIGINT", "SIGTERM", "SIGHUP", "SIGQUIT", "SIGKILL"])) }), cancel: () => ({ op: "cancel", requestId: text() }),
		call: () => ({ op: "call", module: text(), method: text(), params: opt(json), unit: opt(ref) }), attach: () => ({ op: "attach", unit: ref(), channel: opt(text) }),
		register: () => ({ op: "register", kind: text(), scope: scope(), key: text(), label: text(), pid: num() }), unregister: () => ({ op: "unregister", unit: ref() }),
		subscribe: () => ({ op: "subscribe", subscriptionId: text(), owners: texts(), detachedOwners: opt(texts), acks: opt(texts), replays: opt(texts), unsubscribes: opt(texts) }), upgrade: () => ({ op: "upgrade" }), shutdown: () => ({ op: "shutdown" }),
	};
	record("DaemonReadySpec", ready);
	record("ProcSpec", proc);
	record("UnitRef", ref, false);
	record("OpenRequest", open);
	record("DaemonHello", (): Full<daemon.DaemonHello> => ({ v: num(), token: text(), client: { pid: num(), build: text(), exe: texts(), session: opt(text), project: opt(text) } }));
	record("DaemonWelcome", (): Full<daemon.DaemonWelcome> => ({ v: num(), daemon: { pid: num(), build: text(), startedAt: num() }, caps: map(num) }));
	for (const make of Object.values(ops)) {
		record("DaemonOp", make);
		record("DaemonRequest", () => ({ id: text(), ...(make() as daemon.DaemonOp) }) satisfies daemon.DaemonRequest);
	}
	record("DaemonResponse", () => dice.pick<() => daemon.DaemonResponse>([() => ({ id: text(), ok: true, result: opt(json) }), () => ({ id: text(), ok: false, error: text() })])(), false);
	type Result<K extends daemon.DaemonOp["op"]> = Full<daemon.DaemonResults[K]>;
	record("DaemonPong", (): Result<"ping"> => ({ pid: num(), build: text() }));
	record("DaemonUnits", (): Result<"list"> => ({ units: list(unit) }));
	record("DaemonDescription", (): Result<"describe"> => ({ unit: unit(), proc: opt(proc) }));
	record("DaemonUnitResult", (): Result<"stop"> & Result<"detach"> & Result<"restart"> & Result<"mode"> & Result<"send"> & Result<"attach"> & Result<"register"> => ({ unit: unit() }));
	record("OpenResult", (): Result<"open"> => ({ unit: unit(), lease: opt(text), created: bool() }));
	record("DaemonLogs", (): Result<"logs"> => ({ text: text(), terminalOutput: text(), cursor: num(), unit: unit() }));
	record("DaemonWaitResult", (): Result<"wait"> => ({ unit: unit(), matched: bool(), match: opt(text) }));
	record("DaemonCancelResult", (): Result<"cancel"> => ({ cancelled: bool() }));
	record("DaemonCallResult", (): Result<"call"> => ({ result: opt(json) }));
	record("DaemonUnregisterResult", (): Result<"unregister"> => ({ removed: bool() }));
	record("DaemonUpgradeResult", () => dice.pick<() => daemon.DaemonResults["upgrade"]>([() => ({ reexec: true }), () => ({ reexec: false, reason: opt(() => dice.pick(["no-exe", "not-newer", "busy"])) })])());
	record("DaemonEvent", (): Full<daemon.DaemonUnitEvent> => ({ ev: "unit", unit: unit(), removed: opt(bool) }));
	record("DaemonEvent", (): Full<daemon.DaemonCompletionEvent> => ({ ev: "completed", completionId: text(), owner: text(), unit: unit() }));
	record("DaemonEvent", (): Full<daemon.DaemonNotifyEvent> => ({ ev: "notify", owner: text(), unit: unit(), pattern: text(), lines: texts(), omitted: num(), stopped: bool() }));

	for (const value of [null, "", " ", "0", "-5", "250", " 1e3 ", "0x10", "abc", "1.5", "NaN", "12px"]) {
		calls.add("graceMsFromEnv", [value, 3000], (() => {
			if (value === null) delete process.env.ORACLE_GRACE;
			else process.env.ORACLE_GRACE = value;
			return daemon.graceMsFromEnv("ORACLE_GRACE", 3000);
		})());
	}
	const version = () => [dice.below(3), dice.below(12), dice.below(12)].join(".") + dice.pick(["", "", "", "-beta.1", "-beta.2", "-beta.10", "-rc", "-1", "-a.b"]);
	const stamp = () => dice.pick(["", "+", "+1", "+1767225600000", "+1767225600001", "+abc", "+-5", "+1.5", "+0x10", "+ 7 ", "+1e3", "+99999999999999999999", "+9007199254740991", "+9007199254740992", "+1+2"]);
	for (let i = 0; i < 100 * more; i++) {
		const [a, b] = [version() + stamp(), version() + stamp()];
		calls.call("parseDaemonBuild", daemon.parseDaemonBuild, a);
		calls.call("compareDaemonBuilds", daemon.compareDaemonBuilds, a, dice.below(3) === 0 ? a.split("+")[0]! + stamp() : b);
	}
	for (let i = 0; i < 10; i++) calls.call("scopeKey", daemon.scopeKey, scope());
	calls.call("projectScope", daemon.projectScope, "/w/é");
	calls.add("GLOBAL_SCOPE", [], daemon.GLOBAL_SCOPE);
}

// ---- agents and jobs --------------------------------------------------------------------------------
{
	const metrics = (): Full<hub.AgentMetricsSummary> => ({
		tokens: num(), requests: num(), tools: num(), cost: num(), durationMs: num(), durationKind: opt(() => dice.pick(["active", "span", "unknown"])), contextTokens: opt(num), contextWindow: opt(num),
	});
	type History = NonNullable<hub.AgentRecordLike["history"]>;
	const history = (): Full<History> => ({
		agent: opt(text), modelRole: opt(text), resolvedModel: opt(text), resolvedModelIsFallback: opt(bool), metrics: opt(metrics), directCost: opt(num), directAiu: opt(() => ({ nano: num(), unknownCalls: num() })), readOnly: opt(bool),
		rootSessionId: opt(text), outputPath: opt(text), patchPath: opt(text), branchName: opt(text), nestedPatchPaths: opt(texts),
	});
	record("AgentMetricsSummary", metrics);
	record("AgentHistory", history);
	record("AgentRecord", (): Full<Omit<hub.AgentRecordLike, "session">> => ({
		id: text(), displayName: text(), kind: dice.pick(["main", "sub", "advisor"]), parentId: opt(text), status: dice.pick(["running", "idle", "parked", "aborted"]), sessionFile: dice.pick([null, "/s.jsonl"]),
		runsElsewhere: opt(() => true as const), createdAt: num(), lastActivity: num(), activity: opt(text), history: opt(history), lifecycle: opt(() => ({ responseAt: opt(num), acceptedAt: opt(num), terminalAt: opt(num) })),
	}));
	record("AgentServingModel", (): Full<NonNullable<hub.AgentHubSession["servingModel"]>> => ({ selector: text(), isFallback: bool(), picked: opt(() => ({ selector: text() })) }));
	type Usage = ReturnType<NonNullable<hub.AgentHubSession["sessionManager"]>["getUsageStatistics"]>;
	record("AgentUsageStatistics", (): Full<Usage> => ({ cost: num(), subagentCost: num(), aiuNano: opt(num), aiuUnknownCalls: opt(num) }));
	record("AgentSessionStats", (): Full<ReturnType<hub.AgentHubSession["getSessionStats"]>> => ({
		tokens: { input: num(), output: num(), cacheWrite: num() }, assistantMessages: num(), toolCalls: num(), cost: num(), contextUsage: dice.pick([undefined, null, { tokens: 5, contextWindow: 9 }]),
	}));
	record("JobTextSource", (): Full<Omit<widgets.JobTextSource, "read">> => ({ id: text(), label: text() }));
	record("JobTextChunk", (): Full<widgets.JobTextChunk> => ({ start: num(), end: num(), text: text(), open: bool() }));
	record("JobWidgetBrief", (): Full<widgets.JobWidgetBrief> => ({ kind: dice.pick(["bash", "task"]), command: opt(text), timeoutSec: opt(num), task: opt(text), intent: opt(text), watch: opt(text), stage: opt(text) }));
}

calls.add("constants", [], [
	mcp.MCP_CONFIG_SCHEMA_URL, ...Object.values(mcp.MCPNotificationMethods), status.MCP_CONNECTION_STATUS_EVENT_CHANNEL, LSP_STARTUP_EVENT_CHANNEL,
	mux.LSP_MODULE_KIND, mux.LSP_MODULE_VERSION, mux.LSP_STARTUP_MAX_MS, mux.LSP_ACQUIRE_METHOD, mux.LSP_UNRESERVE_METHOD, mux.MUX_RESTART_METHOD, mux.MUX_SERVER_EXITED_METHOD, mux.MUX_SERVER_EXIT_STDERR_BYTES,
	daemon.DAEMON_PROTOCOL_VERSION, daemon.DAEMON_WORKER_ARG, daemon.DAEMON_TCP_ENV, daemon.DAEMON_DIR_ENV, daemon.DAEMON_RESUME_ENV, daemon.DAEMON_PTY_COLUMNS, daemon.DAEMON_PTY_ROWS, daemon.DAEMON_OUTPUT_PATTERN_FLAGS,
	daemon.DAEMON_RESUME_LEASE_GRACE_MS, daemon.DAEMON_RESUME_LEASE_GRACE_ENV, daemon.DAEMON_IDLE_EXIT_GRACE_MS, daemon.DAEMON_IDLE_EXIT_GRACE_ENV, TOOLS_SOURCE_ID, TOOL_CALL_MARK,
]);
await calls.write(`${out}/wire.txt`);
process.exit(0);
