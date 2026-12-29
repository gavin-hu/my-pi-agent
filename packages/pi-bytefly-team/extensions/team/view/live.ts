/**
 * The client's wiring: the tabs, the lane picker, the filter, and the live frame stream.
 *
 * A frame is a whole snapshot, so every message repaints from it rather than patching
 * it — the renderer decides what actually changed. The only client state is which tab
 * is showing, the filter text, which lanes are collapsed, which card's dialog is open,
 * and where the reader is on the board — the card they are on and the ones they have
 * read; none of it is authoritative, and none of it is sent anywhere.
 */

import { fillSource } from "@gavin-hu/pi-bytefly/lib/base/page-source.ts";
import { browserSource } from "./browser-source.ts";

export function liveJs(rules: { picker: string; ageTick: string }): string {
	return fillSource(liveTemplate, [
		["__PICKER_MQ__", rules.picker],
		["__AGE_TICK_MS__", rules.ageTick],
	]);
}

const liveTemplate = browserSource("live.js");
