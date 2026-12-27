/**
 * What one call to either of the board's two tools shares: the actor it answers as, the store it
 * writes, the proofs a verb may need, and the single writer every card operation goes through.
 *
 * Two dispatches sit above this module — `dispatch.ts` for `board`'s five verbs and `card-dispatch.ts`
 * for the card's fifteen — and each owns the verbs of its own tool and nothing else. So the preamble
 * no verb can skip is stated once here: an unknown verb, a field its verb never reads, a session the
 * board cannot name, and the store the write lands in are all answered before a switch is reached, and
 * a verb added to either table is born with them rather than having to remember them.
 *
 * The card a call names is read from the tool's own field: `board` has none — every one of its verbs is
 * about the collection — and `card` names it with `id`. That reader is handed in, so nothing here has to
 * know which tool is asking, and `mutate` takes the raw spelling the caller typed rather than the whole
 * argument object it used to reach for.
 */

import { resolve } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { cardArg, normalizeCardId } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import type { Verification } from "@gavin-hu/pi-bytefly/lib/record/board/contract.ts";
import type { Lane } from "@gavin-hu/pi-bytefly/lib/record/board/lane.ts";
import { resolveEffectiveCwd } from "@gavin-hu/pi-bytefly/lib/host/env.ts";
import { attempt } from "@gavin-hu/pi-bytefly/lib/base/errors.ts";
import { busLoaded, createDeliver, type Deliver } from "../session/client.ts";
import type { ToolFailure, ToolResult } from "@gavin-hu/pi-bytefly/lib/host/tool-result.ts";
import { textResult } from "@gavin-hu/pi-bytefly/lib/host/tool-result.ts";
import { type AnyVerb, normalize, VERBS, type Verbs } from "@gavin-hu/pi-bytefly/lib/record/workflow/actions.ts";
import type { BoardDeferred } from "../round.ts";
import { strayFieldOf } from "../stray.ts";
import type { BoardDetails, CardOp, VerifyRun } from "./answer.ts";
import { refusal } from "./answer.ts";
import type { BoardStore, MutateResult } from "./door.ts";
import { actorOf, type BoardSession } from "./session.ts";
import type { WriteReport } from "./writes.ts";

/** What either tool needs from the outside, so a suite drives a verb without a bus or a process. */
export interface CallSeams {
	/** The notice a write owes a person. */
	notify?: Deliver;
	/** The run a spot-check records. */
	verify?: VerifyRun;
	/** Runs after a successful card write, so a debt dispatch pass can see the new board. */
	afterWrite?: (ctx: ExtensionContext) => Promise<void>;
	/**
	 * The collection's dispatch, loaded once for the entry — the record's own site.
	 *
	 * Taken rather than imported here: `card` and the collection are one noun since #1607, so the two
	 * dispatches are one call's two halves, and a second `import()` in the card's module would be the pair
	 * `#1193` refuses — two loads racing mid-flight can read a half-initialised namespace.
	 */
	dispatch?: () => Promise<typeof import("./dispatch.ts")>;
}

/** One call, as the surface read it: the seams, the session, its context, and the arguments. */
export interface CallInput<Args> {
	pi: ExtensionAPI;
	runtime: BoardSession;
	ctx: ExtensionContext;
	deps: CallSeams;
	args: Args;
}

/** One call, opened: who is asking, where the write lands, and the helpers every verb repeats. */
export interface OpenedCall<Verb extends string, Args> {
	pi: ExtensionAPI;
	runtime: BoardSession;
	ctx: ExtensionContext;
	deps: CallSeams;
	/** The verb, already normalized against the tool's table. */
	action: Verb;
	args: Args;
	/** Who is asking, as the card's own vocabulary states an actor. */
	me: BoardDetails["me"];
	/** The call's clock: read once, so every stamp one call writes is the same moment. */
	now: number;
	store: BoardStore;
	/** The card id the call names, canonical when it is a valid spelling, else `undefined`. */
	card: string | undefined;
	/** What the bus says the holder is called, when this call could read it. */
	ownerLabel: string | undefined;
	/** The label as the write's op carries it: one object, so a case cannot pass one half. */
	labelled: { ownerLabel?: string };
	/** The paths a lane crossing claimed or lost, as one clause. */
	cross(result: MutateResult): Promise<string | undefined>;
	/** Apply one card operation and report it. */
	write<Op extends CardOp>(op: Op, report?: WriteReport, at?: number): Promise<ToolResult<BoardDetails>>;
	/** The plan proof a card entering `execute` or `done` carries, and the landing a close names. */
	proofOf(
		rawCard: string | undefined,
		lane?: Lane,
		declared?: string,
	): Promise<{ artifact?: import("./answer.ts").ArtifactProof; landed?: import("./answer.ts").LandingVerdict }>;
	/** The run a spot-check records, when the card's contract names a command. */
	verifiedFor(
		store: BoardStore,
		rawCard: string | undefined,
		root: string | undefined,
	): Promise<{ verified: Verification } | { error: string } | undefined>;
	/** The instruction a close may carry, or the reason it is refused. */
	closingInstruction(
		rawCard: string | undefined,
		raw: string,
		lane: Lane,
		verdict: import("./answer.ts").LandingVerdict | undefined,
	): Promise<{ text: string } | { error: string } | undefined>;
	/** The landing a close may name, or the reason it is refused. */
	closingDeclaration(
		rawCard: string | undefined,
		raw: string,
		lane: Lane,
	): Promise<{ sha: string } | { error: string } | undefined>;
}

