/** Calls of its own for the recording `schemas`: random schemas with every keyword, and random values for them. */
import "./offline_only";
import { test } from "bun:test";
import { adaptSchemaForStrict } from "../src/utils/schema/adapt";
import { dereferenceJsonSchema } from "../src/utils/schema/dereference";
import { upgradeJsonSchemaTo202012 } from "../src/utils/schema/draft";
import { mergePropertySchemas } from "../src/utils/schema/equality";
import { schemaDefinesProperty, validateJsonSchemaValue } from "../src/utils/schema/json-schema-validator";
import { isValidJsonSchema } from "../src/utils/schema/meta-validator";
import * as normalize from "../src/utils/schema/normalize";
import { spillToDescription } from "../src/utils/schema/spill";
import { findStrictToolSchemaViolation } from "../src/utils/schema/strict-tool-validation";
import { jsonSchemaToTypeScript } from "../src/utils/schema/typescript";
import { flattenExclusiveRequiredRootUnion, stripSchemaDescriptions, toolWireSchema } from "../src/utils/schema/wire";
import { validateToolArguments } from "../src/utils/validation";
import { one, pick } from "./random";

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
const NAMES = ["path", "paths", "description", "properties", "type", "0", "op", "limit", "some key", "oldText"];
const TYPES = ["string", "number", "integer", "boolean", "object", "array", "null"];
const TEXTS = ["a", "x /** note */", "read", "", "a*/b\nc", "é𝄞", "12", "true", '["a","b"]', '{"path":"a"}', "[1, 2]", " 3 ", "null", "yes"];

function value(depth: number): Json {
	switch (pick(depth > 2 ? 5 : 8)) {
		case 0: return null;
		case 1: return pick(2) === 0;
		case 2: return one([0, 1, 2, -3, 1.5, 100]);
		case 3:
		case 4: return one(TEXTS);
		case 5: return Array.from({ length: pick(4) }, () => value(depth + 1));
		default: return Object.fromEntries(Array.from({ length: pick(4) }, () => [one(NAMES), value(depth + 1)]));
	}
}

const REFS = ["#/$defs/A", "#/definitions/A", "#/$defs/B", "#/$defs/missing", "#/definitions/B", "http://x/y", "#/properties/path"];

/** The value of one keyword. */
function keyword(key: string, depth: number): Json {
	const inner = (): Json => schema(depth + 1);
	const list = (): Json => Array.from({ length: 1 + pick(3) }, inner);
	const map = (): Json => Object.fromEntries(Array.from({ length: pick(4) }, () => [one(NAMES), inner()]));
	switch (key) {
		case "type": return pick(5) === 0 ? [one(TYPES), one(TYPES)] : one(TYPES);
		case "properties":
		case "dependentSchemas": return map();
		case "patternProperties": return Object.fromEntries([[one(["^x", "^(?!a)", "[[]", "p.*", "("]), inner()]]);
		case "required": return Array.from({ length: pick(3) }, () => one(NAMES));
		case "enum": return pick(4) === 0 ? [value(2), value(2)] : one<Json>([["a", "b"], [1, 2], ["a", null], [], [true]]);
		case "const":
		case "default": return value(2);
		case "examples": return [value(2)];
		case "anyOf":
		case "oneOf":
		case "allOf": return pick(4) === 0 ? [{ const: "a" }, { const: one<Json>(["b", 1, null]) }] : pick(4) === 0 ? [inner(), { type: "null" }] : list();
		case "prefixItems": return list();
		case "items": return pick(6) === 0 ? list() : inner();
		case "additionalProperties": return one<Json>([true, false, inner()]);
		case "dependencies": return { path: one<Json>([["op"], inner()]) };
		case "dependentRequired": return { path: ["op"] };
		case "minimum":
		case "maximum":
		case "minLength":
		case "maxLength":
		case "minItems":
		case "maxItems":
		case "minProperties":
		case "maxProperties":
		case "minContains":
		case "maxContains": return pick(5);
		case "exclusiveMinimum":
		case "exclusiveMaximum": return one<Json>([true, 2]);
		case "multipleOf": return one([2, 0.1, 0]);
		case "pattern": return one(["^a", "(?<!b)c", "^[^[\\]]*$", "\\d+", "("]);
		case "format": return one<Json>(["uri", "date", 3]);
		case "$ref": return one(REFS);
		case "$schema": return one(["http://json-schema.org/draft-07/schema#", "https://json-schema.org/draft/2020-12/schema"]);
		case "description": return one(["d", "What it is.\nMore.", "x (default: 1)", ""]);
		case "title": return "T";
		case "nullable":
		case "uniqueItems":
		case "deprecated":
		case "readOnly": return pick(3) !== 0;
		default: return inner();
	}
}

const KEYS = [
	"type", "type", "type", "type", "type", "properties", "properties", "properties", "required", "enum", "const", "default", "examples", "anyOf", "oneOf", "allOf", "prefixItems", "items", "items", "additionalProperties",
	"dependentSchemas", "patternProperties", "dependencies", "dependentRequired", "minimum", "maximum", "minLength", "maxLength", "minItems", "maxItems", "minProperties", "maxProperties", "minContains", "maxContains",
	"exclusiveMinimum", "exclusiveMaximum", "multipleOf", "pattern", "format", "$ref", "$schema", "description", "description", "title", "nullable", "uniqueItems", "deprecated", "readOnly", "not", "if", "then", "else",
	"contains", "propertyNames", "additionalItems", "unevaluatedProperties", "unevaluatedItems", "contentSchema",
];

