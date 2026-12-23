/**
 * Databases as older versions of omp left them. Those of `WHOLE` are complete. Those of `AGED` are `base.sql`, a
 * database of today's schema over a part of the sessions, changed by the given statements, as upstream's migration
 * tests make them.
 */

/** Session files that `base.sql` covers. */
export const BASE_FILES = /^--work--forks--\/|_(?:spv5|sppl|spfk|repl|appr|side)\.jsonl$/;

const FORKS = "<ROOT>/.omp/agent/sessions/--work--forks--";
const SHOP = "<ROOT>/.omp/agent/sessions/--work--shop--";
const AT = 1793900000000;

const FIRST_MESSAGES = `CREATE TABLE messages (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	session_file TEXT NOT NULL,
	entry_id TEXT NOT NULL,
	folder TEXT NOT NULL,
	model TEXT NOT NULL,
	provider TEXT NOT NULL,
	api TEXT NOT NULL,
	timestamp INTEGER NOT NULL,
	duration INTEGER,
	ttft INTEGER,
	stop_reason TEXT NOT NULL,
	error_message TEXT,
	input_tokens INTEGER NOT NULL,
	output_tokens INTEGER NOT NULL,
	cache_read_tokens INTEGER NOT NULL,
	cache_write_tokens INTEGER NOT NULL,
	total_tokens INTEGER NOT NULL,
	%PREMIUM%cost_input REAL NOT NULL,
	cost_output REAL NOT NULL,
	cost_cache_read REAL NOT NULL,
	cost_cache_write REAL NOT NULL,
	cost_total REAL NOT NULL,
	UNIQUE(session_file, entry_id)
);
CREATE INDEX idx_messages_timestamp ON messages(timestamp);
CREATE INDEX idx_messages_session ON messages(session_file);
`;
const PREMIUM = "premium_requests REAL NOT NULL,\n\t";
const OFFSETS = "CREATE TABLE file_offsets (session_file TEXT PRIMARY KEY, offset INTEGER NOT NULL, last_modified INTEGER NOT NULL);\n";
const META = "CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);\n";

/** Requests recorded without a price, in each way that matters to the price list. */
function messages(premium: boolean): string {
	const row = (file: string, entry: string, model: string, provider: string, at: number, tokens: number[], cost = 0) =>
		`('${file}', '${entry}', '/work/shop', '${model}', '${provider}', 'x', ${at}, 1000, 100, 'stop', ${tokens.join(", ")}, ${tokens.reduce((a, b) => a + b)}, ${premium ? "0, " : ""}${cost}, 0, 0, 0, ${cost})`;
	return `INSERT INTO messages (session_file, entry_id, folder, model, provider, api, timestamp, duration, ttft, stop_reason,
	input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, total_tokens, ${premium ? "premium_requests, " : ""}cost_input, cost_output, cost_cache_read, cost_cache_write, cost_total) VALUES
${[
	row(`${SHOP}/old.jsonl`, "e1", "gpt-6-sol", "openai-codex", AT, [1000, 500, 200, 0]),
	row(`${SHOP}/old/Helper.jsonl`, "e2", "grok-4.6", "xai-oauth", AT + 1, [1000, 500, 200, 0]),
	row(`${SHOP}/old/__advisor.jsonl`, "e3", "deepseek-v4-pro", "deepseek", AT + 2, [1000, 500, 200, 0]),
	row(`${SHOP}/old/Helper/__advisor.slug.jsonl`, "e4", "gemini-4-argon", "google", 0, [1000, 500, 200, 0]),
	row(`${SHOP}/old.jsonl`, "e5", "gemini-4-argon", "google", AT + 4, [1000, 500, 200, 0]),
	row(`${SHOP}/old.jsonl`, "e6", "model-x", "prov", AT + 5, [100, 40, 60, 0], 0.031),
	row(`${SHOP}/old.jsonl`, "e7", "claude-sonnet-4-6", "anthropic", AT + 6, [100, 40, 60, 10], 0.5),
	row(`${SHOP}/fork.jsonl`, "e7", "claude-sonnet-4-6", "anthropic", AT + 6, [100, 40, 60, 10], 0.5),
	row("/elsewhere/a/b/c.jsonl", "e8", "claude-sonnet-4-6", "anthropic", AT + 7, [0, 0, 0, 0]),
].join(",\n")};
`;
}

