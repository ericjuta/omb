import * as real from "../real/from-json-schema"; import { root } from "./core";
export * from "../real/index";
export { type, scope, match } from "./type";
export const fromJsonSchema: any = root(real.fromJsonSchema, -4);
