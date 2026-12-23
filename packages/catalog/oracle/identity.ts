/**
 * Two values in which omb differs from upstream on purpose. Every oracle passes what it records
 * through `inOwnName`, so that a fixture holds what omb should send:
 *
 * - oh-my-pi's own `User-Agent`, which upstream sends to models.dev and OpenCode, is omb's.
 * - Anthropic's beta that names Claude Code is left out.
 *
 * Nothing else is changed. What upstream sends to GitHub Copilot, Cursor, Devin, Kiro, Kimi, Cline and
 * Codex is recorded as it is.
 */
export function inOwnName(value: any): any {
	if (Array.isArray(value)) return value.map(inOwnName);
	if (value === null || typeof value !== "object") return value;
	const out: Record<string, unknown> = {};
	for (const [key, inner] of Object.entries(value)) {
		const name = key.toLowerCase();
		if (name === "user-agent" && inner === "omp/19.8.11") out[key] = "omb/19.8.11";
		else if (name === "anthropic-beta" && typeof inner === "string") out[key] = inner.replace("claude-code-20250219,", "");
		else out[key] = inOwnName(inner);
	}
	return out;
}
