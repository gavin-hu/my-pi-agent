/**
 * team — the round: who is here, what is on the board, and what it says to itself.
 *
 * Three surfaces that were three extensions, because they are one subject: a session works a
 * card (`card`, `/board`), joins the round (`/team`) and hears its peers (`team send`, `/mails`).
 * Both `card` and `team`, the board commands and mail belong to team mode: `/team join` is the only
 * entry, `/team leave` the only exit. It is one entry's switch, and the three halves are registered
 * from here rather than from three `index.ts` files.
 *
 * This file only registers, and it is the one place that wires the halves: the parts that reach
 * across — the site, the page, the seat and the lane gate — are `round/register.ts`'s, beside this file. The
 * record modules (`board/`, `session/`, `roster/`) are shared across areas, and the feature areas
 * (`card/`, `mail/`, `member/`, `view/`) import them and one another directly; the enforced edge
 * rules are the repository's no-file-cycle and extension-isolation gates.
 *
 * `PI_DISABLED_EXTENSIONS=team` closes the whole round. `board` and `session-bus` are one-release
 * aliases: each half still reads its own old name, so a build that switches one off closes exactly the
 * half it always closed, and the entry itself reads only `team`.
 *
 * Load with:  pi --extension ./extensions/team
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { isExtensionEnabled } from "@gavin-hu/pi-bytefly/lib/host/environment.ts";
import { registerPolicyContribution } from "@gavin-hu/pi-bytefly/lib/host/policy.ts";
import { registerReadinessContribution } from "@gavin-hu/pi-bytefly/lib/host/readiness.ts";
import { registerSettingsContribution } from "@gavin-hu/pi-bytefly/lib/host/settings.ts";
import type { StoreRepo } from "@gavin-hu/pi-bytefly/lib/record/store/store-paths.ts";
import { TEAM_POLICY } from "./contribution.ts";
import { registerTeamFooter } from "./tui/footer.ts";
import { registerMail, type SessionBusDeps } from "./mail/register.ts";
import { teamReadinessRow } from "./readiness.ts";
import { TEAM_SETTINGS } from "./team-settings.ts";
import { registerMember, type TeamDeps } from "./member/register.ts";
import { type BoardDeps, registerRound } from "./round/register.ts";

/**
 * What a suite may hand in: each half's own seam, plus nothing of this file's.
 *
 * One bag rather than three arguments, because the merged entry's deps are the union of the three
 * factories' and a caller that only needs one half should not have to spell the other two.
 */
export interface TeamEntryDeps {
	/** The work: the session, the page and the bus a crossing writes to. */
	board?: BoardDeps;
	/** The mail: a runtime with a temp dir and a fixed clock. */
	mail?: SessionBusDeps;
	/** The membership: a window of its own. */
	member?: TeamDeps;
	/** Test seam: the repository identity every half opens under, instead of asking git. */
	repo?: StoreRepo;
}

export default function team(pi: ExtensionAPI, deps: TeamEntryDeps = {}): void {
	// One switch for the round. Each half reads its own old name beside this one, so `board` and
	// `session-bus` keep closing what they closed for one release — and a session that switches the
	// whole round off pays for none of them.
	if (!isExtensionEnabled("team")) return;
	// The pack's policy rows and action tables answer the base policy bus at session start.
	registerPolicyContribution(pi, TEAM_POLICY);
	// The round adds its own project-readiness row when base asks for contributions.
	registerReadinessContribution(pi, teamReadinessRow);
	// The round contributes its settings rows when `/bytefly` asks for them.
	registerSettingsContribution(pi, TEAM_SETTINGS);
	// The teammate and mail cells ride base's footer through the neutral slot contract.
	registerTeamFooter(pi);
	// The membership half first, because it owns the tool-list reconcile and its `activate` seam is
	// handed to each join/take path (#1869); the cards half hands the mail half its doors (#1607). Each
	// half still reads its own old name inside its own gate, so switching one off closes exactly what
	// it closed before.
	const repo = deps.repo === undefined ? {} : { repo: deps.repo };
	let closeBoardPage = async (): Promise<void> => {};
	const member = registerMember(pi, {
		...(deps.member ?? {}),
		...repo,
		onWithdraw: () => closeBoardPage(),
	});
	const round = registerRound(pi, { ...(deps.board ?? {}), ...repo, activate: member.activate });
	closeBoardPage = round.closePage;
	registerMail(pi, {
		...(deps.mail ?? {}),
		doors: round.doors,
		activate: member.activate,
		teamGate: member.teamGate,
	});
}
