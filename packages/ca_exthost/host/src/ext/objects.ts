/** The live objects of upstream's API that omb owns: how each arrives and what stays in this process. */
import { AuthStorage } from "@oh-my-pi/pi-ai";
import { AgentRegistry } from "@oh-my-pi/pi-coding-agent/registry/agent-registry";
import { AgentSession } from "@oh-my-pi/pi-coding-agent/session/agent-session";
import { SessionManager } from "@oh-my-pi/pi-coding-agent/session/session-manager";
import type { SessionEntry, SessionHeader } from "@oh-my-pi/pi-coding-agent/session/session-entries";
import { RemoteAuthStorageBackend } from "@oh-my-pi/pi-coding-agent/thread/services/auth-remote";
import { RemoteAgentRegistry } from "@oh-my-pi/pi-coding-agent/thread/services/agents-remote";
import type { RpcApi, RpcLink } from "@oh-my-pi/pi-coding-agent/thread/rpc";
import { settingsThreadService } from "@oh-my-pi/pi-coding-agent/thread/services/settings";
import type { Model } from "@oh-my-pi/pi-ai";
import { callSync, call } from "../host";
import { liveClass, type Remote } from "../live-object";
import { ModelRegistry } from "../replace/model-registry";
import { toWireRegistration } from "./provider";

/** What `sync` of a session manager answers. */
interface SessionSync {
	readonly revision: number;
	/** Replaces everything known instead of adding to it. */
	readonly reset: boolean;
	readonly header: SessionHeader | null;
	/** `null`: omb does not give them, and reading them fails by name. */
	readonly entries: readonly SessionEntry[] | null;
	readonly leafId: string | null;
	readonly cwd: string;
	readonly sessionId: string;
	readonly sessionName?: string;
}

/** Members upstream's own class can answer from the entries alone. */
const FROM_ENTRIES = [
	"getLeafId",
	"getLeafEntry",
	"getEntry",
	"getLabel",
	"getBranch",
	"getEntries",
	"getTree",
	"getUsageStatistics",
	"getChildren",
	"buildSessionContext",
] as const;

/** A copy of the session's entries, brought up to date by one blocking call before every read. */
function sessionMirror(remote: Remote): object {
	let known: SessionSync | undefined;
	let local: SessionManager | undefined;
	const refresh = (): void => {
		const next = remote.callSync("sync", known?.revision ?? -1) as SessionSync | null;
		// `null`: nothing changed since that revision.
		if (next) {
			known = next;
			if (next.entries === null) {
				local = undefined;
				return;
			}
			if (next.reset || !local) local = SessionManager.inMemory(next.cwd);
			for (const entry of next.entries) local.ingestReplicatedEntry(entry);
			if (next.leafId === null) local.resetLeaf();
			else if (local.getLeafId() !== next.leafId) local.branch(next.leafId);
		}
	};
	const members: Record<string, unknown> = {
		getCwd: () => (refresh(), known!.cwd),
		getHeader: () => (refresh(), known!.header),
		getSessionId: () => (refresh(), known!.sessionId),
		getSessionName: () => (refresh(), known!.sessionName),
	};
	for (const name of FROM_ENTRIES)
		members[name] = (...args: unknown[]) => {
			refresh();
			if (!local) throw new Error(`omb does not offer extensions \`sessionManager.${name}\` yet`);
			return (local as unknown as Record<string, (...args: unknown[]) => unknown>)[name]!(...args);
		};
	return members;
}

/** What `sync` of a model registry answers. */
interface ModelSync {
	readonly revision: number;
	readonly models: readonly Model[];
	/** Indexes into `models` of those with usable credentials. */
	readonly available: readonly number[];
}

function modelMirror(remote: Remote): object {
	let known: ModelSync | undefined;
	let available: Model[] = [];
	const refresh = (): ModelSync => {
		const next = remote.callSync("sync", known?.revision ?? -1) as ModelSync | null;
		if (next) {
			known = next;
			available = next.available.map(index => next.models[index]!);
		}
		return known!;
	};
	const ofKind = (models: readonly Model[], kind: string): Model[] =>
		models.filter(model => kind === "all" || (model.kind ?? "chat") === kind);
	return {
		getAll: (kind = "chat") => ofKind(refresh().models, kind),
		getAvailable: (kind = "chat") => (refresh(), ofKind(available, kind)),
		getAvailableForProviders: (providers: ReadonlySet<string>, kind = "chat") =>
			(refresh(), ofKind(available, kind).filter(model => providers.has(model.provider))),
		find: (provider: string, id: string) =>
			refresh().models.find(model => model.provider === provider && model.id === id),
		// omb puts the key into a request itself and gives it to nobody.
		resolver: () => async () => undefined,
		resolveModelHeaders: async () => undefined,
		registerProvider(this: ModelRegistry, name: string, config: never, sourceId?: string) {
			remote.callSync("registerProvider", toWireRegistration({ name, config, sourceId }, this));
		},
	};
}

/** Extensions subscribe with a plain function and unsubscribe at once. */
function sessionLocals(remote: Remote): object {
	return {
		subscribe(listener: (event: unknown) => void) {
			const stop = remote.callSync("subscribe", listener) as () => Promise<void>;
			return () => void stop().catch(() => {});
		},
	};
}

export function importLiveObjects(link: RpcLink<any, any>): void {
	settingsThreadService.installWorker!(link as never);
	link.importClass<AuthStorage, RpcApi>("auth-storage", remote => new AuthStorage(new RemoteAuthStorageBackend(remote as never)));
	link.importClass("agent-registry", (remote: Remote) => new RemoteAgentRegistry(remote as never));
	link.importClass("model-registry", liveClass("ModelRegistry", { base: ModelRegistry, local: modelMirror }) as never);
	link.importClass("session-manager", liveClass("SessionManager", { base: SessionManager, local: sessionMirror }) as never);
	link.importClass("agent-session", liveClass("AgentSession", { base: AgentSession, local: sessionLocals }) as never);

	AgentRegistry.global = () => callSync("agents.registry") as never;
	// Session files have one writer, omb: these open the session there and return its proxy.
	const statics = SessionManager as unknown as Record<string, unknown>;
	for (const method of ["open", "openRelocated", "continueRecent", "forkFrom"])
		statics[method] = (...args: unknown[]) => call("sessions.open", { method, args });
	for (const method of ["create", "createEmptySessionFile"])
		statics[method] = (...args: unknown[]) => callSync("sessions.open", { method, args });
}
