/**
 * The two served scripts this pack owns, built from a fragment list and run in `bun`.
 *
 * `bundle.test.ts` holds the instrument's refusals on fragments written for the case; this holds the
 * pages, whose harness is `test/helpers/page-bundle.ts` because the board's page is another pack's.
 * The scripts are the pages' own constants, not rebuilds: a case that rebuilt them would prove the
 * assembler agrees with itself.
 */

import { CLIENT_JS as BROWSE_CLIENT_JS, browseFragments } from "./browse/client.ts";
import { REVIEW_CLIENT_JS, reviewFragments } from "./review/client.ts";
import { servePages } from "../../../../../test/helpers/page-bundle.ts";

servePages([
	{
		name: "browse",
		script: BROWSE_CLIENT_JS,
		fragments: browseFragments(),
		missing: { fragment: "runtime", need: "el" },
	},
	{
		name: "review",
		script: REVIEW_CLIENT_JS,
		fragments: reviewFragments(),
		missing: { fragment: "runtime", need: "el" },
	},
]);
