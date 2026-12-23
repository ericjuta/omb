/** Asks `Bun.secrets` for upstream's entry, or stores the argument there. Only for vault.sh, with its stand-in for libsecret. */
import { homedir } from "node:os";

const scratch = process.env.ORACLE_SCRATCH;
if (!scratch || !process.env.SECRET_LOG || !homedir().startsWith(`${scratch}/`)) process.exit(1);
const entry = { service: "sh.omp.agent", name: "credential-key" };
const value = process.argv[2];
try {
	if (value === undefined) console.log(String(await Bun.secrets.get(entry)));
	else {
		await Bun.secrets.set({ ...entry, value });
		console.log("stored");
	}
} catch (error) {
	console.log(`error ${(error as Error).message}`);
}
