/**
 * Client identities are upstream's, except Claude Code's, which the bundle does not have: one
 * probe runs as an extension in the bundle and as a script on upstream's own modules (OMB_UPSTREAM_TREE,
 * see run.ts), and both must say the same. Nothing here sends a request.
 */
import { expect, test } from "bun:test";
import * as fs from "node:fs";
import * as path from "node:path";
import { scratchEnv } from "../../build/scratch";
import pin from "../../upstream.json";
import { openSession } from "../session";

const PROBE = `
import * as copilot from "@oh-my-pi/pi-catalog/wire/github-copilot";
import * as copilotHeaders from "@oh-my-pi/pi-ai/providers/github-copilot-headers";
import * as cursor from "@oh-my-pi/pi-catalog/wire/cursor";
import * as cursorProvider from "@oh-my-pi/pi-ai/providers/cursor";
import * as cursorOAuth from "@oh-my-pi/pi-ai/oauth/cursor";
import * as devin from "@oh-my-pi/pi-catalog/wire/devin";
import * as devinProvider from "@oh-my-pi/pi-ai/providers/devin";
import * as kiro from "@oh-my-pi/pi-catalog/wire/kiro-cli";
import * as cline from "@oh-my-pi/pi-catalog/wire/cline-pass";
import * as codex from "@oh-my-pi/pi-catalog/wire/codex";
import * as codexVersion from "@oh-my-pi/pi-catalog/wire/codex-version";
import * as codexAttestation from "@oh-my-pi/pi-ai/providers/openai-codex-attestation";
import * as codexProvider from "@oh-my-pi/pi-ai/providers/openai-codex-responses";
import * as kimi from "@oh-my-pi/pi-ai/oauth/kimi";
import * as xai from "@oh-my-pi/pi-ai/oauth/xai-oauth";
import * as gitlab from "@oh-my-pi/pi-ai/providers/gitlab-duo-workflow";
import * as antigravity from "@oh-my-pi/pi-ai/providers/antigravity-cli/credentials";
import * as google from "@oh-my-pi/pi-ai/oauth/google-ai-ultra";
import * as openai from "@oh-my-pi/pi-ai/providers/openai-shared";
import * as openrouter from "@oh-my-pi/pi-ai/utils/openrouter-headers";
import * as anthropic from "@oh-my-pi/pi-ai/providers/anthropic";
import * as cache from "@oh-my-pi/pi-catalog/provider-models/cache-provider-id";

const jwt = claims => ["e30", Buffer.from(JSON.stringify(claims)).toString("base64url"), "s"].join(".");

export async function probe() {
	crypto.randomUUID = () => "00000000-0000-4000-8000-000000000000";
	const constants = module => Object.fromEntries(Object.entries(module).filter(([, value]) => typeof value !== "function"));
	const attempt = { attempt: 1, maxAttempts: 3 };
	const token = jwt({ "https://api.openai.com/auth": { chatgpt_account_id: "acc", chatgpt_data_residency: "eu" } });

	const sent = [];
	const denying = async (url, { headers }) => {
		sent.push([url, Object.fromEntries(new Headers(headers))]);
		return new Response("{}", { status: sent.length === 1 ? 403 : 200 });
	};
	const dynamic = copilotHeaders.buildCopilotDynamicHeaders({ messages: [{ role: "user", content: "hi" }], hasImages: true });
	const key = copilotHeaders.getCopilotIntegrationCacheKey("tok", "https://api.githubcopilot.com");
	const retried = await copilotHeaders.wrapFetchForCopilotFallback(denying, true, undefined, key)("https://example.test/", { headers: dynamic.headers });

	codexProvider.setCodexAttestationProvider(async () => "attested");
	const codexHeaders = {};
	codex.applyCodexRequestHeaders(codexHeaders, {
		accessToken: token,
		attestation: await codexAttestation.getCodexAttestationHeader("acc"),
		sessionId: "s",
		routing: { model: "m", serviceTier: "priority" },
		responsesLite: true,
	});
	return {
		constants: [copilot, cursor, devin, kiro, cline, codex].map(constants),
		copilot: [copilot.mergeCopilotApiHeaders({ "user-agent": "x", "X-Own": "1" }), dynamic, sent, retried.status, copilotHeaders.getCachedCopilotIntegrationId(key)],
		cursor: [
			cursor.cursorClientHeaders("k"),
			cursorProvider.CURSOR_CLIENT_VERSION,
			cursorProvider.CURSOR_API_URL,
			cursorProvider.buildCursorAllowedToolsHeader([], [], false) ?? null,
			cursorOAuth.cursorSessionHeaders("u", "t"),
			Object.fromEntries(new Headers(cursorOAuth.cursorConnectRequest("t").headers)),
		],
		devin: [devin.devinCliMetadata("a.b.c", "jwt"), devin.devinDiscoveryMetadata("k"), devinProvider.DEVIN_API_URL],
		kiro: [
			...["GenerateAssistantResponse", "ListAvailableModels", "ListAvailableProfiles", "GetUsageLimits"].map(operation => kiro.kiroCliServiceHeaders(operation, "ksk_t", attempt)),
			kiro.kiroCliOidcHeaders(attempt),
		],
		kimi: kimi.getKimiCommonHeaders(),
		cline: cline.clinePassClientHeaders("task"),
		codex: [
			codexHeaders,
			codexVersion.getCodexClientVersion(),
			codexProvider.createOpenAICodexCompatibilityMetadata({ sessionId: "s", requestKind: "turn", startNewTurn: true, turnStartedAtUnixMs: 1, includeInstallationHeader: true }),
			codexProvider.createOpenAICodexCompactionRequestContext({ context: undefined, implementation: "responses" }) ?? null,
		],
		xai: xai.getXAICliBillingHeaders({ accessToken: "t" }),
		gitlab: [
			Object.entries(gitlab).filter(([name]) => name.startsWith("GITLAB_DUO_WORKFLOW_")).sort(),
			gitlab.buildGitLabDuoWorkflowWebSocketHeaders({ token: "t", rootNamespaceId: "1" }),
		],
		clientIds: [antigravity.AGY_OAUTH_CLIENT_ID, google.GOOGLE_TOKEN_URL, google.PER_USER_QUOTA_SCOPE],
		openai: openai.withStainlessTimeout({ a: "b" }, 5000),
		openrouter: openrouter.getOpenRouterHeaders(),
		copilotAnthropic: anthropic.buildGitHubCopilotAnthropicHeaders({
			model: { provider: "github-copilot", headers: copilot.COPILOT_API_HEADERS }, apiKey: "t", stream: true, sessionId: "s", dynamicHeaders: dynamic.headers,
		}),
		exports: Object.fromEntries(Object.entries({ copilot, copilotHeaders, cursor, devin, kiro, cline, codex, codexVersion, codexAttestation, kimi, cache }).map(([name, module]) => [name, Object.keys(module).sort()])),
	};
}
`;

