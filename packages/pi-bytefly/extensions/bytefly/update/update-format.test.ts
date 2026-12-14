/**
 * The words an update is announced with: the marker, the notice, the URLs it carries, the
 * outcome line, and a release's own notice.
 */

import { describe, expect, test } from "bun:test";
import { NOTICE_TYPE } from "@gavin-hu/pi-bytefly/lib/host/notice.ts";
import { GLYPHS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import {
	PI_CHANGELOG_URL,
	PI_UPDATE_COMMAND,
	piReleaseNotice,
	releaseUrl,
	updateMarker,
	updateNotice,
	updateOutcomeText,
} from "./format.ts";
import { NAMES, REPOSITORY } from "../release.ts";
import { packageRoots } from "../../../../../test/helpers/packages.ts";
import { FACET, OTHER, OUR_REPOSITORY, OWN, RELEASE } from "../../../../../test/helpers/fixtures/update.ts";

describe("updateMarker, updateNotice, and releaseUrl", () => {
	test("the marker is the shared up arrow and the version, with no gap", () => {
		expect(updateMarker("0.14.0")).toBe(`${GLYPHS.update}0.14.0`);
	});

	test("the notice is the shared notice type, shown in the transcript", () => {
		const notice = updateNotice([OWN], "0.12.0", "0.14.0");
		expect(notice.customType).toBe(NOTICE_TYPE);
		expect(notice.display).toBe(true);
	});

	test("the notice tells the model the packages, the version arrow, the command, and the release", () => {
		const notice = updateNotice([OWN, OTHER], "0.12.0", "0.14.0");

		expect(notice.content).toContain("2 package updates available");
		expect(notice.content).toContain("@gavin-hu/pi-bytefly");
		expect(notice.content).toContain("example/tool");
		expect(notice.content).toContain("v0.12.0 → v0.14.0");
		expect(notice.content).toContain("pi update --extensions");
		expect(notice.content).toContain(RELEASE);
	});

	test("the notice is informational, not a fault", () => {
		const notice = updateNotice([OWN], "0.12.0", "0.14.0");
		expect(notice.details.source).toBe("bytefly");
		expect(notice.details.title).toBe("1 package update available");
		expect(notice.details.severity).toBe("info");
	});

	test("the notice carries one row per package, the command, and the release", () => {
		const notice = updateNotice([OWN, OTHER], "0.12.0", "0.14.0");

		expect(notice.details.items).toEqual([
			{ label: "@gavin-hu/pi-bytefly", detail: "v0.12.0 → v0.14.0", severity: "info" },
			{ label: "example/tool", detail: "project", severity: "info" },
			{ label: "update", detail: "pi update --extensions" },
			{ label: "release", detail: RELEASE },
		]);
	});

	test("the notice drops the version and release when this package's version is unknown", () => {
		const notice = updateNotice([OWN, OTHER], "0.12.0");

		expect(notice.details.items).toEqual([
			{ label: "@gavin-hu/pi-bytefly", detail: "global", severity: "info" },
			{ label: "example/tool", detail: "project", severity: "info" },
			{ label: "update", detail: "pi update --extensions" },
		]);
	});

	test("releaseUrl points at the tag page for the version", () => {
		expect(releaseUrl("0.14.0")).toBe(RELEASE);
	});
});

describe("the release's identity", () => {
	test("the five names are the tree's five manifests", () => {
		const tree = packageRoots()
			.map((manifest) => manifest.name)
			.sort();

		expect([...NAMES].sort()).toEqual(tree);
	});

	test("the repository is the manifest's URL as Pi's git row spells it", () => {
		expect(REPOSITORY).toBe("github.com/gavin-hu/my-pi-agent");
	});

	test("a facet row carries the arrow, the release, and the marker", () => {
		const notice = updateNotice([FACET], "0.12.0", "0.14.0");

		expect(notice.details.items).toEqual([
			{ label: "@gavin-hu/pi-bytefly-team", detail: "v0.12.0 → v0.14.0", severity: "info" },
			{ label: "update", detail: "pi update --extensions" },
			{ label: "release", detail: RELEASE },
		]);
		expect(notice.content).toContain("@gavin-hu/pi-bytefly-team v0.12.0 → v0.14.0");
	});

	test("this repository's git row carries the arrow, the release, and the marker", () => {
		const notice = updateNotice([OUR_REPOSITORY], "0.12.0", "0.14.0");

		expect(notice.details.items?.[0]).toEqual({
			label: "github.com/gavin-hu/my-pi-agent",
			detail: "v0.12.0 → v0.14.0",
			severity: "info",
		});
		expect(notice.content).toContain(RELEASE);
		expect(
			updateOutcomeText({ kind: "available", updates: [OUR_REPOSITORY], ownLatest: "0.14.0" }, "0.12.0").text,
		).toContain(RELEASE);
	});

	test("another package's row, npm or git, still paints nothing", () => {
		const notice = updateNotice([OTHER], "0.12.0", "0.14.0");

		expect(notice.details.items?.[0]).toEqual({ label: "example/tool", detail: "project", severity: "info" });
		expect(notice.content).not.toContain("releases/tag");
	});
});

describe("updateOutcomeText", () => {
	test("reports a skip when offline", () => {
		expect(updateOutcomeText({ kind: "offline" }, "0.12.0")).toEqual({
			text: "bytefly: the update check was skipped (PI_OFFLINE is set).",
			severity: "info",
		});
	});

	test("reports an unreadable list as a warning", () => {
		const outcome = updateOutcomeText({ kind: "failed" }, "0.12.0");
		expect(outcome.severity).toBe("warning");
		expect(outcome.text).toContain("could not check package updates");
	});

	test("reports an up-to-date session", () => {
		expect(updateOutcomeText({ kind: "current" }, "0.12.0")).toEqual({
			text: "bytefly: up to date — no configured package has an update.",
			severity: "info",
		});
	});

	test("reports an available package list with this package's version and release", () => {
		const outcome = updateOutcomeText({ kind: "available", updates: [OWN, OTHER], ownLatest: "0.14.0" }, "0.12.0");
		expect(outcome.severity).toBe("info");
		expect(outcome.text).toContain("2 package updates available");
		expect(outcome.text).toContain("@gavin-hu/pi-bytefly");
		expect(outcome.text).toContain("example/tool");
		expect(outcome.text).toContain("v0.12.0 → v0.14.0");
		expect(outcome.text).toContain(RELEASE);
	});

	test("reports another package without inventing this package's version", () => {
		const outcome = updateOutcomeText({ kind: "available", updates: [OTHER] }, "0.12.0");
		expect(outcome.text).not.toContain("This package");
		expect(outcome.text).not.toContain(RELEASE);
		expect(outcome.text).toContain("example/tool");
	});
});

describe("piReleaseNotice", () => {
	const PI_CURRENT = "1.3.0";
	const PI_NEXT = "1.4.0";

	test("is the shared notice type, shown in the transcript", () => {
		const notice = piReleaseNotice({ version: PI_NEXT }, PI_CURRENT);

		expect(notice.customType).toBe(NOTICE_TYPE);
		expect(notice.display).toBe(true);
	});

	test("is informational, not a fault", () => {
		const notice = piReleaseNotice({ version: PI_NEXT }, PI_CURRENT);

		expect(notice.details.source).toBe("bytefly");
		expect(notice.details.title).toBe(`pi v${PI_NEXT} is available`);
		expect(notice.details.severity).toBe("info");
	});

	test("carries the version movement, the command, and the changelog", () => {
		const notice = piReleaseNotice({ version: PI_NEXT }, PI_CURRENT);

		expect(notice.details.items).toEqual([
			{ label: "pi", detail: `v${PI_CURRENT} → v${PI_NEXT}` },
			{ label: "update", detail: PI_UPDATE_COMMAND },
			{ label: "changelog", detail: PI_CHANGELOG_URL },
		]);
	});

	test("tells the model both versions, the command, and the changelog", () => {
		const notice = piReleaseNotice({ version: PI_NEXT }, PI_CURRENT);

		expect(notice.content).toContain(`Pi v${PI_NEXT} is available`);
		expect(notice.content).toContain(`v${PI_CURRENT}`);
		expect(notice.content).toContain(PI_UPDATE_COMMAND);
		expect(notice.content).toContain(PI_CHANGELOG_URL);
	});

	test("adds the release's notes as one sanitized row when the API sends them", () => {
		const notice = piReleaseNotice({ version: PI_NEXT, note: "  Faster\n\nstartup  " }, PI_CURRENT);

		expect(notice.details.items?.at(-1)).toEqual({ label: "release notes", detail: "Faster startup" });
		expect(notice.content).toContain("Release notes:");
		expect(notice.content).toContain("startup");
	});

	test("omits the notes row for a release without notes", () => {
		const notice = piReleaseNotice({ version: PI_NEXT, note: "   " }, PI_CURRENT);

		expect(notice.details.items).toHaveLength(3);
		for (const item of notice.details.items ?? []) expect(item.label).not.toBe("release notes");
	});
});
