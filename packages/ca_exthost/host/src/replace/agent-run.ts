/** `ctx.startAgent`: omb registers the agent and calls back for its turns and messages. */
import type {
	ExtensionAgentRunContext,
	ExtensionAgentSpec,
	ExtensionAgentStarted,
} from "@oh-my-pi/pi-coding-agent/extensibility/extensions/types";
import { isShutdownAbort } from "@oh-my-pi/pi-coding-agent/extensibility/extensions/async-jobs";
import { jobSignal } from "../ext/jobs";
import { call } from "../host";

interface Host {
	readonly ownerId: string;
	readonly cwd: string;
	onTeardown(close: () => Promise<void>): () => void;
}

/** A turn as omb describes it: `isShutdown` is read from the signal. */
type WireTurn = Omit<ExtensionAgentRunContext, "isShutdown">;

function turnOf(turn: WireTurn): ExtensionAgentRunContext {
	const signal = jobSignal(turn.signal);
	return {
		...turn,
		signal,
		isShutdown: () => isShutdownAbort(signal),
		append: messages => void Promise.resolve(turn.append(messages)).catch(() => {}),
		setActivity: text => void Promise.resolve(turn.setActivity(text)).catch(() => {}),
	};
}

export async function startExtensionAgent(
	host: Host,
	spec: ExtensionAgentSpec,
	run: (agent: ExtensionAgentRunContext) => Promise<string>,
): Promise<ExtensionAgentStarted> {
	const { onMessage, onFollowUp, ...data } = spec;
	const started = (await call("agents.start", {
		owner: host.ownerId,
		cwd: host.cwd,
		spec: data,
		run: (turn: WireTurn) => run(turnOf(turn)),
		onMessage: onMessage && ((message: never) => onMessage.call(spec, message)),
		onFollowUp: onFollowUp && ((message: never, turn: WireTurn) => onFollowUp.call(spec, message, turnOf(turn))),
	})) as { id: string; jobId: string };
	let ended: Promise<void> | undefined;
	const close = (): Promise<void> => (ended ??= call("agents.close", { id: started.id }).then(forget));
	const forget = host.onTeardown(close);
	return { ...started, close };
}
