/**
 * Model requests of extensions. omb sends every request to a provider, with its own credentials,
 * retries and refusals; these stand in for upstream's request functions and carry the request there.
 */
import type { Api, AssistantMessage, Context, Model, SimpleStreamOptions } from "@oh-my-pi/pi-ai";
import { getCustomApi } from "@oh-my-pi/pi-ai/api-registry";
import { isApiKeyResolver, resolveApiKeyOnce } from "@oh-my-pi/pi-ai/auth-retry";
import { isPerCallContextMessage, isSideRequestStart } from "@oh-my-pi/pi-ai/utils/block-symbols";
import { AssistantMessageEventStream } from "@oh-my-pi/pi-ai/utils/event-stream";
import { withThinkingLoopGuard } from "@oh-my-pi/pi-ai/utils/thinking-loop";
import { proxyStreamSimple, workerFetch } from "@oh-my-pi/pi-coding-agent/thread/services/model-registry-mirror";
import { eventReader, type WireEvent } from "../assistant-events";
import { call } from "../host";

type Options = SimpleStreamOptions & Record<string, any>;
type StreamFunction = (model: Model<Api>, context: Context, options?: Options) => AssistantMessageEventStream;

/** Indexes of the messages upstream marks with a symbol, which JSON cannot hold; prompt caching depends on them. */
function marked({ messages }: Context, isMarked: (message: object) => boolean): number[] | undefined {
	const indexes = messages.flatMap((message, index) => (isMarked(message) ? index : []));
	return indexes.length > 0 ? indexes : undefined;
}

/** `api`: the implementation to use, when the caller named one instead of leaving it to the model. */
function ombStream(name: "stream" | "streamSimple", api?: string): StreamFunction {
	return proxyStreamSimple((model, context, options, sink) => {
		const read = eventReader();
		return call("ai.stream", {
			function: name,
			api,
			model,
			context,
			perCall: marked(context, isPerCallContextMessage),
			sideRequestStart: marked(context, isSideRequestStart),
			options,
			onEvent: (event: WireEvent) => void sink(read(event)),
		});
	}) as StreamFunction;
}

/** A custom API registered in this process runs here, with its key resolved as upstream resolves it. */
function localStream(run: StreamFunction, model: Model<Api>, context: Context, options: Options = {}): AssistantMessageEventStream {
	const { apiKey } = options;
	if (!isApiKeyResolver(apiKey)) return run(model, context, options);
	const outer = new AssistantMessageEventStream();
	void (async () => {
		const key = await resolveApiKeyOnce(apiKey, options.signal);
		const inner = run(model, context, { ...options, apiKey: key });
		for await (const event of inner) outer.push(event);
		if (!outer.done) outer.end(await inner.result());
	})().catch(error => outer.fail(error));
	return outer;
}

function dispatching(name: "stream" | "streamSimple"): StreamFunction {
	const remote = ombStream(name);
	return (model, context, options) => {
		const custom = getCustomApi(model.api);
		if (!custom) return remote(model, context, options);
		return withThinkingLoopGuard(model, context, options as never, (ctx, opts) =>
			localStream(custom[name] as never, model, ctx, opts as never),
		);
	};
}

async function finalMessage(response: AssistantMessageEventStream): Promise<AssistantMessage> {
	for await (const _event of response) {
		// Nobody reads the deltas; draining keeps them from piling up.
	}
	return response.result();
}

export const stream = dispatching("stream");
export const streamSimple = dispatching("streamSimple");
export const complete = (...args: Parameters<StreamFunction>): Promise<AssistantMessage> => finalMessage(stream(...args));
export const completeSimple = (...args: Parameters<StreamFunction>): Promise<AssistantMessage> => finalMessage(streamSimple(...args));

/** Upstream's exported function for one API, such as `streamAnthropic`; without `api` the model decides. */
export const providerStream = (api?: string): StreamFunction => ombStream("stream", api);

/** What crosses in place of an options record: its `fetch`, if any, stays here and is called back. */
function wireOptions({ fetch, ...options }: Options = {}): Options {
	return { ...options, fetchOnWorker: fetch && workerFetch(fetch as never) };
}

/** A request with one answer: `embed`, `generateImage`, `rerank` and the like. */
export function unary(name: string): (model: Model<Api>, request: any, options?: Options) => Promise<any> {
	return async (model, request, options) => {
		if (request?.audio instanceof Blob) request = { ...request, audio: new Uint8Array(await request.audio.arrayBuffer()) };
		return call("ai.call", { function: name, model, request, options: wireOptions(options) });
	};
}

/** Video bytes arrive piece by piece as they are read. */
export async function downloadVideo(model: Model<Api>, jobId: string, options?: Options): Promise<any> {
	const { body, ...content } = await unary("downloadVideo")(model, jobId, options);
	return {
		...content,
		body: new ReadableStream<Uint8Array>(
			{
				async pull(controller) {
					const chunk = await body.read();
					if (chunk === undefined || chunk === null) controller.close();
					else controller.enqueue(chunk);
				},
				cancel: reason => body.cancel(reason),
			},
			{ highWaterMark: 0 },
		),
	};
}

/** `NativeJudge.judge`: `judge` is what its constructor was given. */
export function judge(judge: Options, request: object, options?: Options): Promise<any> {
	return call("ai.judge", { judge: wireOptions(judge), request, options });
}

