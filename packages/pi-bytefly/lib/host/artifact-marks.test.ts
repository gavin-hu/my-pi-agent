/**
 * The held-artifact marks file: one neutral dotfile per store, tolerant on read and atomic on write.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	ARTIFACT_HELD_MARKS_FILE,
	artifactMarksPath,
	readArtifactHeldMarks,
	writeArtifactHeldMarks,
} from "./artifact-marks.ts";

describe("artifact held marks", () => {
	let dir = "";
	beforeEach(() => {
		dir = mkdtempSync(join(tmpdir(), "pi-artifact-marks-"));
	});
	afterEach(() => {
		rmSync(dir, { recursive: true, force: true });
	});

	test("reads no marks from a missing or malformed document", async () => {
		expect(await readArtifactHeldMarks(dir, "plan")).toEqual(new Set());
		writeFileSync(artifactMarksPath(dir), "{not json", "utf-8");
		expect(await readArtifactHeldMarks(dir, "plan")).toEqual(new Set());
		writeFileSync(artifactMarksPath(dir), JSON.stringify({ v: 2, held: { plan: ["a.md"] } }), "utf-8");
		expect(await readArtifactHeldMarks(dir, "plan")).toEqual(new Set());
	});

	test("writes one kind's names sorted and deduplicated, preserving other kinds", async () => {
		await writeArtifactHeldMarks(dir, "plan", ["b.md", "a.md", "a.md", ""]);
		await writeArtifactHeldMarks(dir, "other", ["x"]);
		expect(artifactMarksPath(dir).endsWith(ARTIFACT_HELD_MARKS_FILE)).toBe(true);
		expect(await readArtifactHeldMarks(dir, "plan")).toEqual(new Set(["a.md", "b.md"]));
		expect(await readArtifactHeldMarks(dir, "other")).toEqual(new Set(["x"]));
		const document = JSON.parse(readFileSync(artifactMarksPath(dir), "utf-8"));
		expect(document).toEqual({ v: 1, held: { plan: ["a.md", "b.md"], other: ["x"] } });
	});

	test("an empty list clears that kind while keeping the document and other kinds", async () => {
		await writeArtifactHeldMarks(dir, "plan", ["a.md"]);
		await writeArtifactHeldMarks(dir, "other", ["x"]);
		await writeArtifactHeldMarks(dir, "plan", []);
		expect(await readArtifactHeldMarks(dir, "plan")).toEqual(new Set());
		expect(await readArtifactHeldMarks(dir, "other")).toEqual(new Set(["x"]));
	});

	test("keeps both kinds when two writes race on one store", async () => {
		await Promise.all([writeArtifactHeldMarks(dir, "plan", ["a.md"]), writeArtifactHeldMarks(dir, "other", ["x"])]);
		expect(await readArtifactHeldMarks(dir, "plan")).toEqual(new Set(["a.md"]));
		expect(await readArtifactHeldMarks(dir, "other")).toEqual(new Set(["x"]));
	});
});
