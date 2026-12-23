import * as real from "../real/zod"; import { root } from "./core";
export * from "../real/zod";
export const z: any = root(real.z, -6);
export const object: any = z.object, string: any = z.string;
