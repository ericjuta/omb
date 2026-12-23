/**
 * Proxies for the objects upstream shares between its engine and extensions. omb owns each one and
 * sends it as a `{"__rpc":"obj"}` reference; every public member of the upstream class reaches it.
 */
import members from "omb-live-members";
import type { RemoteObject, RpcApi } from "@oh-my-pi/pi-coding-agent/thread/rpc";

export type Remote = RemoteObject<RpcApi>;

export interface LiveClassOptions {
	/** The upstream class, so that `instanceof` holds. */
	readonly base?: { readonly prototype: object };
	/** Members answered in this process instead of by omb. */
	readonly local?: (remote: Remote) => object;
}

/** The function that builds the proxy of one `className` object. */
export function liveClass(className: string, options: LiveClassOptions = {}): (remote: Remote) => object {
	const table = members[className];
	if (!table) throw new Error(`No member table for ${className}`);
	const remotes = new WeakMap<object, Remote>();
	const remoteOf = (self: object): Remote => {
		// A context object may delegate to the proxy through its prototype.
		for (let object: object | null = self; object !== null; object = Object.getPrototypeOf(object)) {
			const remote = remotes.get(object);
			if (remote) return remote;
		}
		throw new TypeError(`Not a ${className} of this host`);
	};
	const prototype: object = Object.create(options.base?.prototype ?? Object.prototype, {
		constructor: { value: options.base ?? Object, configurable: true, writable: true },
	});
	for (const [name, mode] of Object.entries(table)) {
		const forward =
			mode === "get"
				? function (this: object): unknown {
						return remoteOf(this).callSync(name);
					}
				: function (this: object, ...args: unknown[]): unknown {
						return remoteOf(this)[mode](name, ...args);
					};
		Object.defineProperty(forward, "name", { value: name });
		Object.defineProperty(
			prototype,
			name,
			mode === "get"
				? { get: forward, configurable: true, enumerable: true }
				: { value: forward, writable: true, configurable: true },
		);
	}
	return remote => {
		const object: object = Object.create(prototype);
		remotes.set(object, remote);
		if (options.local) Object.defineProperties(object, Object.getOwnPropertyDescriptors(options.local(remote)));
		return object;
	};
}
