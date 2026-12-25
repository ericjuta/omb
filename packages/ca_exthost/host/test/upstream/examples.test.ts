/** Every example upstream ships loads in the bundle (OMB_UPSTREAM_TREE: a prepared upstream checkout, see run.ts). */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as path from "node:path";
import { openSession, type TestSession } from "../session";

const tree = process.env.OMB_UPSTREAM_TREE;
const examples = path.join(tree ?? "", "packages/coding-agent/examples");

/** Entry files of one kind: single files, and folders with an index file. */
function entriesOf(kind: string): string[] {
	const dir = path.join(examples, kind);
	return fs
		.readdirSync(dir, { withFileTypes: true })
		.flatMap(entry => {
			const file = path.join(dir, entry.name);
			if (!entry.isDirectory()) return /\.tsx?$/.test(entry.name) ? [file] : [];
			return ["index.ts", "index.tsx", `${entry.name}.ts`].map(name => path.join(file, name)).filter(fs.existsSync).slice(0, 1);
		})
		.sort();
}

if (!tree) test.skip("upstream's examples: OMB_UPSTREAM_TREE is not set, use test/upstream/run.ts", () => {});
else describe("examples", () => {
	let host: TestSession;
	beforeAll(async () => {
		host = await openSession();
	}, 60_000);
	afterAll(() => host.omb.stop());

	let next = 0;
	const open = async (parts: object) => {
		const { params } = host.omb.sent.find(m => m.method === "session.open")!;
		const session = `example-${++next}`;
		const opened = await host.omb.request("session.open", { ...params, session, ...parts });
		await host.omb.request("session.initialize", { session, mode: "print" });
		return opened;
	};
	for (const kind of ["extensions", "hooks"])
		for (const file of entriesOf(kind))
			test(path.relative(examples, file), async () => {
				const { errors, extensions } = await open({ extensions: [file] });
				expect(errors).toEqual([]);
				expect(extensions).toHaveLength(1);
			});
	for (const file of entriesOf("custom-tools"))
		test(path.relative(examples, file), async () => {
			const { errors, extensions } = await open({ customTools: [{ path: file }] });
			expect(errors).toEqual([]);
			expect(extensions[0].tools.length).toBeGreaterThan(0);
		});
});
