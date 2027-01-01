/** Delivers one omb event to a session's extensions through upstream's runner. */
import type { AgentMessage } from "@oh-my-pi/pi-agent-core";
import { isPerCallContextMessage, markPerCallContextMessage } from "@oh-my-pi/pi-ai/utils/block-symbols";
import { emitSessionShutdownEvent, type ExtensionRunner } from "@oh-my-pi/pi-coding-agent/extensibility/extensions/runner";
import type { ExtensionAgentIdentity } from "@oh-my-pi/pi-coding-agent/extensibility/extensions/types";
import type { HostSession } from "./session";

/** Parameters of `ext.emit`. */
export interface EmitParams {
	readonly session: string;
	readonly event: { readonly type: string; readonly [field: string]: any };
	/** Cancels the dispatch: no further handler runs and pending ones are left behind. */
	readonly signal?: AbortSignal;
	/** Another agent that shares the session's extensions. */
	readonly agent?: ExtensionAgentIdentity;
	/** The model of a provider request, as `ctx.model` in its hooks. */
	readonly model?: never;
}

export interface EmitReply {
	readonly result: unknown;
	/** Event fields that handlers changed in place, with their new values. */
	readonly changes?: Record<string, unknown>;
}

/** Sent for every token or already detached by upstream: changes to them never had an effect worth the copy. Those of a last check have none. */
const NOT_COMPARED = new Set(["tool_call_final", "message_update", "message_end", "tool_execution_update", "assistant_message", "input", "resources_discover"]);

export async function emit(session: HostSession, params: EmitParams): Promise<EmitReply> {
	const { event, signal } = params;
	const before = NOT_COMPARED.has(event.type) ? undefined : snapshot(event);
	const result = await (event.type === "input" ? guarded(session.runner, params) : dispatch(session.runner, params));
	if (!before) return { result };
	let changes: Record<string, unknown> | undefined;
	for (const key of new Set([...Object.keys(before), ...Object.keys(event)])) {
		if (event[key] === signal || event[key] instanceof AbortSignal) continue;
		if (!Bun.deepEquals(event[key], before[key], true)) (changes ??= {})[key] = event[key];
	}
	// A body that nobody touched stays as omb wrote it, numbers and all.
	if (event.type === "before_provider_request" && !changes && result === event.payload) return { result: undefined };
	return changes ? { result, changes } : { result };
}

/** An input handler may be a guard, so one that fails refuses the input. Upstream goes on without it. */
async function guarded(runner: ExtensionRunner, params: EmitParams): Promise<unknown> {
	let failed: string | undefined;
	const stop = runner.onError(error => {
		if (error.event === params.event.type) failed ??= `${error.extensionPath}: ${error.error}`;
	});
	try {
		const result = await dispatch(runner, params);
		if (failed !== undefined) throw new Error(failed);
		return result;
	} finally {
		stop();
	}
}

function snapshot(event: EmitParams["event"]): Record<string, unknown> {
	const data: Record<string, unknown> = {};
	for (const key in event) if (!(event[key] instanceof AbortSignal)) data[key] = structuredClone(event[key]);
	return data;
}

function dispatch(runner: ExtensionRunner, { event, signal, agent, model }: EmitParams): Promise<unknown> {
	const { type, ...fields } = event;
	switch (type) {
		case "tool_call":
			return runner.emitToolCall(event as never, signal, agent);
		case "tool_call_final":
			return runner.emitFinalToolCall(event as never, signal, agent);
		case "tool_result":
			return runner.emitToolResult(event as never, agent);
		case "user_bash":
			return runner.emitUserBash(event as never);
		case "user_python":
			return runner.emitUserPython(event as never);
		case "input":
			return runner.emitInput(event.text, event.images, event.source);
		case "assistant_message":
			return runner.emitAssistantMessage(event.message, signal);
		case "before_agent_start":
			return runner.emitBeforeAgentStart(event.prompt, event.images, event.systemPrompt, event.reason);
		case "before_subagent_spawn":
			return runner.emitBeforeSubagentSpawn(event as never, signal);
		case "before_provider_request":
			return runner.emitBeforeProviderRequest(event.payload, model, signal);
		case "after_provider_response":
			return runner.emitAfterProviderResponse(fields as never, model, signal);
		case "cache_warming_decision":
			return runner.emitCacheWarmingDecision(event as never);
		case "resources_discover":
			return runner.emitResourcesDiscover(event.cwd, event.reason);
		case "credential_disabled":
			return runner.emitCredentialDisabled(fields as never);
		case "mcp_notification":
			return runner.emitMcpNotification(fields as never);
		case "session_stop":
			return runner.emitSessionStop(fields as never);
		case "session_shutdown":
			return event.reason === "reload" ? endForReload(runner) : emitSessionShutdownEvent(runner);
		case "link_activate":
			return runner.emitLinkActivate(event.url);
		case "context":
			throw new Error('Send the "context" event with ext.context');
	}
	return runner.emit(event as never);
}

/** What upstream's `reloadExtensions` does to the extensions that ran until then. omb starts the next ones in a process of their own. */
async function endForReload(runner: ExtensionRunner): Promise<boolean> {
	try {
		if (!runner.hasHandlers("session_shutdown")) return false;
		await runner.emit({ type: "session_shutdown", reason: "reload" });
		return true;
	} finally {
		runner.disposeFileFallbacks();
		runner.clearManagedTimers();
		for (const extension of runner.getLoadedExtensions()) extension.disposeEvents?.();
		await runner.closeExtensionAgents();
	}
}

/** Parameters of `ext.context`: the conversation of the last call, cut to `keep`, plus `messages`. */
export interface ContextParams {
	readonly session: string;
	/** Which conversation of the session this is; each keeps its own copy. */
	readonly thread?: string;
	readonly keep: number;
	readonly messages: AgentMessage[];
	/** Indexes into the whole conversation of messages made for this one request. */
	readonly perCall?: readonly number[];
	readonly signal?: AbortSignal;
}

export interface ContextReply {
	/** Every message to send: an index into the conversation when no handler changed it. */
	readonly messages: ReadonlyArray<number | { readonly message: AgentMessage; readonly perCall: boolean }>;
	/** Extensions that rewrote messages an earlier request already sent. */
	readonly rewriters?: readonly string[];
}

const conversations = new WeakMap<HostSession, Map<string, AgentMessage[]>>();

export async function emitContext(session: HostSession, params: ContextParams): Promise<ContextReply> {
	const threads = conversations.get(session) ?? new Map<string, AgentMessage[]>();
	conversations.set(session, threads);
	const thread = params.thread ?? "";
	const known = threads.get(thread) ?? [];
	if (params.keep > known.length) throw new Error(`The host knows ${known.length} messages of this conversation, not ${params.keep}`);
	const history = known.slice(0, params.keep).concat(params.messages);
	threads.set(thread, history);
	for (const index of params.perCall ?? []) markPerCallContextMessage(history[index]!);
	const indexes = new Map(history.map((message, index) => [message, index]));
	let rewriters: string[] | undefined;
	const sent = await session.runner.emitContext(history, params.signal, extensions => {
		rewriters = extensions;
	});
	return {
		messages: sent.map(message => indexes.get(message) ?? { message, perCall: isPerCallContextMessage(message) }),
		rewriters,
	};
}
