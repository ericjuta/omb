/** The tool definitions of upstream's MCP server, as it sends them: `fixtures/tools.json`. */
import * as path from "node:path";

if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);

const [upstream, , fixtures] = process.argv.slice(2) as [string, string, string];
const { TOOLS } = await import(path.join(upstream, "packages/mnemopi/src/mcp-tools.ts"));
await Bun.write(path.join(fixtures, "tools.json"), `${JSON.stringify(TOOLS)}\n`);
