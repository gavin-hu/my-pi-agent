/**
 * The board store: one directory of card files per repository, and the order a write takes.
 *
 * A board is a directory — `<agent-dir>/board/<repo-key>/cards/0004.json` — so a reader needs no
 * index, no daemon, and no dependency; the listing *is* the index. The key comes from
 * `lib/record/store/repo-key.ts`, so every worktree of one repository shares one board, and a directory outside
 * git keys on itself.
 *
 * **Create** needs no lock: `board/write.ts` hard-links a temp onto the target name, which fails
 * when the name is taken, so two adds cannot share an id and the loser retries with the next one.
 * **Update** takes the board's write lock (`board/lock.ts`), re-reads the card *and* the board,
 * re-checks the preconditions, and renames over the old file — the board's lock because three of
 * the questions asked are about other cards, and a per-card one let two writers answer them from
 * two snapshots. An operation says "apply when this holds", never "force this state".
 *
 * What is *here* rather than in the floor is the order: read, lock, ask `applyOp`, check the rules'
 * guard, then publish through `board/write.ts`, then prove the bytes that landed are the ones this
 * pass wrote. The names are `board/path.ts`'s and the publishing is `board/write.ts`'s; this module
 * decides when either happens, which is a rule about a write rather than a shape of one. Both are
 * reached with `import()` from the call that needs them: a board that is opened and only read pays
 * nothing for a writer, and the entry budget in `test/dependencies.test.ts` may only fall.
 *
 * A write reads the whole board once, because `rules.ts` needs another card to answer three of its
 * questions: is this dependency finished, would this link close a loop, and does anything wait on
 * the card being dropped. The listing is the index here — a board is tens of files, so the read is
 * cheaper than the second source of truth a cached index would be.
 *
 * Nothing prunes by itself. `cards/` is the board, `archive/` is where a finished card is set aside
 * by `archive` — its file moved rather than rewritten, so the record is unchanged and the board
 * stops paying for it — and `ended/` keeps the record of a `drop` alone. The page shows the store's
 * size, and `drop` is the only deletion.
 */

