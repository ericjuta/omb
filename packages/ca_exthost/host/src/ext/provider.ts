/**
 * Provider configurations extensions register, in the form omb receives them. Upstream already
 * turns the streaming, image, search and OAuth parts into callables for its worker threads; the
 * parts that stay on upstream's main thread are added here, because that side is omb.
 */
import { logger } from "@oh-my-pi/pi-utils";
import type { ModelRegistry, ProviderConfigInput } from "@oh-my-pi/pi-coding-agent/config/model-registry";
import { toWireMirrorBatch } from "@oh-my-pi/pi-coding-agent/thread/services/model-registry-mirror";
import { toWireEvent } from "../assistant-events";
import { exposed } from "./exposed";

export interface ProviderRegistration {
	readonly name: string;
	readonly config: ProviderConfigInput;
	readonly sourceId?: string;
}

const usageLogger = {
	debug: (message: string, meta?: Record<string, unknown>) => logger.debug(message, meta),
	warn: (message: string, meta?: Record<string, unknown>) => logger.warn(message, meta),
};

export function toWireRegistration({ name, config, sourceId }: ProviderRegistration, registry: ModelRegistry): object {
	const batch = { changes: [{ kind: "register", provider: name, config, sourceId }] };
	const [change] = toWireMirrorBatch(batch as never, registry).changes as unknown as [{ config: Record<string, unknown> }];
	const wire = change.config;
	for (const name of ["streamOnMain", "streamHookOnMain"]) {
		const run = wire[name] as ((...args: any[]) => unknown) | undefined;
		if (run) wire[name] = (model: never, context: never, options: never, sink: (event: object) => unknown) =>
			run(model, context, options, (event: never) => sink(toWireEvent(event)));
	}
	const { usage, credentials, discoverModels } = config;
	if (usage) {
		wire.usage = {
			...exposed(usage, ["fetchUsage"]),
			// `fetch` and the logger are this process's own; omb sends the rest of the context.
			fetchUsage: (params: never, context: object) => usage.fetchUsage(params, { logger: usageLogger, ...context, fetch } as never),
		};
	}
	if (credentials) wire.credentials = exposed(credentials);
	if (discoverModels) wire.discoverModels = (context: object) => discoverModels.call(config, { ...context, fetch } as never);
	return { name, sourceId, config: wire };
}
