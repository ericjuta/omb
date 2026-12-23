/**
 * Stand-ins for upstream exports that need omp's engine in this process.
 *
 * They can be imported, compared and passed around. Using one throws, so an extension fails at
 * the line that needs the engine and not when it loads.
 */
import { remoteToolClass } from "./remote-tool";

export class EngineExportError extends Error {
	constructor(readonly exportName: string) {
		super(
			`"${exportName}" from @oh-my-pi/pi-coding-agent runs omp's own engine, which omb's extension host does not contain. ` +
				"Use the extension API (pi.* and ctx.*) instead; packages/ca_exthost/PARITY.md lists every export this concerns.",
		);
		this.name = "EngineExportError";
	}
}

export class MissingModuleError extends Error {
	constructor(readonly specifier: string) {
		super(
			`"${specifier}" is not offered by omb's extension host. ` +
				"packages/ca_exthost/PARITY.md lists the modules it leaves out and why.",
		);
		this.name = "MissingModuleError";
	}
}

/** A function that sends requests to a provider, or a part of one. */
export class ProviderExportError extends Error {
	constructor(readonly exportName: string) {
		super(
			`"${exportName}" is part of omp's provider implementations. omb sends all provider requests itself: ` +
				"use stream, complete, streamSimple or completeSimple from @oh-my-pi/pi-ai, or ctx.modelRegistry.authStorage for accounts.",
		);
		this.name = "ProviderExportError";
	}
}

/** What only serves to pass for a provider's own client. */
export class DisguiseExportError extends Error {
	constructor(readonly exportName: string) {
		super(`"${exportName}" makes a request look like it comes from a provider's own client. omb leaves it out on purpose.`);
		this.name = "DisguiseExportError";
	}
}

/** A stand-in for engine export `name`. */
export const engineExport = (name: string): any => refusing(name, () => new EngineExportError(name));
export const providerExport = (name: string): any => refusing(name, () => new ProviderExportError(name));
export const disguiseExport = (name: string): any => refusing(name, () => new DisguiseExportError(name));

function refusing(name: string, error: () => Error): any {
	const refuse = (): never => {
		throw error();
	};
	return new Proxy(function () {}, {
		apply: refuse,
		construct: refuse,
		get(target, property) {
			// What `await`, `instanceof`, `class extends` checks and inspection read without using the value.
			if (property === "then" || property === Symbol.toStringTag) return undefined;
			if (property === "name") return name;
			if (property === "prototype") return target.prototype;
			if (property === Symbol.hasInstance) return () => false;
			return refuse();
		},
	});
}

/** A stand-in for the class of omp's built-in `tool`: omb runs the tool. */
export function toolProxy(className: string, tool: string): any {
	return remoteToolClass(className, tool);
}