/** One opened call, as a verb helper receives it. */
export type Opened<Verb extends string, Args> = OpenedCall<Verb, Args>;

/** A call opened, or the refusal that ends it before any verb runs. */
export type CallOpening<Verb extends string, Args> =
	| { ok: true; call: OpenedCall<Verb, Args> }
	| { ok: false; result: ToolResult<BoardDetails> | ToolFailure<BoardDetails> };

/**
 * Open a call: normalize its verb, read the actor, refuse a field its verb never reads, and bind the
 * store, the clock and the writer once.
 *
 * `cardOf` is the one thing the caller must say about its own tool — where a card id lives, if it has
 * one — because that is the difference the two surfaces are built on and nothing in `lib/workflow`'s
 * rules may assume either shape.
 */
export async function openCall<Verb extends string, Args extends { action?: unknown }>(
	verbs: Verbs<Verb>,
	input: CallInput<Args>,
	cardOf: (args: Args) => string | undefined = () => undefined,
): Promise<CallOpening<Verb, Args>> {
	const { pi, runtime, ctx, deps, args } = input;
	const unknown = verbs.actions[0] as Verb;
	const action = normalize(verbs, args.action);
	if (action === undefined) {
		return {
			ok: false,
			result: refusal(
				unknown as AnyVerb,
				{ label: verbs.tool },
				`unknown action "${String(args.action)}"; use ${verbs.actions.join(", ")}.`,
			),
		};
	}
	// The actor names every refusal below, and reading it fails like anything else can: a failure is a
	// refusal carrying the tool's own name, not a call the transcript cannot draw.
	const known = await attempt(runtime.who(ctx, ctx.cwd));
	if ("error" in known) {
		return { ok: false, result: refusal(action as AnyVerb, { label: verbs.tool }, known.error) };
	}
	const me = actorOf(known.value);
	// The round's rule, answered once for both surfaces and before any argument is read: membership
	// hides the tools from the model (#1869), so a call that still arrives — in flight across a leave,
	// or a direct call beside a hidden tool — gets this sentence instead of a missing tool. It carries
	// the cause plus `JOIN_DOORS`, the same boundary its description opens on, because a refusal that
	// only says no leaves a model guessing whether the tool is broken, forbidden, or waiting for a join.
	//
	// Keyed on the build, not the session: with no bus loaded there is no round to be on, so a build that
	// ships the board alone keeps working as the solo work list it is. A roster that cannot be read
	// allows the call — a board that cannot be read gates nothing, and a filesystem hiccup is the wrong
	// failure direction for a claim.
	if (busLoaded(pi)) {
		const { membershipAt, notOnTeam } = await runtime.defer.join.get();
		const answer = await membershipAt(runtime, ctx).catch(() => undefined);
		if (answer !== undefined && answer.kind !== "member") {
			return { ok: false, result: refusal(action as AnyVerb, me, notOnTeam(answer)) };
		}
	}
	// Before the store and before any card: a refused call has done nothing, so it cannot have read a
	// card, joined anything, or sent a message on its way to the refusal.
	const strayField = strayFieldOf;
	// The other tool's table is the sibling: a field this verb does not read may be that tool's verb's,
	// and the refusal has to name the call that would take it — a split surface answering "belongs to
	// no action" would send the caller looking for a bug in its own arguments.
	const siblings = VERBS.filter((table) => table.tool !== verbs.tool).map((table) => ({
		tool: table.tool,
		fields: table.fields,
	}));
	const stray = await strayField(action, args as Record<string, unknown>, verbs.fields, siblings);
	if (stray !== undefined) return { ok: false, result: refusal(action as AnyVerb, me, stray) };
	// The store is the round's ground: outside a git repository the open refuses with its sentence,
	// and a call that reached a hidden tool learns why as a refusal rather than a thrown call.
	const opened = await attempt(runtime.store(ctx.cwd));
	if ("error" in opened) return { ok: false, result: refusal(action as AnyVerb, me, opened.error) };
	const store = opened.value;
	const now = runtime.now();
	// The pen keeps its own office alive: a long turn that signs or lands at its end must not be
	// spending a lease that lapsed while it worked (#1133). A board whose authority is the person
	// writes nothing here, which is most of them.
	const { renewForPen } = await runtime.defer.seatLease.get();
	await renewForPen({
		dir: store.dir,
		lockDir: store.lockDir(),
		now,
		holder: me.id === undefined ? undefined : { id: me.id },
		authority: store.config().authority,
	});
	const typed = cardOf(args);
	const arg = typed === undefined ? undefined : cardArg(typed);
	if (arg !== undefined && "error" in arg) {
		return { ok: false, result: refusal(action as AnyVerb, me, arg.error) };
	}
	const card = arg === undefined ? undefined : arg.id;
	// The bus's name for the card's holder, read once for the whole call: every refusal that names a
	// holder prints it, and so does the row a write returns. A read names nobody, and a tool whose verbs
	// name no card has no holder — so both pay nothing for it, and a bus that cannot answer leaves it
	// absent for the rules to fall back on.
	const ownerLabel =
		card !== undefined && verbs.kind[action as Verb] === "write" ? await runtime.holderLabel(ctx.cwd, card) : undefined;
	const labelled = ownerLabel === undefined ? {} : { ownerLabel };
	// The crossing this call can make, bound to its context once.
	const cross = (result: MutateResult) => runtime.cross(ctx, result).catch(() => undefined);
	const op: OpenedCall<Verb, Args> = {
		pi,
		runtime,
		ctx,
		deps,
		action,
		args,
		me,
		now,
		store,
		card,
		ownerLabel,
		labelled,
		cross,
		// One writer for every operation that names a card: the label rides both the op, which the rules
		// read, and the report, which prints the row — so a case cannot write one half and forget the
		// other. `at` is the moment the write is stamped: the call's own, except a spot-check's, which
		// stamps after the command it ran.
		write: async (kind, report = {}, at = now) => {
			const { mutate } = await runtime.defer.writes.get();
			const written = await mutate(store, action as AnyVerb, me, at, card, { ...kind, ...labelled }, cross, {
				...report,
				...labelled,
			});
			if ((written as { isError?: boolean }).isError !== true) {
				await deps.afterWrite?.(ctx).catch(() => undefined);
			}
			return written;
		},
		proofOf: async (rawCard, lane, declared) => {
			const { moveProofs } = await runtime.defer.proof.get();
			return await moveProofs(runtime, ctx.cwd, store, rawCard, lane, pi, declared);
		},
		verifiedFor: async (target, rawCard, root) =>
			await verifiedFor(
				{ pi, deps, me, note: (args as { note?: unknown }).note, runtime, ctx, store: target },
				rawCard,
				root,
			),
		closingInstruction: async (rawCard, raw, lane, verdict) =>
			await closingInstruction(store, rawCard, raw, me, lane, verdict, runtime.defer),
		closingDeclaration: async (rawCard, raw, lane) =>
			await closingDeclaration(store, rawCard, raw, me, lane, runtime.defer),
	};
	return { ok: true, call: op };
}