import { readFile, rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { getAgentDir, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { repoKeyFor } from "@gavin-hu/pi-bytefly/lib/record/store/repo-key.ts";
import type { TeamLocation, TeamRepo } from "@gavin-hu/pi-bytefly/lib/record/team/open.ts";
import type { BoardDeferred } from "../round.ts";
import { resolveEffectiveCwd } from "@gavin-hu/pi-bytefly/lib/host/env.ts";
import { shortenPath } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { ensurePrivateDir } from "@gavin-hu/pi-bytefly/lib/host/files.ts";
import { type Card } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { cardRef } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { type CardType, type Priority } from "@gavin-hu/pi-bytefly/lib/record/board/mark.ts";
import type { Skip } from "@gavin-hu/pi-bytefly/lib/record/board/mark.ts";
import { indexOf } from "@gavin-hu/pi-bytefly/lib/record/board/links.ts";
import { gonePlans } from "./artifact.ts";
import { type BoardConfig, boardConfigReader, DEFAULT_BOARD_CONFIG } from "./config.ts";
import { applyOp, createCard, mayOp } from "./rules.ts";
import type { CardOp } from "./answer.ts";
import type { Actor } from "@gavin-hu/pi-bytefly/lib/record/board/contract.ts";
import { notToldLine } from "./lead.ts";
import type { NoticeKind } from "./notice.ts";

/** How many times an id collision or a changed card is retried before giving up. */
const ATTEMPTS = 4;

/** One pile of a board, as the store walks it. */
type Piles = { cards: string; ended: string; archive: string };

/** A card to add. The fields are already normalized by `board/card.ts` and `board/mark.ts`. */
export interface CreateInput {
	title: string;
	paths: string[];
	note?: string;
	/** Absent is `normal`, so an add that says nothing about urgency says the ordinary thing. */
	priority?: Priority;
	/** Absent draws nothing: a card nobody classified is one, not a guess at `feature`. */
	type?: CardType;
	/** Absent is false; only a true marker is written, because most cards break nobody. */
	breaking?: boolean;
}

/** What a mutation did, or why it was refused; `previous` is the card this write read. */
export type MutateResult =
	| {
			ok: true;
			card: Card;
			changed: boolean;
			dropped: boolean;
			archived: boolean;
			/** The transition whose notice the write owes, when it owes one. */
			notice?: NoticeKind;
			previous?: Card;
	  }
	| { ok: false; error: string; card?: Card };

/** One repository's board, as the runtime, the router, and the tool use it. */
export interface BoardStore {
	/** The board's own directory, for `where` and for a refusal that names it. */
	readonly dir: string;
	/**
	 * The repository key this board is filed under.
	 *
	 * Carried rather than read back off {@link dir}'s last segment: the same key is what
	 * `session-bus` files this repository's records under, so a caller that needs it must
	 * not learn it from the board's layout — otherwise regrouping the board's own files
	 * moves the roster to a directory no bus writes to, and the page reads "no record" for
	 * every peer instead of failing where someone would notice.
	 */
	readonly key: string;
	/**
	 * The directory this board's write lock lives in: this machine's, outside the store.
	 *
	 * Handed out because a second record beside the cards — the seat's lease
	 * (`workflow/seat-text.ts`) — takes the same lock rather than inventing one, and a replicated
	 * store must not carry a lock a peer on another machine would read as local.
	 */
	lockDir(): string;
	/**
	 * The settings this board works by: its WIP limits and the name its two signatures carry.
	 *
	 * Read at the call that spends one, and handed to every operation: the page shows the same
	 * numbers a refusal would, so a head cannot claim room a claim would refuse, and a limit changed
	 * while the session runs is obeyed by its next call.
	 */
	config(): BoardConfig;
	/** Create the directories and sweep a temp file a dead process left. */
	ensure(): Promise<void>;
	/** Every card on the board, in lane order: backlog, plan, execute, blocked, done. */
	list(): Promise<Card[]>;
	/**
	 * The board in one read: the cards, the files it refused, and the bytes they occupy.
	 *
	 * A page's snapshot needs all three, and asking twice reads and parses every card twice to
	 * answer one frame; `list` and `skipped` are the two halves of this for a caller that
	 * wants only one.
	 */
	scan(): Promise<{ cards: Card[]; skipped: Skip[]; bytes: number }>;
	/**
	 * The cards set aside in the archive, in the same order, and the files there this build
	 * refused. Read only when a caller asks: no other read opens the pile.
	 */
	archived(): Promise<{ cards: Card[]; skipped: Skip[] }>;
	/** How many card files the archive holds, without opening one: the count a listing prints. */
	archivedCount(): Promise<number>;
	/** One card by its unpadded id, from whichever pile its file lies in. */
	read(id: string): Promise<Card | undefined>;
	/** Add a card, allocating the next id. */
	create(input: CreateInput, actor: Actor, now: number): Promise<Card>;
	/**
	 * Apply one operation, re-checking it if the card changed while it was read. A card is
	 * found in whichever pile it lies in, and written back to that one.
	 */
	mutate(id: string, op: CardOp, actor: Actor, now: number): Promise<MutateResult>;
	/** Card files this build refused to read, and why. */
	skipped(): Promise<Skip[]>;
	/** A short, user-facing name for the directory. */
	where(): string;
	/**
	 * The repository root this board belongs to, and the directory itself outside one.
	 *
	 * A board is keyed by a hash, so this is the one part of its identity a reader can
	 * say out loud: the page names the repository from it, and offers the whole path on
	 * hover, which is what tells two clones of one repository apart.
	 */
	root(): string;
	/** The root's last segment — `my-pi-agent` — which is all a tab has room for. */
	name(): string;
}

/**
 * The round's root for a working directory, which the store and the bus's directory both ask.
 *
 * The one deferral site for `lib/record/team/open.ts` in this entry (#1193): every other caller
 * reaches this function rather than loading the module a second time.
 */
export async function openRound(
	pi: Pick<ExtensionAPI, "exec">,
	cwd: string,
	agentDir: string,
	options: { repo?: TeamRepo } = {},
): Promise<TeamLocation> {
	const { openTeamStore } = await import("@gavin-hu/pi-bytefly/lib/record/team/open.ts");
	return openTeamStore(pi, cwd, agentDir, options);
}

/**
 * The board for `cwd`'s repository. The one construction point.
 *
 * No seam of its own: `fingerprint` is the session's, carried through from `BoardSessionOptions`, and the
 * product supplies nothing.
 */
export async function openBoard(
	pi: Pick<ExtensionAPI, "exec">,
	cwd: string,
	options: { agentDir?: string; fingerprint?: () => string | undefined; defer: BoardDeferred },
): Promise<BoardStore> {
	const agentDir = options.agentDir ?? getAgentDir();
	// The identity two machines agree on, the one root the round files its state in, and any store an
	// older build left under either earlier spelling taken across once — shared with the bus, the
	// round's window and the footer (`lib/record/team/open.ts`).
	const base = resolveEffectiveCwd(cwd);
	const repo = await repoKeyFor(pi, base);
	const located = await openRound(pi, base, agentDir, { repo });
	// Read at the call, not once per store: a setting written while this session runs has to be obeyed
	// by the next board call. It is rooted at the repository's *checkout*: a worktree's `.pi/` holds no
	// `bytefly.json`, so the settings a repository states are the ones both trees share.
	const config = boardConfigReader(repo.settingsRoot, { agentDir });
	// The key is handed on rather than read off the directory it named: the bus files this repository's
	// records under the same key, so the two must not disagree about it.
	return createStore(located.dir, {
		root: repo.root,
		key: repo.key,
		config,
		// The lock is this machine's, so it sits outside the store a client may replicate, and it
		// is filed by the same identity the store is.
		lockDir: located.lockDir,
		...(options.fingerprint === undefined ? {} : { fingerprint: options.fingerprint }),
	});
}

/** Build a store over one directory. Exported for tests and for a second backend. */
export function createStore(
	dir: string,
	options: {
		root?: string;
		key?: string;
		/**
		 * The settings the board works by: the reader the product passes, which re-reads its two
		 * documents only when one of them moved, or the record a suite hands in.
		 */
		config?: BoardConfig | (() => BoardConfig);
		/**
		 * A suite's seam: called when a pass starts, before the board's lock is taken.
		 *
		 * The pass reads, checks, and writes under the lock, so the only place another write can
		 * land is before it: a test stands here and lets that write happen, and the pass then reads
		 * what it left instead of overwriting it. Before the lock, not inside it, because a call
		 * from here would otherwise wait out the lock it stands on — which is how a nested
		 * mutation stays possible. The product supplies nothing.
		 */
		beforeWrite?: (id: string, kind: CardOp["kind"]) => Promise<void> | void;
		/**
		 * A suite's seam, run once the card has been written back and before the pass reads it to
		 * prove the write landed.
		 *
		 * This is the window one process cannot produce: a sync client delivers another machine's
		 * copy, which renames over the card *after* the write, so the revision this pass read is no
		 * longer the one on disk. A case stands here and writes the rival; the pass must notice and
		 * replay rather than return as if it had won. The product supplies nothing.
		 */
		afterWrite?: (id: string) => Promise<void> | void;
		/**
		 * The directory the write lock lives in.
		 *
		 * Outside the store for a board a sync client may replicate: {@link presenceDirFor} is
		 * where the product puts it. A store built by hand over a directory keeps its lock in that
		 * directory, which is what the suites use.
		 */
		lockDir?: string;
		/**
		 * The digest of the rule files as they are on disk now.
		 *
		 * `staleRule` compares it with the digest this process imported and refuses every write when
		 * they differ, so a case that needs a stale process passes one and no product ever does. It
		 * sits beside `beforeWrite` and `afterWrite` for the same reason: the rule is real, and only the
		 * you go. Across the tree it is one seam, not this store's: `BoardSessionOptions.fingerprint`
		 * carries it into {@link openBoard}, so the turn's clause and the write's refusal are one function.
		 */
		fingerprint?: () => string | undefined;
	} = {},
): BoardStore {
	// A store built over a directory by hand has no repository to ask, so it is keyed by
	// that directory's own name: the one place this fallback lives, and the one reason it
	// is not a proof about `openBoard`'s boards.
	const key = options.key ?? basename(dir);
	const lockDir = options.lockDir ?? dir;
	// A store built over a directory by hand has no repository to name, so it names its
	// own directory: the page then says something true instead of something blank.
	const root = options.root ?? dir;
	const given = options.config;
	const config: () => BoardConfig = typeof given === "function" ? given : () => given ?? DEFAULT_BOARD_CONFIG;
	/** The floor's names, loaded by the first call that needs one and never at registration. */
	let layout: Promise<typeof import("@gavin-hu/pi-bytefly/lib/record/board/path.ts")> | undefined;
	/** The floor's writer, loaded by the first write and never by a read. */
	let writer: Promise<typeof import("@gavin-hu/pi-bytefly/lib/record/board/write.ts")> | undefined;
	/** The three piles, joined once: {@link layout} is what names them. */
	let piles: Piles | undefined;
	const names = () => (layout ??= import("@gavin-hu/pi-bytefly/lib/record/board/path.ts"));
	const write = () => (writer ??= import("@gavin-hu/pi-bytefly/lib/record/board/write.ts"));
	const paths = async (): Promise<Piles> => (piles ??= (await names()).boardPaths(dir));

	/** The digest of the plan a card names, as `speaks()` reads it; undefined when it cannot be read. */
	const planDigestOf = async (planPath: string | undefined): Promise<string | undefined> => {
		if (planPath === undefined) return undefined;
		const [{ resolvePlanArg }, { planTextDigest }] = await Promise.all([
			import("@gavin-hu/pi-bytefly/lib/record/plans/paths.ts"),
			import("@gavin-hu/pi-bytefly/lib/record/plans/text.ts"),
		]);
		const file = resolvePlanArg(join(dirname(dir), "plans"), planPath);
		return readFile(file, "utf8").then(planTextDigest, () => undefined);
	};

	/** One card as the sign rule reads it: the plan's words stamped for the evidence digest. */
	const stamped = async (card: Card): Promise<Card> => {
		const digest = await planDigestOf(card.planPath);
		return digest === undefined ? card : { ...card, planDigest: digest };
	};

	const ensure = async (): Promise<void> => {
		const { cards, archive } = await paths();
		ensurePrivateDir(cards);
		const { sweepTemps } = await write();
		await sweepTemps(cards);
		// An archived card that was edited leaves a temp file in its own pile, and a process
		// that died mid-write there is the same mess as one on the board.
		await sweepTemps(archive);
	};

	const scan = async (): Promise<{ cards: Card[]; skipped: Skip[]; bytes: number }> => {
		const read = await (await import("@gavin-hu/pi-bytefly/lib/record/board/pile.ts")).scanPile((await paths()).cards);
		return { ...read, cards: await Promise.all(read.cards.map(stamped)) };
	};

	const list = async (): Promise<Card[]> => (await scan()).cards;

	const archived = async (): Promise<{ cards: Card[]; skipped: Skip[] }> => {
		const read = await (await import("@gavin-hu/pi-bytefly/lib/record/board/pile.ts")).scanPile(
			(await paths()).archive,
		);
		return { ...read, cards: await Promise.all(read.cards.map(stamped)) };
	};

	// A directory listing and a name pattern, with no file opened: a plain `list` prints this
	// count so the archive it left out cannot read as history that was deleted.
	const archivedCount = async (): Promise<number> => {
		const { CARD_FILE, readdirSafe } = await import("@gavin-hu/pi-bytefly/lib/record/board/pile.ts");
		return (await readdirSafe((await paths()).archive)).filter((entry) => CARD_FILE.test(entry)).length;
	};

	const skipped = async (): Promise<Skip[]> => (await scan()).skipped;

	/**
	 * One card and the pile its file is in, the board first.
	 *
	 * A card is where it lies: the archive is not a state a record carries, so every read by
	 * id has to look in both places, and every write goes back to the one it was read from.
	 * The place is the store's own word for it — `board` or `archive` — because only the store
	 * can say which file it opened.
	 */
	const locate = async (id: string): Promise<{ card: Card; pile: string; place: "board" | "archive" } | undefined> => {
		const { fileNameFor } = await names();
		const { cards, archive } = await paths();
		for (const [pile, place] of [
			[cards, "board"],
			[archive, "archive"],
		] as const) {
			const result = await (await import("@gavin-hu/pi-bytefly/lib/record/board/pile.ts")).readCardFile(
				pile,
				fileNameFor(id),
			);
			if ("card" in result) return { card: await stamped(result.card), pile, place };
		}
		return undefined;
	};

	const read = async (id: string): Promise<Card | undefined> => (await locate(id))?.card;

	const create = async (input: CreateInput, actor: Actor, now: number): Promise<Card> => {
		await ensure();
		// The counter's module loads with the first add rather than with the extension: the entry
		// budgets in `test/dependencies.test.ts` may only fall, so a board that never adds pays nothing.
		const { nextCardId } = await import("@gavin-hu/pi-bytefly/lib/record/board/id.ts");
		const { publishCard } = await write();
		const { cards, ended, archive } = await paths();
		for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
			const id = await nextCardId(dir, cards, ended, archive);
			const card = createCard(id, input, actor, now);
			// The exclusive create: two adds cannot produce one card, and the loser retries with
			// the id it just learned was taken.
			if (await publishCard(cards, id, card)) return card;
		}
		throw new Error(`The board could not allocate a card id after ${ATTEMPTS} attempts.`);
	};

	const mutate = async (id: string, op: CardOp, actor: Actor, now: number): Promise<MutateResult> => {
		let changedUnderneath = false;
		// The two revisions the refusal names when the guard gives up: what this pass wrote, and
		// what it found on disk instead.
		let wroteRev: number | undefined;
		let rivalRev: number | undefined;
		for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
			// The seam stands before the lock, so a suite can land a second write in the one window
			// this pass cannot hold: the board is read, checked, and written under one lock, so a peer
			// is either inside that window or waiting for it. The lock is one name per board, so a
			// peer writing a different card is inside the same window — the limit it is counted
			// against and the link it would close are the board's facts, not the card's. A lock a
			// live writer held throughout the wait is one more pass.
			await options.beforeWrite?.(id, op.kind);
			const { lockBoard } = await import("@gavin-hu/pi-bytefly/lib/record/board/lock.ts");
			const lock = await lockBoard(lockDir);
			if (lock === undefined) {
				changedUnderneath = true;
				continue;
			}
			try {
				const found = await locate(id);
				if (!found) {
					if (changedUnderneath) return { ok: false, error: `${cardRef(id)} was dropped.` };
					// A file that is there and refused is not a card that does not exist: the
					// reader is told which file to look at instead of being sent to add one.
					const skip = (await scan()).skipped.find((entry) => entry.id === id);
					return {
						ok: false,
						error:
							skip === undefined
								? `${cardRef(id)} does not exist.`
								: `${cardRef(id)} is there and this build cannot read it (${skip.file}: ${skip.why}).`,
					};
				}
				const { card, pile, place } = found;
				// The preconditions are checked against the card as it is *now*, and against the board
				// as it is now, under the one lock that keeps both still, so an operation is refused
				// rather than forced.
				const result = applyOp(card, op, actor, now, indexOf(await list()), config(), place);
				if (!result.ok) return { ok: false, error: result.error, card };
				// `...result` and not its fields: a repeat sign writes nothing and still owes its message,
				// which is the one fact `changed` cannot carry.
				if (!result.changed) return { ...result, dropped: false, archived: false };
				// The rules' guard, after the rules have answered: a stale process must not replace a card's
				// own refusal with one about restarting Pi, and `land` states the same rule for its checks.
				// Behind `changed` because an operation that writes nothing — a repeat sign — applies no rule
				// the disk could disagree with.
				// Imported by the pass rather than held in a promise: a module the registry has already loaded costs
				// a lookup, while a promise kept here would make one failed load every later write's.
				const { staleRule } = await import("./stale-rule.ts");
				const stale = staleRule(options.fingerprint);
				if (stale !== undefined) return { ok: false, error: stale, card };
				const { cards, ended, archive } = await paths();
				const { moveCard, serialize, writeCardFile, writeEnded } = await write();
				const { fileNameFor } = await names();
				if (op.kind === "drop") {
					// The record lands first: a crash between the two leaves a card that still
					// exists with a note explaining it, never a card that is gone unexplained.
					await writeEnded(ended, result.card, actor, now);
					await rm(join(pile, fileNameFor(id)), { force: true });
					return { ok: true, card: result.card, changed: true, dropped: true, archived: false, previous: card };
				}
				if (op.kind === "archive") {
					// A card the board does not hold is already aside, and two sessions asking at
					// once are one move rather than a second one.
					if (place === "archive") {
						return { ok: true, card: result.card, changed: false, dropped: false, archived: false };
					}
					await moveCard(cards, archive, id);
					return { ok: true, card: result.card, changed: true, dropped: false, archived: true, previous: card };
				}
				// Written back to the board and nowhere else: an archived record refuses every write.
				await writeCardFile(cards, id, result.card);
				wroteRev = result.card.rev;
				await options.afterWrite?.(id);
				// The guard. A rival — another pane here, or a file a sync client delivered — can
				// rename over this card after the write above, which is the one update a local lock
				// cannot order. `rev` is not an identity (it is bumped for the readers' change signal)
				// and `by` is a label two machines can both sign, so the bytes are the only answer to
				// "is this the file this pass wrote"; a byte-identical rival is no loss.
				const landed = await readFile(join(cards, fileNameFor(id)), "utf-8").catch(() => undefined);
				if (landed !== serialize(result.card)) {
					rivalRev = await revisionOnDisk(cards, id);
					changedUnderneath = true;
					continue;
				}
				return { ...result, dropped: false, archived: false, previous: card };
			} finally {
				await lock.release();
			}
		}
		return {
			ok: false,
			error:
				wroteRev === undefined || rivalRev === undefined
					? `${cardRef(id)} was being written by another session; read it again.`
					: `${cardRef(id)} was written by another session: this pass wrote revision ${wroteRev} and found revision ${rivalRev} on disk, so the operation is refused rather than forced over it — read the card again.`,
			card: await read(id),
		};
	};

	return {
		dir,
		key,
		lockDir: () => lockDir,
		config,
		ensure,
		list,
		scan,
		archived,
		archivedCount,
		read,
		create,
		mutate,
		skipped,
		where: () => shortenPath(dir),
		root: () => root,
		name: () => basename(root),
	};
}

