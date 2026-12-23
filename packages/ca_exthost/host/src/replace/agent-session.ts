/** The class extensions name as `AgentSession`; its objects are proxies of omb's sessions (src/ext/objects.ts). */
import { EngineExportError } from "../engine";

export class AgentSession {
	constructor() {
		throw new EngineExportError("AgentSession");
	}
}
