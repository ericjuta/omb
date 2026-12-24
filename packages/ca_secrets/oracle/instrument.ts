/** Puts the recorder into a copy of upstream's package in a scratch directory. Never run it on a checkout. */
import * as fs from "node:fs";
import * as path from "node:path";

export function instrument(scratch: string): void {
	const src = path.join(scratch, "node_modules/@oh-my-pi/pi-coding-agent/src/secrets");
	if (!fs.realpathSync(src).startsWith(`${fs.realpathSync(scratch)}/`)) throw new Error("the package must lie in the scratch directory");
	const recorder = path.join(scratch, "recorder.ts");
	const edit = (file: string, change: (text: string) => string): void => {
		const full = path.join(src, file);
		const original = `${full}.orig`;
		if (!fs.existsSync(original)) fs.copyFileSync(full, original);
		const before = fs.readFileSync(original, "utf8");
		const after = change(before);
		if (after === before) throw new Error(`nothing to change in ${file}`);
		fs.rmSync(full);
		fs.writeFileSync(full, after);
	};
	const swap = (text: string, from: string, to: string): string => {
		if (!text.includes(from)) throw new Error(`not found: ${from}`);
		return text.replaceAll(from, () => to);
	};
	edit("obfuscator.ts", text =>
		`import { watched as __watched } from "${recorder}";\n${swap(text, "export class SecretObfuscator {", "class RealSecretObfuscator {")}
export type SecretObfuscator = RealSecretObfuscator;
export const SecretObfuscator: typeof RealSecretObfuscator = __watched(RealSecretObfuscator);
`);
	const wrap = (text: string, names: string[]): string => {
		let out = text;
		for (const name of names) out = swap(out, `export function ${name}(`, `function real_${name}(`);
		return `import { watchedFunction as __wf } from "${recorder}";\n${out}\n${names.map(n => `export const ${n}: typeof real_${n} = __wf("${n}", real_${n});`).join("\n")}\n`;
	};
	edit("message-transform.ts", text => wrap(text, ["deobfuscateToolArguments", "obfuscateToolArguments", "obfuscateToolResult", "obfuscateMessages"]));
	edit("provider-stream.ts", text => {
		let out = wrap(text, ["maskAssistantMessage"]);
		out = swap(out, "projector.push(event);", "__ss(projector, event, () => projector.push(event));");
		out = swap(out, "projector.finish(event.message)", "__ss(projector, event.message, () => projector.finish(event.message))");
		out = swap(out, "projector.finish(event.error)", "__ss(projector, event.error, () => projector.finish(event.error))");
		out = swap(out, "this.out.push(", "__push(this, ");
		return `import { streamStep as __ss, sent as __sent, usePartialReader as __upr } from "${recorder}";
import { getStreamingPartialJson as __gsp } from "@oh-my-pi/pi-ai/utils/block-symbols";
__upr(__gsp as never);
const __push = (projector: any, event: any): void => { __sent(projector, event); projector.out.push(event); };
${out}`;
	});
}
