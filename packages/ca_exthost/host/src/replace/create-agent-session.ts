/** `createAgentSession`: omb starts the session; what comes back is its proxy. */
import { SessionManager } from "@oh-my-pi/pi-coding-agent/session/session-manager";
import type { CreateAgentSessionOptions, CreateAgentSessionResult } from "@oh-my-pi/pi-coding-agent/sdk";
import { sessionById } from "../ext/session";
import { call } from "../host";
import { isRpcProxy } from "@oh-my-pi/pi-coding-agent/thread/rpc";

/** Factories and tools of one `createAgentSession` call, until omb opens that session here. */
export interface InlineParts {
	readonly factories: readonly unknown[];
	readonly customTools: readonly unknown[];
}

const inline = new Map<number, InlineParts>();
let nextInline = 1;

/** Takes the parts `session.open` names in `inline`. */
export function takeInline(id: number): InlineParts | undefined {
	const parts = inline.get(id);
	inline.delete(id);
	return parts;
}

export async function createAgentSession(options: CreateAgentSessionOptions = {}): Promise<CreateAgentSessionResult> {
	const {
		extensions,
		customTools,
		preloadedExtensions,
		preloadedPreparedExtensions,
		preloadedExtensionPaths,
		settingsManager,
		settings: givenSettings,
		sessionManager,
		modelRegistry,
		authStorage,
		eventBus: _eventBus,
		...data
	} = options as CreateAgentSessionOptions & Record<string, unknown>;
	const prepared = (preloadedPreparedExtensions ?? (preloadedExtensions as any)?.preparedExtensions) as
		| ReadonlyArray<{ path: string }>
		| undefined;
	const paths = preloadedExtensionPaths ?? prepared?.map(extension => extension.path);
	let id: number | undefined;
	if ((extensions as unknown[] | undefined)?.length || customTools?.length) {
		id = nextInline++;
		inline.set(id, { factories: (extensions as unknown[]) ?? [], customTools: customTools ?? [] });
	}
	const settings = (await (settingsManager ?? givenSettings)) as any;
	try {
		const created = (await call("sessions.create", {
			...data,
			// Live objects omb owns go back by reference; a private one is described.
			settings: settings && (settings.isMirror ? settings : { overrides: settings.mirrorState().overrides }),
			sessionManager: isRpcProxy(sessionManager)
				? sessionManager
				: sessionManager instanceof SessionManager
					? { memory: true, cwd: sessionManager.getCwd(), entries: sessionManager.getEntries() }
					: undefined,
			modelRegistry: isRpcProxy(modelRegistry) ? modelRegistry : undefined,
			authStorage: isRpcProxy(authStorage) ? authStorage : undefined,
			extensionPaths: paths,
			inline: id,
		})) as { session: CreateAgentSessionResult["session"]; sessionId: string; modelFallbackMessage?: string };
		// omb opened the session here before it answered.
		const opened = sessionById(created.sessionId);
		return {
			session: created.session,
			modelFallbackMessage: created.modelFallbackMessage,
			extensionsResult: opened.loaded,
			eventBus: opened.events,
			// The session's interface is omb's to choose.
			setToolUIContext: () => {},
		};
	} catch (error) {
		if (id !== undefined) inline.delete(id);
		throw error;
	}
}
