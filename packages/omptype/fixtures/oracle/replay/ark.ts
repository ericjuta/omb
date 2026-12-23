export * from "../real/ark";
export { type, scope, match, fromJsonSchema } from "./index";
import { type } from "./type";
export const declare = () => ({ type: (d: any) => type(d) });
