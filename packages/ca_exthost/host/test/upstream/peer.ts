/**
 * omb for upstream's own tests: answers natives with the real addon, assets, and tools with
 * upstream's unmodified classes. Started by preload.ts; `argv`: prepared tree, pipe directory.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { FakeOmb } from "../fake-omb";
import { requireScratchHome } from "../../build/scratch";

requireScratchHome();

const [tree, dir] = process.argv.slice(2) as [string, string];
const packages = path.join(tree, "packages");
const natives = await import(path.join(packages, "natives/native/index.js"));

const TOOL_CLASSES: Record<string, [file: string, name: string]> = {
	bash: ["tools/bash", "BashTool"],
	edit: ["edit/index", "EditTool"],
	glob: ["tools/glob", "GlobTool"],
	grep: ["tools/grep", "GrepTool"],
	read: ["tools/read", "ReadTool"],
	write: ["tools/write", "WriteTool"],
};

async function toolOf({ tool, cwd, overrides }: any): Promise<any> {
	const [file, name] = TOOL_CLASSES[tool]!;
	const { [name]: Tool } = await import(path.join(packages, "coding-agent/src", `${file}.ts`));
	const { Settings } = await import(path.join(packages, "coding-agent/src/config/settings.ts"));
	return new Tool({ cwd, hasUI: false, getSessionFile: () => null, getSessionSpawns: () => null, settings: Settings.isolated(flatten(overrides)) });
}

/** `{a:{b:1}}` as `{"a.b":1}`, the form Settings.isolated takes. */
function flatten(value: any, prefix = ""): Record<string, unknown> {
	const flat: Record<string, unknown> = {};
	for (const [key, item] of Object.entries(value ?? {})) {
		if (typeof item === "object" && item !== null && !Array.isArray(item)) Object.assign(flat, flatten(item, `${prefix}${key}.`));
		else flat[prefix + key] = item;
	}
	return flat;
}

const objects = new Map<number, any>();

function hold(object: object): number {
	const id = objects.size + 1;
	objects.set(id, object);
	return id;
}

function answer(value: any): any {
	const name = value?.constructor?.name;
	const isNative = typeof name === "string" && typeof natives[name] === "function" && value instanceof natives[name];
	return isNative ? { $native: name, id: hold(value) } : (value ?? null);
}

const omb = await FakeOmb.start({
	attach: true,
	early: true,
	dir,
	handlers: {
		asset: ({ name }) => ({
			text: fs.readFileSync(path.join(packages, "catalog/src", name === "rules.json" ? "compat/rules.json" : name), "utf8"),
		}),
		native: async ({ name, args }) => answer(await name.split(".").reduce((from: any, key: string) => from[key], natives)(...args.map(plain))),
		"native.new": ({ class: name, args }) => hold(new natives[name](...args.map(plain))),
		"native.member": async ({ id, member, args, get }) => {
			const object = objects.get(id);
			return answer(get ? object[member] : await object[member](...args.map(plain)));
		},
		"tools.describe": async params => {
			const tool = await toolOf(params);
			const { label, description, parameters, hidden, deferrable, approval, loadMode, strict } = tool;
			const { toolWireSchema } = await import(path.join(packages, "ai/src/utils/schema/wire.ts"));
			return {
				label,
				description,
				parameters: toolWireSchema({ name: tool.name, description, parameters }),
				hidden,
				deferrable,
				approval: typeof approval === "function" ? "exec" : approval,
				loadMode,
				strict,
			};
		},
		"tools.approvalTargets": async params => (await toolOf(params)).approvalCacheTargets?.(params.args) ?? null,
		"tools.execute": async ({ toolCallId, params, onUpdate, ...scope }) => {
			const update = onUpdate && ((partial: unknown) => void omb.callFn(onUpdate, partial).catch(() => {}));
			return JSON.parse(JSON.stringify(await (await toolOf(scope)).execute(toolCallId, params, undefined, update)));
		},
		// Upstream's unmodified providers; the tests give each request a `fetch` of their own.
		"ai.stream": async ({ function: name, api, model, context, perCall, sideRequestStart, options, onEvent }) => {
			const { fetchOnWorker, ...rest } = revive(options ?? {});
			if (!fetchOnWorker) throw new Error("A test request without its own fetch");
			const ai = await import(path.join(packages, "ai/src/stream.ts"));
			const { toWireEvent } = await import(path.join(tree, "packages/omb-exthost/src/assistant-events.ts"));
			const marks = await import(path.join(packages, "ai/src/utils/block-symbols.ts"));
			const request = revive(context);
			for (const index of perCall ?? []) marks.markPerCallContextMessage(request.messages[index]);
			for (const index of sideRequestStart ?? []) marks.markSideRequestStart(request.messages[index]);
			const events = ai[name](revive(api ? { ...model, api } : model), request, { ...rest, fetch: fetchThrough(fetchOnWorker) });
			for await (const event of events) await omb.callFn(onEvent, JSON.parse(JSON.stringify(toWireEvent(event))));
			return JSON.parse(JSON.stringify(await events.result()));
		},
	},
});

// `bun test` runs no exit handlers, so the end of the pipes is what says that the tests are over.
void omb
	.until(() => omb.ended)
	.catch(() => {})
	.finally(() => {
		fs.rmSync(dir, { recursive: true, force: true });
		process.exit(0);
	});

/** A value of the wire for upstream's providers. */
function revive(value: any): any {
	if (typeof value !== "object" || value === null) return value;
	if (Array.isArray(value)) return value.map(revive);
	if (value.__rpc === "fn") return async (...args: unknown[]) => revive(await omb.callFn(value, ...args));
	if (value.__rpc === "bytes") return new Uint8Array(Buffer.from(value.v, "base64"));
	if (value.__rpc === "re") return new RegExp(value.v, value.f);
	if (value.__rpc === "map") return new Map(value.v.map(revive));
	if (value.__rpc === "set") return new Set(value.v.map(revive));
	if (value.__rpc === "undef" || value.__rpc === "sig") return undefined;
	if (value.__rpc) throw new Error(`No ${value.__rpc} expected in a model request`);
	return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, revive(item)]));
}

/** `fetch` by the caller's own function, whose answer body is read piece by piece. */
function fetchThrough(fetchOnWorker: (request: object) => Promise<any>): typeof fetch {
	return (async (input: string | URL | Request, init?: RequestInit) => {
		const request = new Request(input, init);
		const body = { __rpc: "bytes", v: Buffer.from(await request.arrayBuffer()).toString("base64") };
		const { body: answer, ...head } = await fetchOnWorker({ url: request.url, method: request.method, headers: [...request.headers], body, redirect: request.redirect });
		const chunks: Uint8Array[] = [];
		for (let chunk = await answer?.read(); chunk; chunk = await answer.read()) chunks.push(chunk);
		return new Response(Buffer.concat(chunks), head);
	}) as typeof fetch;
}

/** What the addon takes for `value` of the wire. */
function plain(value: any): any {
	if (typeof value !== "object" || value === null || Array.isArray(value)) return value;
	if (value.$native) return objects.get(value.id);
	if (value.__rpc === "undef") return undefined;
	if (value.__rpc === "fn") return (...args: unknown[]) => void omb.callFn(value, ...args).catch(() => {});
	if (value.__rpc === "sig") return undefined;
	if (value.__rpc) return value;
	return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, plain(item)]));
}