const tree = process.env.OMB_UPSTREAM_TREE;
test.skipIf(!tree)(`the bundle's client identities are upstream's own${tree ? "" : ": OMB_UPSTREAM_TREE is not set, use test/upstream/run.ts"}`, async () => {
	await using host = await openSession({
		files: {
			"probe.ts": PROBE,
			"ext.ts": `import { probe } from "./probe"; export default pi => pi.registerCommand("go", { handler: async () => pi.appendEntry("e", JSON.stringify(await probe())) });`,
		},
		extensions: ["ext.ts"],
	});
	expect(host.opened.errors).toEqual([]);
	// A fresh record, so that neither side asks npm for a newer version.
	const home = path.join(host.omb.dir, "home");
	const agentDir = path.join(home, ".omp/agent");
	fs.mkdirSync(agentDir, { recursive: true });
	fs.writeFileSync(path.join(agentDir, "codex-client-version.json"), JSON.stringify({ version: "999.1.2", checkedAt: Date.now() }));

	await host.omb.request("command.run", { session: host.id, name: "go", args: "" });
	const said = JSON.parse(host.omb.notes.find(n => n.method === "session.appendEntry")!.params.data);

	const script = path.join(tree!, "packages/coding-agent/.omb-identity-probe.ts");
	fs.writeFileSync(script, `${PROBE}\nconsole.log(JSON.stringify(await probe()));\n`);
	try {
		const { stdout, stderr, exitCode } = Bun.spawnSync([process.execPath, script], { cwd: host.project, env: scratchEnv(home), stdout: "pipe", stderr: "pipe" });
		expect(exitCode, stderr.toString()).toBe(0);
		// The bundle names omb's own copy of the version, which may be behind the pinned sources.
		expect(said).toEqual(JSON.parse(stdout.toString().replaceAll(pin.version, pin.identity)));
	} finally {
		fs.rmSync(script, { force: true });
	}
	expect(said.openrouter["User-Agent"]).toMatch(/^omp\/19\.8\.11/);
	expect(said.xai["X-XAI-Token-Auth"]).toBe("xai-grok-cli");
	expect(said.codex[1]).toBe("999.1.2");
	expect(said.copilot[2].map(([, headers]: [string, Record<string, string>]) => headers["copilot-integration-id"])).toEqual(["copilot-chat", "copilot-developer-cli"]);
}, 300_000);
