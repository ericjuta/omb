/** What an extension registered, as data for omb. */
import { toolWireSchema } from "@oh-my-pi/pi-ai/utils/schema/wire";
import { RegisteredToolAdapter } from "@oh-my-pi/pi-coding-agent/extensibility/extensions/wrapper";
import type { ExtensionRunner } from "@oh-my-pi/pi-coding-agent/extensibility/extensions/runner";
import type { Extension, RegisteredTool } from "@oh-my-pi/pi-coding-agent/extensibility/extensions/types";

const TOOL_DATA = [
	"hidden",
	"defaultInactive",
	"deferrable",
	"readsSkillUris",
	"strict",
	"mcpServerName",
	"mcpToolName",
	"mcpReadOnlyHint",
	"legacyName",
	"sourcePath",
] as const;

export function describeTool(tool: RegisteredTool, runner: ExtensionRunner): object {
	const { definition } = tool;
	const adapter = new RegisteredToolAdapter(tool, runner);
	const data: Record<string, unknown> = {
		name: definition.name,
		label: definition.label,
		description: adapter.description,
		parameters: toolWireSchema(definition as never),
		loadMode: adapter.loadMode,
		sourceInfo: tool.sourceInfo,
		// A function decides per call; `tool.approval` asks it.
		approval: typeof definition.approval === "function" ? { dynamic: true } : definition.approval,
		approvalCacheTargets: typeof definition.approvalCacheTargets === "function",
		shellEnv: typeof definition.shellEnv === "function",
		onSession: typeof definition.onSession === "function",
		renderCall: typeof definition.renderCall === "function",
		renderResult: typeof definition.renderResult === "function",
	};
	for (const name of TOOL_DATA) if (definition[name] !== undefined) data[name] = definition[name];
	return data;
}

export function describeExtension(extension: Extension, runner: ExtensionRunner): object {
	return {
		path: extension.path,
		resolvedPath: extension.resolvedPath,
		label: extension.label,
		active: runner.isExtensionActive(extension.path),
		events: Array.from(extension.handlers).flatMap(([event, handlers]) => (handlers.length > 0 ? [event] : [])),
		tools: Array.from(extension.tools.values(), tool => describeTool(tool, runner)),
		commands: Array.from(extension.commands.values(), command => ({
			name: command.name,
			description: command.description,
			completions: typeof command.getArgumentCompletions === "function",
		})),
		flags: Array.from(extension.flags.values(), ({ name, description, type, default: value }) => ({
			name,
			description,
			type,
			default: value,
		})),
		shortcuts: Array.from(extension.shortcuts.values(), ({ shortcut, description }) => ({ shortcut, description })),
		messageRenderers: Array.from(extension.messageRenderers.keys()),
		thinkingRenderers: extension.assistantThinkingRenderers.length,
		textRenderers: extension.assistantTextRenderers.length,
		transcriptPresenters: extension.transcriptPresenters.length,
		linkSchemes: [...extension.linkSchemes],
		composerShapes: Array.from(extension.composerShapes.values(), shape => ({
			id: shape.id,
			label: (shape as { label?: string }).label,
		})),
		todoBackends: Array.from(extension.todoBackends?.values() ?? [], backend => ({
			id: backend.id,
			label: backend.label,
			description: backend.description,
			apply: typeof backend.apply === "function",
		})),
		writeFallbacks: extension.fileWriteFallbackHandlers.length,
		deleteFallbacks: extension.fileDeleteFallbackHandlers.length,
		registersProviders: extension.registersProviders === true,
	};
}

/** Runs `changed` whenever the extension registers something after it was bound. */
export function watchExtension(extension: Extension, changed: () => void): void {
	const lists = [
		"assistantThinkingRenderers",
		"assistantTextRenderers",
		"transcriptPresenters",
		"linkSchemes",
		"fileWriteFallbackHandlers",
		"fileDeleteFallbackHandlers",
	] as const;
	for (const map of [
		extension.handlers,
		extension.tools,
		extension.commands,
		extension.flags,
		extension.shortcuts,
		extension.messageRenderers,
		extension.composerShapes,
	] as Array<Map<unknown, unknown>>) {
		for (const method of ["set", "delete"] as const) {
			const original = map[method].bind(map) as (...args: unknown[]) => unknown;
			Object.defineProperty(map, method, {
				value: (...args: unknown[]) => {
					const result = original(...args);
					changed();
					return result === undefined || typeof result === "boolean" ? result : map;
				},
				configurable: true,
			});
		}
	}
	for (const name of lists) {
		const list = extension[name] as unknown[];
		for (const method of ["push", "splice"] as const) {
			const original = (Array.prototype[method] as (...args: unknown[]) => unknown).bind(list);
			Object.defineProperty(list, method, {
				value: (...args: unknown[]) => {
					const result = original(...args);
					changed();
					return result;
				},
				configurable: true,
			});
		}
	}
}
