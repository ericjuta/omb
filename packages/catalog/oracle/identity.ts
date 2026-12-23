/**
 * The one value that omb leaves out on purpose. The login with a Claude subscription is not part of
 * omb, so Anthropic's beta that names Claude Code is taken out of every recording. All else that
 * upstream sends, to any service, is recorded as it is.
 */
export function withoutClaudeCode(value: any): any {
	if (Array.isArray(value)) return value.map(withoutClaudeCode);
	if (value === null || typeof value !== "object") return value;
	const out: Record<string, unknown> = {};
	for (const [key, inner] of Object.entries(value)) {
		const isBeta = key.toLowerCase() === "anthropic-beta" && typeof inner === "string";
		out[key] = isBeta ? (inner as string).replace("claude-code-20250219,", "") : withoutClaudeCode(inner);
	}
	return out;
}
