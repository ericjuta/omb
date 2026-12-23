/** Records upstream's own tests: `bun test --preload` this file; see `select-record.ts`. */
import { expect } from "bun:test";
import { labels } from "./select-record.ts";

labels.current = () => {
	const state = (expect as any).getState();
	return `${String(state.testPath).split("/").pop()!.replace(/\.test\.ts$/, "")}: ${state.currentTestName}`;
};
