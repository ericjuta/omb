/** Modules the build generates (build/plugins.ts). */
declare module "omb-native-functions" {
	const surface: { sync: string[]; async: string[]; classes: Record<string, Record<string, string[]>> };
	export default surface;
}
declare module "omb-live-members" {
	const members: Record<string, Record<string, "get" | "call" | "callSync">>;
	export default members;
}
declare module "omb-build" {
	const build: { upstream: string; assets: Record<string, string> };
	export default build;
}
