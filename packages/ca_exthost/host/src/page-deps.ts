/** Entry of dist/page-deps.js: what only the page driver needs, kept out of every other start. */
export * as core from "puppeteer-core";
export * as cssQueryHandler from "puppeteer-core/internal/common/CSSQueryHandler.js";
export * as queryHandler from "puppeteer-core/internal/common/GetQueryHandler.js";
export * as functionUtil from "puppeteer-core/internal/util/Function.js";
export * as revisions from "puppeteer-core/internal/revisions.js";
export { default as axe } from "axe-core/axe.min.js" with { type: "text" };