/** The revision on disk, when the file the guard read is still a card this build understands. */
async function revisionOnDisk(dir: string, id: string): Promise<number | undefined> {
	const { fileNameFor } = await import("@gavin-hu/pi-bytefly/lib/record/board/path.ts");
	const read = await (await import("@gavin-hu/pi-bytefly/lib/record/board/pile.ts")).readCardFile(dir, fileNameFor(id));
	return "card" in read ? read.card.rev : undefined;
}

/**
 * The rules' guard, asked as a question rather than met as a refusal.
 *
 * {@link BoardStore.mutate} applies the guard behind `applyOp`, which is right for a write and late
 * for the session that spends twenty turns designing against rules that already moved (#1172). This
 * is the same body asked directly, so the clause a turn start carries and the sentence a write
 * refuses with cannot disagree. `seam` is `createStore`'s `fingerprint` option, threaded here for the
 * reason a suite threads it there: the digest is the one fact about a rule file nobody fakes.
 */
export function staleRuleOn(seam?: () => string | undefined): Promise<string | undefined> {
	return import("./stale-rule.ts").then((guard) => guard.staleRule(seam));
}

/**
 * Load the guard now, so the rules this process holds are the ones on disk at this moment.
 *
 * The baseline is taken as `stale-rule.ts` evaluates, so *when* it is first imported is the whole
 * fact: a session that starts by loading it holds the rule it started with, where one that waits for
 * its first write holds whatever the tree had become by then.
 */
