import "./offline_only";
import { Database } from "bun:sqlite";
import { AgentStorage } from "./src/session/agent-storage";
const p = `${process.argv[2]}.db`;
await AgentStorage.open(p);
AgentStorage.close();
const db = new Database(p);
const rows = db.query("SELECT name || ': ' || COALESCE(sql, '') AS t FROM sqlite_schema ORDER BY name").all() as any[];
await Bun.write(process.argv[2]!, rows.map(r => r.t).join("\n") + "\n");