const users = (columns: string) => `CREATE TABLE user_messages (
	id INTEGER PRIMARY KEY AUTOINCREMENT, session_file TEXT NOT NULL, entry_id TEXT NOT NULL, folder TEXT NOT NULL,
	timestamp INTEGER NOT NULL, model TEXT, provider TEXT, chars INTEGER NOT NULL, words INTEGER NOT NULL,
	${columns},
	UNIQUE(session_file, entry_id)
);
INSERT INTO user_messages (session_file, entry_id, folder, timestamp, chars, words, ${columns.replaceAll(" INTEGER NOT NULL", "")}) VALUES
('${SHOP}/old.jsonl', 'u1', '/work/shop', ${AT}, 5, 1${", 1".repeat(columns.split(",").length)});
`;

export const WHOLE: Record<string, string> = {
	// Before premium requests, agent types and `meta`.
	"first-release": FIRST_MESSAGES.replace("%PREMIUM%", "") + messages(false) + OFFSETS + `INSERT INTO file_offsets VALUES ('${SHOP}/old.jsonl', 100, ${AT});\n`,
	"caps-words": FIRST_MESSAGES.replace("%PREMIUM%", PREMIUM) + messages(true) + OFFSETS + META + users("caps_words INTEGER NOT NULL, profanity INTEGER NOT NULL, drama_runs INTEGER NOT NULL") + "INSERT INTO meta VALUES ('user_messages_v1', '1770000000000');\n",
	"yelling-sentences":
		FIRST_MESSAGES.replace("%PREMIUM%", PREMIUM) +
		users("yelling_sentences INTEGER NOT NULL, profanity INTEGER NOT NULL, anguish INTEGER NOT NULL, negation INTEGER NOT NULL, repetition INTEGER NOT NULL, blame INTEGER NOT NULL") +
		META +
		"INSERT INTO meta VALUES ('user_messages_v4', 'complete'), ('fork_dedupe_v1', 'complete');\n",
	// Version 19.3: everything but credits.
	"no-credits": FIRST_MESSAGES.replace("%PREMIUM%", PREMIUM) + messages(true) + META,
};

const forget = (...keys: string[]) => `DELETE FROM meta WHERE key IN (${keys.map(key => `'${key}'`).join(", ")});\n`;
const dropColumns = (table: string, columns: string[]) => columns.map(column => `ALTER TABLE ${table} DROP COLUMN ${column};\n`).join("");

