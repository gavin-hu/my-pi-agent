/**
 * The frame: what one snapshot does to the page, and the helpers it hands the other fragments.
 *
 * `board.render` reads what moved against the frame before it, paints the chrome, the lanes, the
 * quick-open list and the round, keeps an open record current, marks the cards that moved, and puts
 * the reader's focus back. The publications under it are the last statement of the IIFE on purpose:
 * they read values the chunks above assign, so a frame that ran them earlier would hand out
 * `undefined` for an age or a rank.
 *
 * One chunk of [`render.ts`](./render.ts)'s template, joined last, inside the same IIFE.
 */
import { browserSource } from "./browser-source.ts";

export const FRAME_JS = browserSource("frame.js");