/**
 * The run a spot-check records, when the card's contract names a command.
 *
 * The board executes nothing of its own: this call is the run, and the record it hands the store is
 * evidence rather than an instruction. A card whose contract names nothing costs no process at all —
 * the read is the same one `mutate` is about to make.
 */
async function verifiedFor(
	call: {
		pi: ExtensionAPI;
		deps: CallSeams;
		me: BoardDetails["me"];
		note: unknown;
		runtime: BoardSession;
		ctx: ExtensionContext;
		store: BoardStore;
	},
	rawCard: string | undefined,
	root: string | undefined,
): Promise<{ verified: Verification } | { error: string } | undefined> {
	const id = rawCard === undefined ? undefined : normalizeCardId(rawCard);
	if (id === undefined) return undefined;
	const card = await call.store.read(id).catch(() => undefined);
	if (card === undefined) return undefined;
	// The gate and the run are `lib/record/workflow/verify.ts`'s, so this door and the person's ask one body
	// where the command may start — the tree it runs in and the seams it uses are the only things each
	// knows. A presentation is a run, and no flag waives the gate.
	const module = await import("./verify.ts");
	// The tree the review names, or the session's own: `root` is the card's worktree (or a checkout at its
	// commit) when the signer is not in it. A root of another repository is refused before the store's
	// cache is read or any run is attempted.
	const base = resolveEffectiveCwd(call.ctx.cwd);
	const cwd = root === undefined ? base : resolve(base, root);
	if (root !== undefined) {
		const refusal = await module.foreignTreeSentence(call.pi, base, cwd);
		if (refusal !== undefined) return { error: refusal };
	}
	// The board is the cache: every green run its own records hold, so one made on this very tree and
	// command is cited instead of repeated. Read here because this is the only caller that runs one —
	// a board that cannot be listed (a store mid-migration) simply runs, which is the old answer.
	const listed = await call.store.list().catch(() => []);
	const recorded = (await import("../evidence/evidence.ts")).recordedRuns(listed);
	const gate = call.store.config().gate;
	return module.spotCheck({
		card,
		actor: call.me,
		// The note the sign will carry: the gate refuses one the card cannot keep before the command
		// starts, so a too-long note costs no run.
		note: call.note,
		// The tree the review names, or the session's own: `root` is the card's worktree (or a checkout
		// at its commit) when the signer is not in it. It is read now rather than taken from the store: a
		// store opened before `worktree enter` keeps the checkout it was opened on, so its root is the
		// wrong answer exactly when the reviewer has moved — `ctx.cwd` never moves at all.
		cwd,
		run: call.deps.verify ?? module.defaultVerifyRun(),
		now: () => call.runtime.now(),
		tree: module.treeOf(call.pi, call.store.config().landMode),
		// The pair rule's second question, asked in the same tree the run was made in, so a commit's own tree
		// is read from the slice the sign names rather than from whatever the session was opened on.
		treeOfSha: module.treeOfSha(call.pi, cwd),
		...(gate === undefined ? {} : { gate }),
		recorded,
	});
}

