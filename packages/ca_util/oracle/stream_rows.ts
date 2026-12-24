// Records what upstream leaves of terminal rows, as lines of `[row, kept]`:
//   ../../scripts/offline bun oracle/stream_rows.ts <upstream checkout> > fixtures/stream_rows.jsonl
import * as path from "node:path";
import { plugin } from "bun";

if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);

const upstream = path.resolve(process.argv[2]!);
plugin({
	name: "workspace",
	setup(build) {
		build.module("@oh-my-pi/pi-wire", async () => ({ exports: await import(path.join(upstream, "packages/wire/src/index.ts")), loader: "object" }));
	},
});
const { normalizeStreamRow } = await import(path.join(upstream, "packages/coding-agent/src/stream/paint-encoder.ts"));
const E = "\x1b";
const rows = [
	"", "plain ü 漢 😀", "tab\there", "bell\x07 del\x7f c1\u0085\u009b nbsp\u00a0", `${E}[1;31mred${E}[0m`, `${E}[2Kcleared${E}[10;5Hmoved`, `${E}[31`, `cut${E}[`, `cut${E}`,
	`${E}]8;;https://a.b/c${E}\\link${E}]8;;${E}\\`, `${E}]8;;https://a.b\x07link${E}]8;;\x07!`, `${E}]0;title\x07text`, `${E}]66;s=2;Big${E}\\ rest`, `${E}]66;none${E}\\ rest`,
	`${E}]1337;File=inline=1:AAAA\x07x`, `${E}]1337;x;File=1\x07x`, `${E}]1337;SetMark\x07x`, `a${E}_Ga=T,f=100;AAAA${E}\\b`, `a${E}_Gi=1,a=p${E}\\b`, `a${E}_GU=1,a=q${E}\\b`, `a${E}_Ga=p;AAAA${E}\\b`,
	`a${E}_Ga=d,i=1${E}\\b`, `a${E}_other${E}\\b`, `a${E}P1;1q#0~${E}\\b`, `a${E}P+q544e${E}\\b`, `a${E}Ptmux;${E}${E}[31mred${E}\\b`, `a${E}Ptmux;${E}${E}_Ga=T;AA${E}${E}\\${E}\\b`,
	`a${E}(0b`, `a${E}7b`, `a${E}é b`, `a${E}]8;;open`, `${"\u{10eeee}"}xy`, `${E}[38;5;1mü${E}[m${E}[?25l`,
];
for (const row of rows) console.log(JSON.stringify([row, normalizeStreamRow(row)]));
