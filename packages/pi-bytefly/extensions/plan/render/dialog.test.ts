import { describe, expect, test } from "bun:test";
import { reviewModel } from "../review/model.ts";
import {
	parsePlanReviewOption,
	parseSurfaceOption,
	planReviewDigest,
	planReviewOptions,
	planReviewQuestion,
	refinePrompt,
	surfaceOptions,
	surfaceQuestion,
	viewSurfaceQuestion,
} from "./dialog.ts";

const PLAN = ["# Test plan", "", "## Steps", "1. One", "2. Two", "3. Three", "4. Four"].join("\n");
/** The digest is a projection of the model, so the cases build the model the review would. */
const MODEL = reviewModel({ content: PLAN });

describe("planReviewDigest", () => {
	test("renders the English digest from the plan's title and first steps", () => {
		const digest = planReviewDigest(MODEL, "en", true);
		expect(digest).toContain("Plan: Test plan (4 steps)");
		expect(digest).toContain("1. One");
		expect(digest).toContain("2. Two");
		expect(digest).toContain("3. Three");
		expect(digest).toContain("… (1 more)");
		expect(digest).toContain("Plan mode is on — write access is off.");
		expect(digest).toContain("The plan is above.");
		// The options carry the choices, so the digest never names them.
		expect(digest).not.toContain("Reply 1");
	});

	test("renders the Chinese digest", () => {
		const digest = planReviewDigest(MODEL, "zh", true);
		expect(digest).toContain("计划：Test plan（4 步）");
		expect(digest).toContain("… 还有 1 步");
		expect(digest).toContain("Plan 模式开启，写入已关闭。");
		expect(digest).toContain("计划已在上方。");
	});

	test("drops the attachment line when no file was sent", () => {
		const digest = planReviewDigest(MODEL, "en", false);
		expect(digest).not.toContain("The plan is above.");
		expect(digest).toContain("Plan mode is on");
	});
});

describe("the review's four options", () => {
	test("offers approve, keep planning, exit, and revise in that order", () => {
		expect(planReviewOptions("en")).toEqual(["Approve", "Keep planning", "Exit plan mode", "Revise"]);
		expect(planReviewOptions("zh")).toEqual(["批准", "继续规划", "退出", "修改意见"]);
	});

	test("asks one question above them, and one editor for a revision", () => {
		expect(planReviewQuestion("en")).toBe("Review the plan:");
		expect(planReviewQuestion("zh")).toBe("审阅计划：");
		expect(refinePrompt("en")).toContain("cancel");
		expect(refinePrompt("zh")).toContain("取消");
	});
});

describe("the surface question", () => {
	test("offers the terminal first, then the page", () => {
		expect(surfaceOptions("en")).toEqual(["Terminal", "Browser page"]);
		expect(surfaceOptions("zh")).toEqual(["终端", "浏览器页面"]);
	});

	test("asks it in the chat's language", () => {
		expect(surfaceQuestion("en")).toBe("Where do you want to review it?");
		expect(surfaceQuestion("zh")).toBe("在哪里审阅？");
		expect(viewSurfaceQuestion("en")).toBe("Where do you want to view it?");
		expect(viewSurfaceQuestion("zh")).toBe("在哪里查看？");
	});

	test("reads a label or the bare word back, in either language", () => {
		for (const [answer, surface] of [
			["Terminal", "terminal"],
			["terminal", "terminal"],
			["终端", "terminal"],
			["Browser page", "browser"],
			["browser", "browser"],
			["浏览器页面", "browser"],
		] as const) {
			expect(parseSurfaceOption(`  ${answer}  `)).toBe(surface);
		}
		// A dismissal is not a surface: the caller keeps planning from the terminal screen.
		expect(parseSurfaceOption("")).toBeUndefined();
		expect(parseSurfaceOption("page")).toBeUndefined();
	});
});

describe("parsePlanReviewOption", () => {
	const answers = [
		["Approve", "approve"],
		["approve", "approve"],
		["批准", "approve"],
		["Keep planning", "keep"],
		["keep", "keep"],
		["继续规划", "keep"],
		["Exit plan mode", "exit"],
		["exit", "exit"],
		["退出", "exit"],
		["Revise", "revise"],
		["revise", "revise"],
		["修改意见", "revise"],
	] as const;

	for (const [input, expected] of answers) {
		test(`maps ${JSON.stringify(input)} to ${expected}`, () => {
			expect(parsePlanReviewOption(`  ${input}  `)).toBe(expected);
		});
	}

	test("answers undefined for anything it does not know, so the caller keeps planning", () => {
		// Silence is Esc, an empty Enter, and the ten-minute expiry: each one used to end
		// plan mode with write access restored and no approval, which is the one outcome
		// a silent prompt must never produce.
		expect(parsePlanReviewOption("")).toBeUndefined();
		expect(parsePlanReviewOption("   ")).toBeUndefined();
		// Free text is not an instruction here: the revision has its own option, so a
		// mistyped word is re-asked instead of reaching the model as feedback.
		expect(parsePlanReviewOption("make it shorter")).toBeUndefined();
	});
});
