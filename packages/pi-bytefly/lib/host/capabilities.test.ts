import { describe, expect, test } from "bun:test";
import {
	applyHostTheme,
	hostEditorSlot,
	hostPatchSupport,
	hostSettings,
	hostTornDown,
	recordHostPatchSupport,
	unsupportedHostPatches,
} from "./capabilities.ts";

describe("hostSettings", () => {
	test("returns the host's merged settings", () => {
		expect(hostSettings({ getSettings: () => ({ theme: "dark", outputPad: 1 }) })).toEqual({
			theme: "dark",
			outputPad: 1,
		});
	});

	test("reads as empty when the host lacks the method, returns a bad value or throws", () => {
		expect(hostSettings({})).toEqual({});
		expect(hostSettings({ getSettings: () => null as never })).toEqual({});
		expect(
			hostSettings({
				getSettings: () => {
					throw new Error("settings unreadable");
				},
			}),
		).toEqual({});
	});
});

describe("hostTornDown", () => {
	test("acknowledges a live tool list as not torn down", () => {
		expect(hostTornDown({ getAllTools: () => [] })).toBe(false);
	});

	test("reads a throwing tool list as the host's teardown signal", () => {
		expect(
			hostTornDown({
				getAllTools: () => {
					throw new Error("context invalidated");
				},
			}),
		).toBe(true);
	});
});

describe("applyHostTheme", () => {
	test("passes the host's answer through", () => {
		expect(applyHostTheme({ setTheme: () => ({ success: true }) }, "bytefly-warm")).toEqual({ success: true });
	});

	test("is absent on a host without the method and a refusal when it throws", () => {
		expect(applyHostTheme({}, "bytefly-warm")).toBeUndefined();
		expect(
			applyHostTheme(
				{
					setTheme: () => {
						throw new Error("no palette");
					},
				},
				"bytefly-warm",
			),
		).toEqual({ success: false, error: "no palette" });
	});
});

describe("hostEditorSlot", () => {
	test("returns the get/set pair when both exist", () => {
		let current: string | undefined;
		const slot = hostEditorSlot<string>({
			getEditorComponent: () => current,
			setEditorComponent: (next: string | undefined) => {
				current = next;
			},
		});
		expect(slot).toBeDefined();
		slot?.set("factory");
		expect(slot?.get()).toBe("factory");
	});

	test("is absent when either method is missing", () => {
		expect(hostEditorSlot({ getEditorComponent: () => undefined })).toBeUndefined();
		expect(hostEditorSlot({ setEditorComponent: () => undefined })).toBeUndefined();
		expect(hostEditorSlot(null)).toBeUndefined();
	});
});

describe("host patch support record", () => {
	test("records each surface's installation and names only the unsupported ones", () => {
		recordHostPatchSupport("package-updates", true);
		expect(hostPatchSupport()["package-updates"]).toBe(true);
		recordHostPatchSupport("release-notice", false);
		expect(hostPatchSupport()["release-notice"]).toBe(false);
		expect(unsupportedHostPatches()).toContain("release-notice");
		recordHostPatchSupport("release-notice", true);
		expect(unsupportedHostPatches()).not.toContain("release-notice");
	});
});
