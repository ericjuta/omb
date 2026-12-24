// Records what upstream makes of saved selectors, the models of agents, fallback chains and roles.
// `session_tests.blood` replays it. See README.md in this directory for the command.
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);

const scratch = process.env.ORACLE_SCRATCH;
if (!scratch || !os.homedir().startsWith(scratch)) throw new Error("the home directory must be inside ORACLE_SCRATCH");

const src = "@oh-my-pi/pi-coding-agent";
const { setTransports } = await import("@oh-my-pi/pi-utils/logger");
setTransports({ console: false, file: false });
const { Settings } = await import(`${src}/config/settings`);
await import(`${src}/config/all-settings`);
const { ModelRegistry } = await import(`${src}/config/model-registry`);
const { AuthStorage } = await import(`${src}/session/auth-storage`);
const R = await import(`${src}/config/model-resolver`);
const F = await import(`${src}/session/retry-fallback-chains`);
const Roles = await import(`${src}/config/model-roles`);
const { cfgRetryFallbackChains } = await import(`${src}/session/settings`);

const model = (id: string, extra: Record<string, unknown> = {}) => ({ id, ...extra });
const thinking = { reasoning: true, thinking: { mode: "effort", efforts: ["low", "medium", "high"] } };
const host = (models: unknown[], extra: Record<string, unknown> = {}) => ({ baseUrl: "https://models.example/v1", apiKey: "TEST_KEY", api: "openai-completions", models, ...extra });
const file = {
	providers: {
		one: host([model("big", thinking), model("small"), model("odd:max"), model("vendor/x", thinking), model("a@b"), model("rev-4-5", thinking)]),
		two: host([model("x", thinking), model("big", thinking), model("small")]),
		three: host([model("vendor/x"), model("team/x"), model("x")]),
		free: host([model("local")], { apiKey: undefined, auth: "none" }),
		dead: host([model("big", thinking), model("alone")], { apiKey: "!false" }),
		off: host([model("big")]),
	},
};
process.env.OPENROUTER_API_KEY = "test-key";
const providers = ["one", "two", "three", "free", "dead", "off", "openrouter"];

