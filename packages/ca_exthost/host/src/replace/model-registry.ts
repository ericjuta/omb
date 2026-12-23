/** The class extensions name as `ModelRegistry`; its objects are proxies of omb's registry (src/ext/objects.ts). */
import { EngineExportError } from "../engine";

export class ModelRegistry {
	constructor() {
		throw new EngineExportError("ModelRegistry");
	}

	/** Legacy spelling of the constructor. */
	static create(): never {
		throw new EngineExportError("ModelRegistry");
	}
}
