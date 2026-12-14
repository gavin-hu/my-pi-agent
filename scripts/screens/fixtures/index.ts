/**
 * The fixtures the docs screenshots are drawn around, one module per surface
 * (dev tooling).
 *
 * Each one is hand-written data for a real component: the todo list, a job
 * table, a rewind timeline, a plan, a watch list. They live here so `index.ts`
 * one level up is the frames and the capture is a separate module, and so a test
 * can render every frame without either.
 *
 * Nothing here touches a host surface or this machine: every path, domain, and
 * name is invented, so no capture prints a real checkout.
 */

export { CONTEXT_REPORT } from "./context.ts";
export { HERO_GOAL, HERO_TODOS, OPEN_THE_SESSION } from "./stories/open-the-session.ts";
export { HAND_PART_OF_IT_OFF } from "./stories/hand-part-of-it-off.ts";
export { FINISH_ONE_CARD } from "./stories/finish-one-card.ts";
export { WHAT_IT_MAY_TOUCH } from "./stories/what-it-may-touch.ts";
export { IT_ASKS_INSTEAD_OF_GUESSING, SEE_WHERE_THE_WINDOW_GOES } from "./stories/the-question-and-the-report.ts";
export { MY_PHONE_ASKS, THE_REPO_WAITS } from "./stories/what-lives-outside-the-window.ts";
export { THE_WHOLE_PACK } from "./stories/the-whole-pack.ts";
export { QUESTIONS } from "./questions.ts";
export { JOBS } from "./jobs.ts";
export { MEMORY_CALLBACKS, MEMORY_ENTRIES } from "./memory.ts";
export { PLAN, PLAN_BASELINE, PLAN_CONTENT, PLAN_PATH } from "./plan.ts";
export { PLANS_DIR, PLAN_SUMMARIES } from "./plans.ts";
export { REWIND_POINTS } from "./rewind.ts";
export { BUS_BOARD } from "./session.ts";
export { TODOS } from "./todo.ts";
export { WATCHES } from "./watch.ts";
export { WECHAT_ACCOUNT, WECHAT_BRIDGE, WECHAT_VIEW } from "./wechat.ts";
export { WORKTREE_SNAPSHOT } from "./worktree.ts";
export { DEMO_CWD, DEMO_HOME, DEMO_PROJECT } from "./workspace.ts";
export { SCREEN_TUI, noop, now } from "./shared.ts";
export { WINDOW_BOUNDS } from "./window.ts";