const setups: { roles: Record<string, string>; chains: Record<string, unknown> }[] = [
	{ roles: {}, chains: {} },
	{ roles: { default: "one/big:high", smol: "two/small", task: "one/big:low", judge: "one/big" }, chains: { default: ["two/big:low", "three/x"], smol: [], "one/big:medium": ["two/x"], "one/*": ["three/*", "two/*"], judge: ["one/small", "nope/x", "typesafe/*"] } },
	{ roles: { default: "one/big", vision: "one/big", slow: "dead/big:high" }, chains: { vision: ["two/small"], "one/vendor/*": ["three/team/*", "two/*"], "two/*": ["one/vendor/*"], "one/big:max": ["free/local"], slow: ["one/big", "dead/alone", "two/big"], "one/rev-4.5": ["two/x:auto"] } },
	{ roles: { default: "two/big", mine: "one/small:auto" }, chains: { default: ["nope/a", "one/nope", "one/big@x", 3, "", "nope/*", "one/*", "plain", "one/big", "one/big:high"], mine: "one/big", "": ["one/big"], "nope/x": ["one/big"], "nope/*": [], "/": ["one/big"], image: ["one/big"], "openrouter/openai/gpt-5@azure": ["openrouter/openai/gpt-5"], default2: ["two/big"] } },
];
const selectors = [
	"one/big", "one/big:high", "one/big:medium", "one/big:med", "one/big:low", "one/big:max", "one/big:auto", "one/big:off", "one/big@x", "one/small", "one/odd:max", "one/odd:max:high", "one/vendor/x", "one/vendor/x:low", "one/a@b", "one/a@b:low", "one/rev-4.5", "one/rev-4-5:high",
	"two/x", "two/big", "two/big:low", "two/small", "three/x", "three/team/x", "free/local", "dead/big", "dead/alone", "off/big", "nope/x", "plain", "", " one/big ", "ONE/big", "openrouter/openai/gpt-5", "openrouter/openai/gpt-5@azure", "openrouter/openai/gpt-5@azure:high", "openrouter/openai/gpt-5:high@azure", "openrouter/openai/gpt-5:nitro",
	"web/exa", "typesafe/jev-latest", "@smol", "@task", "@slow:low", "@mine",
];
const shown = (m: any) => (m ? R.formatModelStringWithRouting(m) : null);
const orNull = (v: unknown) => v ?? null;
const lines: string[] = [];
const dir = path.join(scratch, "session-case");
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, "models.yml"), JSON.stringify(file, null, 2));
for (const setup of setups) {
	const settings = Settings.isolated({ modelRoles: setup.roles, "retry.fallbackChains": setup.chains, disabledProviders: ["off"] });
	const auth = await AuthStorage.create(":memory:", { copilotBillingProbe: false });
	const registry = new ModelRegistry(auth, path.join(dir, "models.yml"), { settings, fetch: () => Promise.reject(new Error("no network")) });
	lines.push(JSON.stringify({ file: JSON.stringify(file, null, 2), settings: { modelRoles: setup.roles, "retry.fallbackChains": setup.chains, disabledProviders: ["off"] } }));
	const add = (op: string, args: unknown[], out: unknown) => lines.push(JSON.stringify([op, args, out]));
	const warnings: string[] = [];
	const answer = (run: () => unknown) => {
		try {
			return run();
		} catch (e) {
			return `threw ${(e as Error).name}`;
		}
	};
	add("check", [], answer(() => (F.validateRetryFallbackChains(settings, registry, (w: string) => warnings.push(w)), warnings)));
	const pending: string[] = [];
	add("check", ["nope"], answer(() => (F.validateRetryFallbackChains(settings, registry, (w: string) => pending.push(w), { isDiscoveryPending: (p: string) => p === "nope" }), pending)));
	// What is no list of texts never reaches the session, so only good chains are walked.
	const good = Object.fromEntries(Object.entries(setup.chains).filter(([, c]) => Array.isArray(c)).map(([k, c]) => [k, (c as unknown[]).filter(e => typeof e === "string")])) as Record<string, string[]>;
	const context = { chains: F.expandDefaultRetryFallbackChains(good, Object.keys(settings.getModelRoles())), getModelRole: (r: string) => settings.getModelRole(r), modelLookup: registry };
	const chosen = (s: any) => [s.raw, s.provider, s.id, orNull(s.thinkingLevel)];
	for (const s of selectors) {
		const saved = R.resolveRoutedModelSelector(registry, s);
		add("routed", [s], saved ? [shown(saved.model), orNull(saved.thinkingLevel)] : null);
		const session = R.resolveSessionModelSelector(registry, s);
		add("session", [s], session ? shown(session.model) : null);
		const parsed = F.parseRetryFallbackSelector(s, registry);
		add("parse", [s], parsed ? chosen(parsed) : null);
		const slash = s.trim().indexOf("/");
		const live = slash > 0 ? registry.find(s.trim().slice(0, slash), s.trim().slice(slash + 1).replace(/:(high|low|med|medium|max|auto|off)$/, "")) : undefined;
		for (const [m, hint] of [[undefined, undefined], [live, undefined], [live, "smol"], [undefined, "judge"]] as const) {
			const key = F.resolveRetryFallbackChainKey(context, s, m, hint);
			add("chain", [s, m ? `${m.provider}/${m.id}` : null, orNull(hint)], orNull(key));
		}
		for (const key of ["default", "smol", "vision", "slow", "one/big:medium", "one/*", "one/vendor/*", "two/*", "nope", "mine"])
			for (const walk of [{}, { allowMissingPrimary: true, wrapAround: true }])
				if (context.chains[key] || key === "nope") add("walk", [s, live ? `${live.provider}/${live.id}` : null, key, "wrapAround" in walk], F.findRetryFallbackCandidates(context, key, s, live, walk).map(chosen));
	}
	const agents: [string[], string | undefined, object][] = [];
	for (const list of [["one/big"], ["dead/big"], ["dead/big", "two/x:low"], ["dead/big", "nope/x"], ["nope/x"], ["free/local"], ["off/big", "two/big"], ["@slow"], ["@task"], ["dead/alone", "dead/big"], []])
		for (const parent of [undefined, "two/big:high", "dead/big", "free/local", "one/big"]) {
			agents.push([list, parent, {}]);
			if (list.length < 2) agents.push([list, parent, { allowedProvider: "two" }], [list, parent, { exactOnly: true }]);
		}
	for (const [list, parent, options] of agents) {
		const r = await R.resolveModelOverrideWithAuthFallback(list, parent, registry, settings, "s1", options);
		add("agent", [list, orNull(parent), options], [shown(r.model), orNull(r.thinkingLevel), r.explicitThinkingLevel, r.authFallbackUsed, orNull(r.warning)]);
	}
	const texts = [undefined, "", "@smol", "@advisor", "on", "OFF", "true", "false", "two/x", " , ", "@task,two/x"];
	for (const a of texts) {
		for (const b of [undefined, true, false, "", " two/big ", "@slow", "on"]) {
			add("prewalk", [orNull(a), orNull(b)], orNull(R.resolveAgentPrewalkPattern({ settingsOverride: a, agentPrewalk: b })));
			const advisor = R.resolveAgentAdvisorSelection({ settingsOverride: a, agentAdvisor: b });
			add("advisor", [orNull(a), orNull(b)], advisor ? [orNull(advisor.model)] : null);
		}
		if (a !== undefined) add("advisorRole", [a], R.resolveAgentAdvisorRolePattern(a, settings));
		// One setup with roles is enough for the choice among sources.
		if (setup !== setups[1]) continue;
		for (const b of texts)
			for (const c of [undefined, "@task", "default", "@default", "two/big", "one/big,two/big", "@smol"]) {
				const r = R.resolveAgentModelSelection({ requestModel: a, settingsOverride: b, agentModel: c, settings, activeModelPattern: "one/small", fallbackModelPattern: "two/small" });
				add("select", [orNull(a), orNull(b), orNull(c)], [r.patterns, orNull(r.role)]);
			}
	}
	auth.close();
}
const tags = { smol: { name: "Quick", color: "accent" }, mine: { name: "Mine", color: "nocolour", hidden: true }, judge: { name: "", color: "success" }, bare: { name: "Bare" } };
const tagged = Settings.isolated({ modelTags: tags, modelRoles: { zed: "a/b" }, cycleOrder: ["smol", "extra"] });
lines.push(JSON.stringify({ file: "{}", settings: { modelTags: tags, modelRoles: { zed: "a/b" }, cycleOrder: ["smol", "extra"] } }));
lines.push(JSON.stringify(["roles", [], Roles.getKnownRoleIds(tagged)]));
for (const role of [...Roles.getKnownRoleIds(tagged), "nothing"]) {
	const i = Roles.getRoleInfo(role, tagged);
	lines.push(JSON.stringify(["role", [role], [orNull(i.tag), i.name, orNull(i.color), i.hidden ?? false, i.section]]));
}
fs.rmSync(dir, { recursive: true });
fs.writeFileSync(process.argv[2], `${lines.join("\n")}\n`);
console.error(`${lines.length} lines`);
process.exit(0);
