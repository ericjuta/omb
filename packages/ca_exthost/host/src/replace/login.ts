/**
 * Logins and token refreshes of built-in providers, which omb does. A provider's definition keeps
 * its shape, so that `getOAuthProviders()` still tells which ones have a login.
 */
import type { CompiledAuthProvider } from "@oh-my-pi/pi-catalog/compat/types";

export class LoginInOmbError extends Error {
	constructor(what: string) {
		super(`${what} runs in omb, not in its extension host. Use ctx.modelRegistry.authStorage instead.`);
		this.name = "LoginInOmbError";
	}
}

const refuse = (what: string) => async (): Promise<never> => {
	throw new LoginInOmbError(what);
};

export const createApiKeyLogin = (_rule: unknown, name: string) => refuse(`The login of ${name}`);
export const createDeviceCodeLogin = (_rule: unknown, id: string) => refuse(`The login of ${id}`);
export const createOAuthCodeLogin = (_rule: unknown, { name }: CompiledAuthProvider) => refuse(`The login of ${name}`);
export const createRefresh = ({ name, refresh }: CompiledAuthProvider) =>
	!refresh || refresh.kind === "none" ? undefined : refuse(`The token refresh of ${name}`);

export const loadLoginHook = async (hook: string) => refuse(`The login "${hook}"`);
export const loadSignOutHook = async (hook: string) => refuse(`The sign-out "${hook}"`);
