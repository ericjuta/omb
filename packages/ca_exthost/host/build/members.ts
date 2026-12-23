/** Reads the public members of an upstream class, so that its proxy offers all of them. */
import * as fs from "node:fs";
import { createRequire } from "node:module";
import type * as Babel from "@babel/parser";

/** How a proxy reaches a member: a getter, a blocking call or a call that returns a promise. */
export type MemberMode = "get" | "callSync" | "call";

export function classMembers(file: string, className: string): Record<string, MemberMode> {
	const { parse } = createRequire(file)("@babel/parser") as typeof Babel;
	const source = fs.readFileSync(file, "utf8");
	const ast = parse(source, { sourceType: "module", plugins: ["typescript", "explicitResourceManagement"] });
	const members: Record<string, MemberMode> = {};
	for (const statement of ast.program.body) {
		const node = (statement.type === "ExportNamedDeclaration" ? statement.declaration : statement) as any;
		if (node?.type !== "ClassDeclaration" || node.id?.name !== className) continue;
		for (const member of node.body.body) {
			if (member.static || member.computed || member.accessibility === "private" || member.accessibility === "protected") continue;
			if (member.key?.type !== "Identifier" || member.kind === "constructor" || member.kind === "set") continue;
			const name: string = member.key.name;
			if (member.type === "ClassProperty" || member.kind === "get") {
				const arrow = member.value?.type === "ArrowFunctionExpression" ? member.value : undefined;
				members[name] = arrow ? (arrow.async ? "call" : "callSync") : "get";
				continue;
			}
			if (member.type !== "ClassMethod" && member.type !== "TSDeclareMethod") continue;
			const returns = member.returnType ? source.slice(member.returnType.start, member.returnType.end) : "";
			members[name] = member.async || /^:\s*Promise\b/.test(returns) ? "call" : "callSync";
		}
	}
	if (Object.keys(members).length === 0) throw new Error(`${file}: no class ${className}`);
	return Object.fromEntries(Object.entries(members).sort(([a], [b]) => (a < b ? -1 : 1)));
}