function schema(depth: number): Json {
	if (depth > 3 || pick(12) === 0) return one<Json>([true, false, {}, { type: "string" }, { type: "integer" }, { type: "null" }]);
	const out: { [key: string]: Json } = {};
	for (let n = 1 + pick(depth === 0 ? 5 : 4); n > 0; n--) {
		const key = one(KEYS);
		out[key] = keyword(key, depth);
	}
	return out;
}

/** A plausible tool: an object with properties. */
function root(): { [key: string]: Json } {
	const out: { [key: string]: Json } = { type: "object", properties: keyword("properties", 0) };
	if (pick(2) === 0) out.required = Object.keys(out.properties as object).filter(() => pick(2) === 0);
	for (let n = pick(3); n > 0; n--) {
		const key = one(KEYS.filter(k => k !== "type" && k !== "properties"));
		out[key] = keyword(key, 0);
	}
	if (pick(3) === 0) out.$defs = { A: schema(1), B: { type: "object", properties: { path: { $ref: "#/$defs/B", description: "d" }, op: schema(2) } } };
	if (pick(8) === 0) out.definitions = { A: schema(1), B: schema(1) };
	return out;
}

/** Arguments that nearly fit. */
function argumentsFor(node: Json, depth = 0): Json {
	if (depth > 4 || pick(6) === 0 || node === null || typeof node !== "object" || Array.isArray(node)) return value(depth);
	const kind = Array.isArray(node.type) ? one(node.type) : node.type;
	if (kind === "object" && typeof node.properties === "object" && node.properties) {
		const made = Object.fromEntries(Object.entries(node.properties).filter(() => pick(4) !== 0).map(([key, part]) => [key, argumentsFor(part, depth + 1)]));
		return pick(8) === 0 ? JSON.stringify(made) : made;
	}
	if (kind === "array") {
		const made = Array.from({ length: pick(3) }, () => argumentsFor((node.items as Json) ?? true, depth + 1));
		return pick(5) === 0 ? JSON.stringify(made) : made;
	}
	if (kind === "string") return one<Json>(["a", "a", "b", 5, true, null]);
	if (kind === "number" || kind === "integer") return one<Json>([1, 2, "3", "4.5", 1.5, true]);
	if (kind === "boolean") return one<Json>([true, "false", "yes", 1, 2]);
	return value(depth);
}

const copy = <T>(json: T): T => structuredClone(json);
const quietly = (run: () => unknown): void => {
	try {
		run();
	} catch {
		// The recorder has it.
	}
};

test("schemas", () => {
	for (let i = 0; i < Number(process.env.RECORD_COUNT ?? 4000); i++) {
		const made = (i % 3 === 0 ? schema(0) : root()) as never;
		const each: ((s: never) => unknown)[] = [
			upgradeJsonSchemaTo202012, dereferenceJsonSchema, normalize.normalizeSchemaForGoogle, normalize.normalizeSchemaForMCP, normalize.normalizeSchemaForMoonshot,
			normalize.sanitizeSchemaForOllama, normalize.sanitizeSchemaForGrammar, normalize.sanitizeSchemaForOpenAIResponses, normalize.tryEnforceStrictSchema, isValidJsonSchema,
			findStrictToolSchemaViolation, jsonSchemaToTypeScript, s => normalize.sanitizeSchemaForOpenAIResponses(s, { repairArrayItems: true }),
			s => findStrictToolSchemaViolation(s, "#", { rejectRootObjectUnion: true }), s => jsonSchemaToTypeScript(s, { style: "harmony" }), s => jsonSchemaToTypeScript(s, { comments: false }),
			s => toolWireSchema({ name: "t", description: "", parameters: s }), s => adaptSchemaForStrict(s, false),
		];
		for (const run of each) quietly(() => run(copy(made)));
		if (typeof made === "object") {
			quietly(() => normalize.sanitizeSchemaForCursor(copy(made)));
			quietly(() => stripSchemaDescriptions(copy(made)));
			quietly(() => flattenExclusiveRequiredRootUnion(copy(made)));
			quietly(() => spillToDescription(copy(made), [["pattern", "a"], ["default", { a: 1 }]], one(["spill", "paren"])));
			quietly(() => normalize.sanitizeSchemaForStrictMode(copy(made)));
			quietly(() => normalize.enforceStrictSchema(copy(made)));
		}
		quietly(() => mergePropertySchemas(schema(2), schema(2)));
		for (const name of ["path", "op", "nothing"]) quietly(() => schemaDefinesProperty(copy(made), name));
		for (let n = 0; n < 3; n++) {
			const args = argumentsFor(made);
			quietly(() => validateJsonSchemaValue(copy(made), copy(args)));
			if (typeof args === "object" && args && !Array.isArray(args)) {
				quietly(() => validateToolArguments({ name: "t", description: "", parameters: copy(made) }, { type: "toolCall", id: "c", name: "t", arguments: copy(args) }));
			}
		}
	}
}, 600_000);
