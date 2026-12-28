/**
 * The frame's shared vocabulary: the IIFE's own head, and every helper the other chunks call.
 *
 * The board namespace, the two periods a frame runs on, the fold thresholds, the runtime splice
 * and the two publications that follow it, the decision and reason tone tables, and then the
 * helpers themselves — a card's kind label, its age, the ids that changed between frames, the
 * cards a reader can see, the cards whose hints collide, and a pane's head.
 *
 * One chunk of [`render.ts`](./render.ts)'s template, not a module of its own: `renderSource`
 * joins it with `chrome.ts`, `lanes.ts` and `frame.ts` inside one IIFE and in that order, so
 * every `var` here is the page's own and no name reaches `window` that the page does not publish
 * on `board`. Its boundary is the blank line before the chrome, and nothing else.
 */
import { browserSource } from "./browser-source.ts";

export const VOCABULARY_JS = browserSource("vocabulary.js");
