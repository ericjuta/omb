/** omp's built-in tool classes as extensions construct them; omb describes and runs the tool. */
import type { AgentToolResult, AgentToolUpdateCallback } from "@oh-my-pi/pi-agent-core";
import { call, callSync, type Params } from "./host";

interface SessionLike {
	readonly cwd?: string;
	readonly settings?: { readonly isMirror?: boolean; mirrorState?(): { readonly overrides: unknown } };
}

/** What `tools.describe` answers: the data members of upstream's AgentTool. */
type Description = Readonly<Record<string, unknown>>;

const DESCRIBED = [
	"label",
	"description",
	"parameters",
	"hidden",
	"deferrable",
	"approval",
	"loadMode",
	"strict",
	"summary",
	"interruptible",
	"concurrency",
] as const;

export function remoteToolClass(className: string, tool: string): new (session?: SessionLike) => object {
	class RemoteTool {
		readonly name = tool;
		readonly #scope: Params;
		#description: Description | undefined;

		constructor(session?: SessionLike) {
			const settings = session?.settings;
			// A private Settings.isolated() differs from omb's settings only by its overrides.
			const overrides = settings && !settings.isMirror ? settings.mirrorState?.().overrides : undefined;
			this.#scope = { tool, cwd: session?.cwd ?? process.cwd(), ...(overrides ? { overrides } : {}) };
		}

		describe(): Description {
			return (this.#description ??= callSync("tools.describe", this.#scope) as Description);
		}

		approvalCacheTargets(args: unknown): readonly string[] | undefined {
			return callSync("tools.approvalTargets", { ...this.#scope, args }) ?? undefined;
		}

		execute(
			toolCallId: string,
			params: unknown,
			signal?: AbortSignal,
			onUpdate?: AgentToolUpdateCallback<unknown>,
		): Promise<AgentToolResult<unknown>> {
			return call("tools.execute", { ...this.#scope, toolCallId, params, signal, onUpdate });
		}
	}
	for (const name of DESCRIBED) {
		Object.defineProperty(RemoteTool.prototype, name, {
			get(this: RemoteTool) {
				return this.describe()[name];
			},
			configurable: true,
		});
	}
	Object.defineProperty(RemoteTool, "name", { value: className });
	return RemoteTool;
}
