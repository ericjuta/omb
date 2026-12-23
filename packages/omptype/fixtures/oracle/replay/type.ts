import * as real from "../real/type"; import { root } from "./core";
export * from "../real/type";
export const type: any = root(real.type, -1);
export const scope: any = root(real.scope, -2);
export const match: any = root(real.match, -3);
export const declare: any = real.declare;
