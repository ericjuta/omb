/**
 * Kept as the recording scripts' one hook for values that omb leaves out on purpose. Nothing is left
 * out now: the login with a Claude subscription is ported, Claude Code's betas included, so every
 * value that upstream sends, to any service, is recorded as it is.
 */
export function withoutClaudeCode(value: any): any {
	return value;
}
