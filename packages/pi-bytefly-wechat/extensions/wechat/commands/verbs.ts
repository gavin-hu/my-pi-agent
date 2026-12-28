/**
 * The `/wechat` verb vocabulary: the command table and the control screen's closing action.
 *
 * A leaf so the status screen can type the verb a key closes with without importing the command
 * module that registers the screen.
 */

/** The bare verbs `/wechat` accepts, in the order help and completions list them. */
export const WECHAT_VERBS = ["start", "login", "new", "status", "stop", "cancel", "history", "logout", "help"] as const;

/** One `/wechat` verb. */
export type WechatVerb = (typeof WECHAT_VERBS)[number];

/** What the status screen closed with: the verb to run, or `close`. */
export type StatusAction = "close" | { verb: WechatVerb };
