import { describe, expect, test } from "bun:test";
import { kitModuleSource, kitRoutes, PAGE_KIT_MODULES } from "./kit.ts";

describe("the page kit module table", () => {
	test("answers every common module under the mount-relative prefix", () => {
		const routes = kitRoutes("/kit/");
		for (const name of Object.keys(PAGE_KIT_MODULES)) {
			expect(kitModuleSource(routes, `/kit/${name}`)).toBe(PAGE_KIT_MODULES[name]);
		}
		expect(kitModuleSource(routes, "/kit/missing.js")).toBeUndefined();
		expect(kitModuleSource(routes, "/kit/__proto__")).toBeUndefined();
	});

	test("accepts a page's own modules beside the shared ones without losing them", () => {
		const routes = kitRoutes("/kit", { "page.js": "export const page = 1;" });
		expect(routes).toEqual({ "/kit/page.js": "export const page = 1;" });
	});

	test("exports parseable JavaScript modules without transpiled namespace references", () => {
		for (const source of [...Object.values(PAGE_KIT_MODULES), ...Object.values(kitRoutes("/kit/"))]) {
			expect(source).not.toMatch(/(?:^|[^\w$.])_[A-Za-z$][\w$]*\.[A-Za-z$][\w$]*/m);
			const body = source.replace(/^import [^\n]+\n/gm, "").replace(/^export /gm, "");
			expect(() => new Function(body)).not.toThrow();
		}
	});
});