/**
 * The instruction a close may carry, or the reason it is refused.
 *
 * Here rather than in `steps.ts` because the write must import no landing module: the decision is made
 * where the chain was read (the lazily loaded `proof.ts`) and this is its other half — the one fact
 * `proof.ts` cannot know, which is who is asking.
 */
async function closingInstruction(
	store: BoardStore,
	rawCard: string | undefined,
	raw: string,
	actor: BoardDetails["me"],
	lane: Lane,
	verdict: import("./answer.ts").LandingVerdict | undefined,
	defer: BoardDeferred,
): Promise<{ text: string } | { error: string } | undefined> {
	const { instructionFor } = await defer.landing.get();
	const arg = rawCard === undefined ? undefined : normalizeCardId(rawCard);
	const card = arg === undefined ? undefined : await store.read(arg);
	if (card === undefined) return undefined;
	return instructionFor({
		card,
		raw,
		actor,
		target: lane,
		authority: store.config().authority,
		...(verdict === undefined ? {} : { verdict }),
	});
}

/**
 * The landing a close may name, or the reason it is refused.
 *
 * Its other half is `proof.ts`'s: the shape and the permission are decided here because only this side
 * knows who is asking, and the chain's three checks are the rule's, where the branch was read.
 */
async function closingDeclaration(
	store: BoardStore,
	rawCard: string | undefined,
	raw: string,
	actor: BoardDetails["me"],
	lane: Lane,
	defer: BoardDeferred,
): Promise<{ sha: string } | { error: string } | undefined> {
	const { declarationFor } = await defer.landing.get();
	const arg = rawCard === undefined ? undefined : normalizeCardId(rawCard);
	const card = arg === undefined ? undefined : await store.read(arg);
	if (card === undefined) return undefined;
	return declarationFor({ card, raw, actor, target: lane, authority: store.config().authority });
}

/** The tool result a verb hands back, in the one shape both dispatches return. */
export type CallResult = ReturnType<typeof textResult<BoardDetails>>;

/** The bus a call delivers through, built once for the verbs that send. */
export function deliverFor(pi: ExtensionAPI, deps: CallSeams): Deliver {
	return deps.notify ?? createDeliver(pi);
}
