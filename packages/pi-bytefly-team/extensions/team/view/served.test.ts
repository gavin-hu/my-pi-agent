/**
 * The board's served script, run in `bun` against a document that holds none of its elements.
 *
 * Its two siblings — browse and review — are the code pack's, so the harness is `test/helpers/page-bundle.ts`
 * and this file holds the one row this pack owns. `pages.test.ts` beside it is the document and the bundle;
 * this is the script the bundle carries.
 */

import { servePages } from "../../../../../test/helpers/page-bundle.ts";
import { BOARD_CLIENT_JS, boardFragments } from "./client.ts";

servePages([
	{
		name: "board",
		script: BOARD_CLIENT_JS,
		fragments: boardFragments(),
		missing: { fragment: "runtime", need: "el" },
	},
]);
