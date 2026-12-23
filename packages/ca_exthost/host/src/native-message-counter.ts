/** The addon's `MessageCounter` (crates/natives/src/tokens/messages.rs): what a request is charged for one agent message. */
import type { MessageCounterOptions, ReplayPlan } from "@oh-my-pi/pi-natives";
import { callSync } from "./host";

/** The addon's `ThinkingReplay` values; importing them here would be a cycle. */
const NATIVE = 0;
const TEXT = 1;
const DEMOTED = 3;
const SIGNATURE_GATED = 4;

type Fields = Record<string, any>;

const isObject = (value: unknown): value is Fields => (typeof value === "object" && value !== null) || typeof value === "function";
const list = (value: unknown): readonly any[] => (Array.isArray(value) ? value : []);

export class MessageCounter {
	readonly #options: MessageCounterOptions;

	constructor(options: MessageCounterOptions) {
		this.#options = options;
	}

	count(message: Fields, plan?: ReplayPlan | null): number {
		const tally = new Tally(this.#options);
		switch (message.role) {
			case "user":
			case "developer":
			case "custom":
			case "hookMessage":
			case "toolResult":
				tally.content(message.content);
				break;
			case "assistant":
				if (!plan) throw new Error("an assistant message needs a ReplayPlan");
				return tally.assistant(message, plan);
			case "branchSummary":
				tally.text(message.summary);
				break;
			case "compactionSummary":
				tally.text(message.summary);
				for (const block of list(message.retainedPrompts)) tally.text(block.text);
				tally.frames(message);
				break;
			case "bashExecution":
			case "pythonExecution":
				if (message.excludeFromContext) return 0;
				tally.text(message.command);
				tally.text(message.code);
				tally.text(message.output);
				if (message.role === "bashExecution") for (const image of list(message.images)) tally.image(image);
				break;
			case "fileMention":
				for (const file of list(message.files)) {
					// Arrays are no file record.
					if (!isObject(file) || Array.isArray(file)) continue;
					tally.text(file.path);
					tally.text(file.content);
					if (isObject(file.image)) tally.image(file.image);
				}
				break;
		}
		return tally.total();
	}
}

/** One message's fragments, which omb counts in one call, and its hook prices. */
class Tally {
	readonly #options: MessageCounterOptions;
	readonly #fragments: string[] = [];
	#extra = 0;

	constructor(options: MessageCounterOptions) {
		this.#options = options;
	}

	total(): number {
		const { estimate, encoding } = this.#options;
		if (estimate) return this.#fragments.reduce((tokens, text) => tokens + Math.ceil(Buffer.byteLength(text) / 4), this.#extra);
		if (this.#fragments.length === 0) return this.#extra;
		return this.#extra + (callSync("native", { name: "countTokens", args: [this.#fragments, encoding] }) as number);
	}

	/** Counts `value` as one fragment when it is a string. */
	text(value: unknown): void {
		if (typeof value === "string") this.#fragments.push(value);
	}

	image(value: unknown): void {
		this.#extra += this.#options.image(value);
	}

	/** String content, or each non-empty text block and each image block. */
	content(content: unknown): void {
		this.text(content);
		for (const block of list(content)) {
			if (!isObject(block)) continue;
			// An empty block is no fragment: some encodings price "" at 1.
			if (block.type === "text") this.text(block.text || undefined);
			else if (block.type === "image") this.image(block);
		}
	}

	/** A compaction's text blocks and frames; a legacy summary without blocks prices its images as frames. */
	frames(message: Fields): void {
		if (Array.isArray(message.blocks)) {
			for (const block of message.blocks) {
				if (!isObject(block)) continue;
				if (block.type === "text") this.text(block.text);
				else this.#frame(block);
			}
			return;
		}
		for (const image of list(message.images)) if (isObject(image)) this.#frame(image);
	}

	#frame(frame: Fields): void {
		if (typeof frame.data === "string") this.#extra += this.#options.frame(frame.data);
	}

	/** An assistant turn as `plan` replays it; signed reasoning lifts the count to `plan.outputFloor`. */
	assistant(message: Fields, plan: ReplayPlan): number {
		this.#extra += plan.reasoningTokens;
		const stop = message.stopReason;
		const invalidStop = stop === "aborted" || stop === "error";
		const content = list(message.content);
		// The last block of a broken-off turn can hold a partial signature.
		const untrusted = invalidStop ? content.length - 1 : -1;
		let signedThinking = false;
		let redacted = false;
		let toolCall = false;
		content.forEach((block, index) => {
			if (!isObject(block)) return;
			switch (block.type) {
				case "text":
					this.text(block.text);
					break;
				case "thinking":
					if (this.#thinking(block, plan)) signedThinking ||= index !== untrusted;
					break;
				case "toolCall":
					toolCall = true;
					this.text(block.name);
					this.text(this.#options.json(block.arguments));
					break;
				case "redactedThinking":
					redacted = true;
					if (plan.redacted) this.text(block.data);
					break;
				case "anthropicServerTool":
					if (plan.serverTools) this.text(this.#options.json(block.block));
					break;
			}
		});
		const total = this.total();
		if (plan.outputFloor === undefined || plan.outputFloor === null) return total;
		// A turn whose tool calls ended without a tool-use stop loses its signatures.
		const abandoned = toolCall && !plan.keepsAbandonedSignatures && !invalidStop && stop !== "toolUse";
		return redacted || (signedThinking && !abandoned) ? Math.max(total, plan.outputFloor) : total;
	}

	/** Whether the block replays with a signature. */
	#thinking(block: Fields, plan: ReplayPlan): boolean {
		const mode = plan.thinking as number;
		if (mode === TEXT) this.text(block.thinking);
		if (mode === DEMOTED && typeof block.thinking === "string") this.text(this.#options.demote(block.thinking));
		if (mode !== NATIVE && mode !== SIGNATURE_GATED) return false;
		const signature = block.thinkingSignature;
		if (mode === SIGNATURE_GATED && !this.#options.keepsThinking(signature)) return false;
		this.text(block.thinking);
		if (typeof signature !== "string" || signature === "") return false;
		if (plan.signatures) this.text(signature);
		return true;
	}
}