export function primeRuleGuard(): Promise<unknown> {
	return import("./stale-rule.ts");
}

/**
 * Why `op` would be refused for `actor` on this board, or `undefined` when it would be allowed.
 *
 * The decision {@link BoardStore.mutate} makes without the write, asked against this store's own
 * board and settings so a caller cannot ask with a different one: `team` asks it before it sends a
 * handoff, so a card the rules would refuse never sends a message. A refusal here is that refusal
 * there — one rule, asked twice — and `mayOp` names it.
 */
export async function refusalFor(store: BoardStore, card: Card, op: CardOp, actor: Actor): Promise<string | undefined> {
	return mayOp(card, op, actor, indexOf(await store.list()), store.config());
}

/**
 * The cards whose recorded plan is gone, in the store `planDir` resolves: one stat per card in a lane
 * a plan gate is asked from.
 *
 * A page's frame asks this once, and the stat is `artifact.ts`'s rule: a surface that resolved a plan
 * name against its own working directory would call every named plan gone.
 */
export async function plansGone(
	planDir: () => Promise<string>,
	cards: readonly Pick<Card, "id" | "lane" | "planPath">[],
): Promise<Set<string>> {
	return gonePlans(await planDir(), cards);
}

/**
 * The store a sweep writes with, or the sentence refusing the role it takes: the surface's own gate.
 *
 * Asked after the bound and before the board is listed, because a spec a person mistyped must be
 * refused without opening a store, and the sweep's actor is decided by a session the door cannot see.
 */
