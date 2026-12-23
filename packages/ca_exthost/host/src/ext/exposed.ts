/** Plain-object views of extension objects, whose functions then cross to omb as callables. */

/** The data and methods of `value`, its prototype chain included, with methods bound to it. */
export function exposed(value: object, skip: readonly string[] = []): Record<string, unknown> {
	const view: Record<string, unknown> = {};
	for (let object: object | null = value; object !== null && object !== Object.prototype; object = Object.getPrototypeOf(object)) {
		for (const name of Object.getOwnPropertyNames(object)) {
			if (name === "constructor" || Object.hasOwn(view, name) || skip.includes(name)) continue;
			const member: unknown = Reflect.get(value, name);
			view[name] = typeof member === "function" ? member.bind(value) : member;
		}
	}
	return view;
}

export function messageOf(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}
