/**
 * Pure rendering and parsing for the plan review's dialog presentation: the digest
 * a remote turn posts before the question, the four options it asks, and the one
 * question asked before any of them — where to review.
 *
 * The options and their parser read one table, so a number, a label, and the
 * outcome cannot drift apart. File delivery and the review lifecycle stay in
 * `review.ts`.
 */

import type { InteractionLanguage } from "@gavin-hu/pi-bytefly/lib/host/interaction.ts";
import type { ReviewModel } from "../review/model.ts";

/** The four outcomes a review offers, in the order the options are numbered. */
export type PlanReviewOption = "approve" | "keep" | "exit" | "revise";

/** One option: what the human reads, in both languages, and what it decides. */
interface ReviewOption {
	outcome: PlanReviewOption;
	zh: string;
	en: string;
}

const REVIEW_OPTIONS: readonly ReviewOption[] = [
	{ outcome: "approve", zh: "批准", en: "Approve" },
	{ outcome: "keep", zh: "继续规划", en: "Keep planning" },
	{ outcome: "exit", zh: "退出", en: "Exit plan mode" },
	{ outcome: "revise", zh: "修改意见", en: "Revise" },
];

/** How much of one step the digest shows. */
const DIGEST_STEP_CHARS = 90;

/** The two surfaces a review can be read on, in the order `present` offers them. */
export type ReviewSurface = "terminal" | "browser";

/** One surface: what the reader reads, in both languages. */
interface SurfaceOption {
	surface: ReviewSurface;
	zh: string;
	en: string;
}

/**
 * The surfaces, terminal first.
 *
 * The order is the answer's default: the terminal is where a session already is, so the reader who
 * presses Enter without reading lands on the surface that costs nothing.
 */
const SURFACE_OPTIONS: readonly SurfaceOption[] = [
	{ surface: "terminal", zh: "终端", en: "Terminal" },
	{ surface: "browser", zh: "浏览器页面", en: "Browser page" },
];

/** The labels the surface question asks with, in the chat's language and in offer order. */
export function surfaceOptions(language: InteractionLanguage): string[] {
	return SURFACE_OPTIONS.map((option) => option[language]);
}

/** The question above them: one choice, asked once per `present`. */
export function surfaceQuestion(language: InteractionLanguage): string {
	return language === "zh" ? "在哪里审阅？" : "Where do you want to review it?";
}

/** The question above them for a `/plans` read. */
export function viewSurfaceQuestion(language: InteractionLanguage): string {
	return language === "zh" ? "在哪里查看？" : "Where do you want to view it?";
}

/**
 * Read one surface back: either label, or the surface's own name.
 *
 * `undefined` is a dismissal or a word nobody offered — the caller keeps planning from the terminal
 * screen rather than guessing a surface on the reader's behalf.
 */
export function parseSurfaceOption(answer: string): ReviewSurface | undefined {
	const text = answer.trim();
	if (text === "") return undefined;
	const key = text.toLowerCase();
	const match = SURFACE_OPTIONS.find(
		(option) => option.surface === key || option.en.toLowerCase() === key || option.zh === text,
	);
	return match?.surface;
}

/** The labels a review asks with, in the chat's language and in offer order. */
export function planReviewOptions(language: InteractionLanguage): string[] {
	return REVIEW_OPTIONS.map((option) => option[language]);
}

/** The question above the options; the options themselves say what each one does. */
export function planReviewQuestion(language: InteractionLanguage): string {
	return language === "zh" ? "审阅计划：" : "Review the plan:";
}

/** The editor that follows a "revise" answer. */
export function refinePrompt(language: InteractionLanguage): string {
	return language === "zh"
		? "计划要改什么？把修改意见作为一条消息发回；回复「取消」保持计划。"
		: "What should the plan change? Send the feedback as one message; reply cancel to keep planning.";
}

/**
 * One compact digest: title, first steps, mode status, and whether the file went
 * out. The plan file is sent before it, so a reader who never opens the
 * attachment still knows what is being asked. Every fact is the review model's
 * — this projection chooses only what to show.
 */
export function planReviewDigest(model: ReviewModel, language: InteractionLanguage, attached: boolean): string {
	const title = model.title;
	const count = model.counts.steps;
	const steps = model.steps;
	const head =
		language === "zh"
			? `计划${title ? `：${title}` : ""}${count > 0 ? `（${count} 步）` : ""}`
			: `Plan${title ? `: ${title}` : ""}${count > 0 ? ` (${count} step${count === 1 ? "" : "s"})` : ""}`;
	const preview = steps.slice(0, 3).map((step, index) => {
		const text = step.content.replace(/\s+/g, " ").trim();
		const shown = text.length > DIGEST_STEP_CHARS ? `${text.slice(0, DIGEST_STEP_CHARS - 1)}…` : text;
		return `${index + 1}. ${shown}`;
	});
	const more =
		count > preview.length
			? language === "zh"
				? `… 还有 ${count - preview.length} 步`
				: `… (${count - preview.length} more)`
			: "";
	const status = language === "zh" ? "Plan 模式开启，写入已关闭。" : "Plan mode is on — write access is off.";
	const attachment = attached ? (language === "zh" ? "计划已在上方。" : "The plan is above.") : "";
	return [head, ...preview, more, status, attachment].filter((line) => line !== "").join("\n");
}

/**
 * Read one option back: the label in either language, or the outcome's own name,
 * which is what a client that never saw the labels answers with. Anything else —
 * a dismissal, a number the channel did not resolve, a stray word — is
 * `undefined`, and the caller keeps planning rather than guessing.
 */
export function parsePlanReviewOption(answer: string): PlanReviewOption | undefined {
	const text = answer.trim();
	if (text === "") return undefined;
	const key = text.toLowerCase();
	const match = REVIEW_OPTIONS.find(
		(option) => option.outcome === key || option.en.toLowerCase() === key || option.zh === text,
	);
	return match?.outcome;
}