export const AGED: Record<string, string> = {
	// Nothing to do: an open changes nothing.
	current: "",
	"spotlight-arms": `ALTER TABLE spotlight_sessions RENAME COLUMN marked_at TO assigned_at;
ALTER TABLE spotlight_sessions ADD COLUMN arm TEXT NOT NULL DEFAULT 'vylv5';
ALTER TABLE spotlight_sessions ADD COLUMN find_ranker TEXT;
ALTER TABLE spotlight_sessions ADD COLUMN source TEXT;
ALTER TABLE spotlight_results ADD COLUMN arm TEXT NOT NULL DEFAULT 'vylv5';
INSERT INTO spotlight_sessions (session_file, folder, assigned_at, arm) VALUES ('/x/plain.jsonl', 'x', 1, 'plain');
INSERT INTO spotlight_results (session_file, tool_call_id, timestamp, tool, arm, in_chars, out_chars, in_tokens, out_tokens, steps, has_details) VALUES ('/x/plain.jsonl', 'c1', ${AT}, 'read', 'plain', 40, 4, 10, 1, '[]', 1);
INSERT INTO meta VALUES ('spotlight_guard_history:7d', '{}');
${forget("spotlight_v6_toggle")}`,
	"spotlight-columns": `${dropColumns("spotlight_results", ["holdout", "plain_chars", "plain_tokens", "capped_tokens", "score_free", "heat", "kept", "gated", "sp_failure_causes", "windows"])}ALTER TABLE spotlight_results ADD COLUMN edit_likely INTEGER;
${dropColumns("spotlight_calls", ["edits", "arg_tokens"])}${forget("spotlight_v3_edits", "spotlight_v4_needs", "spotlight_v5_arg_tokens")}`,
	"no-spotlight-rows": `DELETE FROM spotlight_sessions; DELETE FROM spotlight_results; DELETE FROM spotlight_calls; DELETE FROM spotlight_requests; DELETE FROM spotlight_needs;
UPDATE file_offsets SET last_modified = 1761955200000 WHERE session_file LIKE '%_spfk.jsonl';
${forget("spotlight_v1")}`,
	// A clone was read before its parent by a version that did not know clones.
	"reset-forks": `UPDATE messages SET session_file = '${FORKS}/06_fe-tan.jsonl', cost_input = 0, cost_output = 0, cost_cache_read = 0, cost_cache_write = 0, cost_total = 0 WHERE session_file = '${FORKS}/05_fe.jsonl';
UPDATE user_messages SET session_file = '${FORKS}/06_fe-tan.jsonl', model = NULL, provider = NULL WHERE session_file = '${FORKS}/05_fe.jsonl';
UPDATE tool_calls SET session_file = '${FORKS}/06_fe-tan.jsonl' WHERE session_file = '${FORKS}/05_fe.jsonl';
UPDATE tool_approvals SET session_file = '${FORKS}/06_fe-tan.jsonl' WHERE session_file = '${FORKS}/05_fe.jsonl';
${forget("inherited_prefix_replay_v1")}`,
	"no-prose": `DROP INDEX idx_user_messages_prose_hash;
${dropColumns("user_messages", ["prose", "prose_hash"])}${forget("user_messages_v10")}INSERT INTO meta VALUES ('user_messages_v8', 'complete');
INSERT INTO frustration_verdicts SELECT 'kept', 1, 1, 'assistant', 'test/judge', 1;
`,
	"failed-backfill": "UPDATE meta SET value = '1778589361860' WHERE key = 'user_messages_v10';\n",
	"pending-backfill": "UPDATE meta SET value = 'pending' WHERE key IN ('user_messages_v10', 'tool_calls_v3');\n",
	"old-tool-calls": `UPDATE tool_calls SET tool_name = 'bash command="ls"', is_error = 1;
${forget("tool_calls_v3")}`,
	"unlinked-replies": `UPDATE user_messages SET model = NULL, provider = NULL;
${forget("user_message_links_v2")}`,
	"costs-to-parse-again": `UPDATE messages SET cost_unpriced = 0, cost_total = 0, cost_input = 0, cost_output = 0, premium_requests = 0, service_tier = NULL, cost_no_cache_input = NULL;
${forget("messages_cost_unpriced_v1", "messages_cost_reingest_v1", "premium_requests_priority_v2", "cost_no_cache_input_v1", "catalog_cost_backfill")}`,
	"older-price-list": `UPDATE messages SET cost_total = 0, cost_input = 0, cost_output = 0, cost_cache_read = 0, cost_cache_write = 0;
UPDATE meta SET value = '0.0.0-older' WHERE key = 'catalog_cost_backfill';
`,
	"fork-duplicates": `INSERT INTO messages (session_file, entry_id, folder, model, provider, api, timestamp, stop_reason, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, total_tokens, premium_requests, cost_input, cost_output, cost_cache_read, cost_cache_write, cost_total) SELECT '/copy.jsonl', entry_id, folder, model, provider, api, timestamp, stop_reason, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, total_tokens, premium_requests, cost_input, cost_output, cost_cache_read, cost_cache_write, cost_total FROM messages WHERE id % 3 = 0;
INSERT INTO user_messages (session_file, entry_id, folder, timestamp, chars, words, yelling, profanity, anguish) SELECT '/copy.jsonl', entry_id, folder, timestamp, chars, words, yelling, profanity, anguish FROM user_messages;
${forget("fork_dedupe_v1")}`,
	"no-purpose": `${dropColumns("messages", ["purpose"])}${forget("model_usage_purpose_v1")}`,
	"no-approvals": `DROP TABLE tool_approvals;
DROP TABLE snapcompact_compactions;
${forget("tool_approvals_v1", "snapcompact_compactions_v1")}`,
	"offsets-without-state": `CREATE TABLE old_offsets AS SELECT session_file, offset, last_modified FROM file_offsets ORDER BY rowid;
DROP TABLE file_offsets;
CREATE TABLE file_offsets (session_file TEXT PRIMARY KEY, offset INTEGER NOT NULL, last_modified INTEGER NOT NULL);
INSERT INTO file_offsets SELECT * FROM old_offsets;
DROP TABLE old_offsets;
`,
	"older-rollups": `DROP TABLE message_rollup;
CREATE TABLE message_rollup (bucket INTEGER NOT NULL, model TEXT NOT NULL, requests INTEGER NOT NULL);
UPDATE meta SET value = '3' WHERE key = 'rollup_version';
`,
	"older-triggers": `DROP TRIGGER rollup_dirty_messages_insert;
CREATE TRIGGER rollup_dirty_messages_insert AFTER INSERT ON messages BEGIN INSERT OR IGNORE INTO rollup_dirty (bucket) VALUES (NEW.timestamp); END;
UPDATE meta SET value = '3' WHERE key = 'rollup_triggers_version';
DELETE FROM meta WHERE key = 'tool_agent_rollup_version';
`,
};
