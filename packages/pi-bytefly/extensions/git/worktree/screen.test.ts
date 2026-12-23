import { describe, expect, test } from "bun:test";
import type { Theme } from "@earendil-works/pi-coding-agent";
import type { SessionMode } from "@gavin-hu/pi-bytefly/lib/host/mode-state.ts";
import { WorktreeListComponent } from "./screen.ts";
import type { WorktreeSnapshot } from "./status.ts";

const theme = {
	fg: (_token: string, text: string) => text,
	bold: (text: string) => text,
} as unknown as Theme;

function screen(snapshot: WorktreeSnapshot, mode: SessionMode = "auto"): WorktreeListComponent {
	return new WorktreeListComponent({
		snapshot,
		theme,
		requestRender: () => {},
		onDone: () => {},
		reload: async () => snapshot,
		prune: async () => "",
		mode,
	});
}

const snapshot: WorktreeSnapshot = {
	active: {
		active: true,
		name: "bad\u001b[31mname",
		path: "/repo/.pi/worktrees/na\u001b[31mme",
		branch: "worktree-br\u001b[31m",
		repoRoot: "/repo\u001b[31m",
		baseRef: "origin/main\u001b[31m",
		baseRefMode: "fresh",
		createdByUs: true,
	},
	gaps: [],
	inactiveOverrides: ["git\u001b[31m"],
	managed: [],
	baseBranch: "main",
};

describe("worktree screen untrusted paths", () => {
	test("sanitizes the row, detail block, detail pane and summary", () => {
		const component = screen(snapshot);
		const list = component.render(120).join("\n");
		expect(list).not.toContain("\u001b");
		expect(list).toContain("badname");
		expect(list).toContain("/repo/.pi/worktrees/name");

		component.handleInput("\r");
		const detail = component.render(120).join("\n");
		expect(detail).not.toContain("\u001b");
		expect(detail).toContain("/repo/.pi/worktrees/name");
		expect(detail).toContain("worktree-br");
	});
});