export type ArchiveWriter = () => Promise<
	{ ok: true; store: BoardStore; actor: Actor; now: number } | { ok: false; error: string }
>;

/**
 * The archive sweep `/board archive` runs: the bound the spec names, and the line the sweep prints.
 *
 * One body for the two doors that sweep — the tool's `archive` action and the command — so the cards a
 * run moves and the count it reports are one rule. `warned` is a sweep that refused a card: best-effort
 * over the board is the sweep's own answer, and the caller prints it as the flag it asks for.
 */
export async function archiveSweep(
	spec: string | undefined,
	writer: ArchiveWriter,
	defer: BoardDeferred,
): Promise<{ ok: true; text: string; warned: boolean } | { ok: false; error: string }> {
	const { boundOf, sweepFinished, sweepText } = await defer.archive.get();
	const read = boundOf(spec);
	if (!read.ok) return read;
	const write = await writer();
	if (!write.ok) return write;
	const swept = await sweepFinished(write.store, write.actor, write.now, undefined, read.bound);
	return { ok: true, text: sweepText(swept), warned: swept.failed.length > 0 };
}

/**
 * The line a hand answers with: the seat it went to, whose it was, and the clause a bus that refused
 * leaves off.
 *
 * One door hands the seat — `/lead hand <peer>` — and this is the sentence it answers with: where the
 * office went, whose it was, and the clause a bus that refused leaves off. The card tool's own `hand`
 * names a card, not this office, so the two words never share a line.
 */
export function handedSeatLine(to: string, from: string, reason: string | undefined): string {
	return reason === undefined
		? `seat: ${to} · handed from ${from}`
		: `seat: ${to} · handed from ${from} · ${notToldLine(to, reason)}`;
}
