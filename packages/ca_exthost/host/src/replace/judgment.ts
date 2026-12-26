/** omb's judge in the place of upstream's: omb chooses the model, has the key, keeps answers and notes the cost. */
import type { Judge, JudgeOptions, JudgmentRequest, JudgmentResult, Model, Questions } from "@oh-my-pi/pi-ai";
import { EngineExportError } from "../engine";
import { call, callSync } from "../host";

interface JudgeDeps {
	readonly sessionModel?: Model;
	readonly purpose?: string;
}

/** Upstream's `ChainJudge`, as far as a caller sees it. */
export class ChainJudge implements Judge {
	readonly #deps: JudgeDeps;

	constructor(deps: JudgeDeps) {
		this.#deps = deps;
	}

	/** The model of the role `judge`, else that of the session. */
	primaryModel(): Model | undefined {
		return (callSync("session.judgeModel", {}) as Model | null) ?? this.#deps.sessionModel;
	}

	judge<Q extends Questions>(request: JudgmentRequest<Q>, options?: JudgeOptions): Promise<JudgmentResult<Q>> {
		return call("ai.judge", { purpose: this.#deps.purpose ?? "judge", withSessionModel: this.#deps.sessionModel !== undefined, request, options }) as never;
	}
}

export const resolveJudge = (deps: JudgeDeps): ChainJudge => new ChainJudge(deps);
/** omb does both itself. */
export const journalJudgmentUsage = (): undefined => undefined;
export const sharedJudgmentCache = (): undefined => undefined;

const missing = (name: string) => (): never => {
	throw new EngineExportError(name);
};
export const kindOf = missing("kindOf");
export const hasNativeJudge = missing("hasNativeJudge");
export const judgeAnswersBoxes = missing("judgeAnswersBoxes");
export const judgeGateOpen = missing("judgeGateOpen");
export const nativeJudgeRejection = missing("nativeJudgeRejection");
export const onJudgeRejection = missing("onJudgeRejection");
export const judgeNatively = missing("judgeNatively");
