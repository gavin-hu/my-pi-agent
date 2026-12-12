/**
 * The tracking read: how far the branch is from the commit it tracks.
 *
 * Its own suite because it answers a different question from the rest of the read-only queries — those
 * describe the repository, this one describes a branch's relation to another — and because a suite past
 * the size bar splits by capability rather than by module.
 */

import { describe, expect, test } from "bun:test";
import { recordingRunner } from "../../../../../test/helpers/git.ts";
import { tracking } from "./index.ts";

describe("tracking", () => {
	/** The one call the reader makes: `--left-right --count` prints the upstream's count first. */
	const query = "rev-list --left-right --count @{upstream}...HEAD";

	test("reads both sides of the distance in one call", async () => {
		// git prints `<left>\t<right>`: the upstream's count is `behind`, HEAD's is `ahead`.
		const both = recordingRunner(new Map([[query, { stdout: "3\t2\n" }]]));
		expect(await tracking(both.run, "/repo")).toEqual({ ahead: 2, behind: 3 });

		const even = recordingRunner(new Map([[query, { stdout: "0\t0\n" }]]));
		expect(await tracking(even.run, "/repo")).toEqual({ ahead: 0, behind: 0 });
	});

	test("answers undefined for a branch nothing tracks", async () => {
		// A fresh branch has no `@{upstream}`, and git says so with a failed call rather than a count.
		const untracked = recordingRunner(new Map([[query, { code: 128, stderr: "no upstream" }]]));
		expect(await tracking(untracked.run, "/repo")).toBeUndefined();
	});

	test("answers undefined for an answer it cannot read", async () => {
		// Anything but two numbers is a read this build cannot use, and a footer that drew `NaN` — or
		// worse, nothing — because of a git it did not understand would be the wrong failure.
		const garbled = recordingRunner(new Map([[query, { stdout: "two commits\n" }]]));
		expect(await tracking(garbled.run, "/repo")).toBeUndefined();
	});
});
