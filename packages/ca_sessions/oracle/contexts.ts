/** What the fixtures keep of a session context. */
import type { SessionContext } from "@oh-my-pi/pi-coding-agent/session/session-context";

/** Calls that were taken out are counted beside the messages, as omb does. */
export function recordedContext(c: SessionContext): unknown {
	const stripped: [number, number][] = [];
	const messages = c.messages.map((m, i) => {
		const { strippedToolCalls, ...rest } = m as { strippedToolCalls?: number };
		if (strippedToolCalls) stripped.push([i, strippedToolCalls]);
		return rest;
	});
	return {
		messages, stripped, thinkingLevel: c.thinkingLevel, configured: c.configuredThinkingLevel, saved: c.hasSavedThinkingEntry ?? false, serviceTier: c.serviceTier, models: c.models,
		rules: c.injectedTtsrRules, mode: c.mode, modeData: c.modeData, explained: c.cacheMissExplainedAt ?? [], next: c.nextCacheMissExplained ?? false,
	};
}
