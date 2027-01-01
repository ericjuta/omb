/** The pinned upstream commit and private copies of it. */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

export const hostDir = path.resolve(import.meta.dir, "..");

export const pin = JSON.parse(fs.readFileSync(path.join(hostDir, "upstream.json"), "utf8")) as {
	repository: string;
	commit: string;
	version: string;
	/** The version that the bundle gives as its own, as all of omb does (`PORTING.md`). */
	identity: string;
	bun: string;
	assets: Record<string, { path: string; sha256: string }>;
	/** The native addon upstream's own tests need; the bundle does not. */
	addon: { url: string; member: string; path: string; sha256: string };
};

export function option(name: string): string | undefined {
	const index = process.argv.indexOf(`--${name}`);
	return index < 0 ? undefined : process.argv[index + 1];
}

/** Where `--upstream` is without the option. */
export const defaultUpstream = (): string => path.join(os.homedir(), `.cache/omb/oh-my-pi-${pin.version}`);

export function run(command: string[], cwd: string, env: Record<string, string | undefined> = process.env): void {
	const result = Bun.spawnSync(command, { cwd, env, stdout: "pipe", stderr: "pipe" });
	if (result.exitCode !== 0) throw new Error(`${command.join(" ")}: ${result.stderr.toString()}`);
}

export interface Tree {
	readonly root: string;
	dispose(): void;
}

/** `--tree`, or a private copy of the pinned commit (from `--upstream`) with upstream's locked dependencies. */
export function prepareTree(): Tree {
	if (Bun.version !== pin.bun) throw new Error(`Use Bun ${pin.bun}, not ${Bun.version}: the output depends on it.`);
	const given = option("tree");
	// Bun names files by their real path, and the plugins and notices compare with the root.
	if (given) return { root: fs.realpathSync(given), dispose() {} };
	const upstream = path.resolve(option("upstream") ?? defaultUpstream());
	const root = fs.realpathSync(fs.mkdtempSync(path.join(process.env.TMPDIR ?? os.tmpdir(), "omb-exthost-")));
	const dispose = (): void => fs.rmSync(root, { recursive: true, force: true });
	try {
		run(["sh", "-c", `git -C "$1" archive ${pin.commit} | tar -x -C "$2"`, "sh", upstream, root], hostDir);
		run([process.execPath, "install", "--frozen-lockfile", "--ignore-scripts"], root);
	} catch (error) {
		dispose();
		throw error;
	}
	return { root, dispose };
}
