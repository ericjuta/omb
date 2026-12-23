/** The pinned upstream commit and private copies of the part of it that the client needs. */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

export const clientDir = path.resolve(import.meta.dir, "..");

const pin = JSON.parse(fs.readFileSync(path.join(clientDir, "upstream.json"), "utf8")) as { commit: string; bun: string };

/** The manifests of all workspace packages: the lock file covers every one of them. */
const PARTS = ["LICENSE", "bun.lock", "bunfig.toml", "package.json", "patches", "tsconfig.base.json", ":(glob)packages/*/package.json", ":(glob)packages/tsconfig*.json", "packages/stats", "packages/utils"];

function option(name: string): string | undefined {
	const index = process.argv.indexOf(`--${name}`);
	if (index < 0) return undefined;
	const value = process.argv[index + 1];
	if (value === undefined) throw new Error(`--${name} needs a value`);
	return value;
}

function run(command: string[], cwd: string): void {
	const result = Bun.spawnSync(command, { cwd, stdout: "pipe", stderr: "pipe" });
	if (result.exitCode !== 0) throw new Error(`${command.join(" ")}: ${result.stderr.toString()}`);
}

export interface Tree {
	readonly root: string;
	dispose(): void;
}

/**
 * A copy of the pinned commit (from `--upstream`) with upstream's locked dependencies. It is temporary, unless
 * `--tree` names a directory for it: that one is filled when it does not exist, and used as it is when it does.
 */
export function prepareTree(): Tree {
	if (Bun.version !== pin.bun) throw new Error(`Use Bun ${pin.bun}, not ${Bun.version}: the output depends on it.`);
	const kept = option("tree");
	const keep = (root: string): Tree => ({ root, dispose() {} });
	if (kept && fs.existsSync(kept)) return keep(checked(fs.realpathSync(kept)));
	const upstream = path.resolve(option("upstream") ?? path.join(os.homedir(), ".cache/omb/oh-my-pi"));
	if (kept) fs.mkdirSync(kept, { recursive: true });
	const root = fs.realpathSync(kept ?? fs.mkdtempSync(path.join(os.tmpdir(), "omb-stats-client-")));
	const dispose = (): void => fs.rmSync(root, { recursive: true, force: true });
	try {
		run(["sh", "-c", 'set -e; up=$1 root=$2 commit=$3; shift 3; git -C "$up" archive -o "$root/upstream.tar" "$commit" -- "$@"; tar -xf "$root/upstream.tar" -C "$root"; rm "$root/upstream.tar"', "sh", upstream, root, pin.commit, ...PARTS], clientDir);
		checked(root);
		run([process.execPath, "install", "--frozen-lockfile", "--ignore-scripts", "--filter", "@oh-my-pi/omp-stats"], root);
	} catch (error) {
		dispose();
		throw error;
	}
	return kept ? keep(root) : { root, dispose };
}

function checked(root: string): string {
	if (!fs.readFileSync(path.join(root, "bun.lock")).equals(fs.readFileSync(path.join(clientDir, "bun.lock"))))
		throw new Error("The bun.lock of the upstream copy is not the one committed here.");
	return root;
}
