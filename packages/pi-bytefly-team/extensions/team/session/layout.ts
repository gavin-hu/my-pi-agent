/**
 * Where a bus keeps its documents, and the one name each is filed under.
 *
 * The bus is files rather than a server — a record per session, a message per file in its
 * recipient's inbox, a claim created exclusively — so three readers walk the same layout: the bus's
 * own store, the data-only readers in `mail.ts` and `roster.ts`, and the board, whose tab counts a
 * repository's mail with no bus running. The layout is therefore here once, and no caller spells a
 * path of its own.
 *
 * A name is an identity, never a path: a session id, a claimed path and a message's id become a
 * digest before they reach a file name. Value-only: the layout is strings, and the write is
 * `lib/json.ts`'s.
 */

import { createHash } from "node:crypto";
import { join } from "node:path";
import { JSON_SUFFIX } from "@gavin-hu/pi-bytefly/lib/host/files.ts";

/** The bus directory under the agent dir, `session-bus`. */
export const BUS_DIR_NAME = "session-bus";

/** The machine-local directory that must never replicate: the board's write lock, and this machine's identity. */
export const PRESENCE_DIR_NAME = "presence";

/**
 * The directory an older build filed the bus under: `<agent dir>/session-bus/<key>`.
 *
 * The front of the bus's two layouts, kept here beside `BUS_DIR_NAME` because it is the bus's own
 * spelling, and returned as the seam `repoStoreDirFor` takes so a caller with an agent directory and
 * a caller with a repository agree on it. It could not live in an extension: `lib/` is below every
 * extension, so no extension can lend this upward to the platform or to another surface.
 */
export function legacyBusDir(agentDir: string): (repo: { key: string }) => string {
	return (repo) => join(agentDir, BUS_DIR_NAME, repo.key);
}
/**
 * One file per session inside it: `members/`.
 *
 * The name is the round's, not the bus's: a session's record is what makes it a member of a
 * repository's round, and the directory sits beside the cards and the mail it shares a root with.
 */
export const MEMBERS_DIR_NAME = "members";
/** One directory per session, holding its mail: `mail/`. */
export const MAIL_DIR_NAME = "mail";
/** One file per claimed path. */
export const CLAIMS_DIR_NAME = "claims";
/** One file per machine that has written to the bus: the heartbeat a foreign claim lapses on. */
export const HOSTS_DIR_NAME = "hosts";
/**
 * The marker an inbox nobody holds carries, bare: `inbox/<id>/unheld`.
 *
 * No `.json` suffix on purpose. It is the one file in an inbox that is not a message, so `listJson`
 * neither lists it nor lets a reader count it, and the directory's own emptiness still says when the
 * inbox is done.
 */
const UNHELD_MARKER_NAME = "unheld";

/** Hex characters the bus keeps from the digest: short on every filesystem, unique in practice. */
const STORED_NAME_LENGTH = 32;

/**
 * How long a writer's temp file may sit before it is debris.
 *
 * A record, a claim, and a message are published by renaming or linking a temp file, so the file
 * exists for milliseconds; one left behind is a process that stopped between the write and the
 * publish. The window is measured on the filesystem's own clock, not the bus's, because that is
 * the clock the timestamps came from.
 */

/**
 * The name the bus files a session id, or a claim's path, under.
 *
 * A session's record (`sessions/<name>.json`), its inbox (`inbox/<name>/`), and a claim on a path
 * (`claims/<name>.json`) are all named by it, so "this mail belongs to that record" is one rule
 * rather than a hash the store knows and a reader re-derives. It is also what keeps a session id
 * from ever becoming a path segment.
 */
export function storedName(value: string): string {
	return createHash("sha256").update(value).digest("hex").slice(0, STORED_NAME_LENGTH);
}

/** Every path one repository's bus directory holds, so no caller spells the layout itself. */
export interface BusPaths {
	/** The repository's bus directory. */
	dir: string;
	/** `members/`, where one record per session lives. */
	members: string;
	/** `mail/`, one inbox directory per session inside it. */
	mail: string;
	/** `claims/`, one file per claimed path. */
	claims: string;
	/** `hosts/`, one file per machine that has written here. */
	hosts: string;
	/** A session's record file. */
	recordOf(id: string): string;
	/** A session's inbox directory, where its mail lands. */
	inboxOf(id: string): string;
	/**
	 * The marker an inbox nobody holds carries: when the record that could read it died.
	 *
	 * Takes the inbox's own directory, which both callers already hold — the store that writes the
	 * marker has just pruned the record, and the sweep that reads it is walking `inbox/`. The clock
	 * the grace is measured from: a record's `lastSeen` is not its death, and its file is gone by the
	 * time the sweep looks. Written when the record is pruned, removed with the inbox's last message,
	 * so one lifetime serves both.
	 */
	unheldOf(inbox: string): string;
	/** The file holding the claim on one path. */
	claimOf(path: string): string;
	/** One message's file in its recipient's inbox. */
	messageOf(to: string, id: string): string;
	/**
	 * One machine's file: `hosts/<host>.json`.
	 *
	 * The host id is a digest of nothing but this machine's installation, so it names the file
	 * directly — unlike a session id, there is no user-typed value here to keep out of a path.
	 */
	hostOf(host: string): string;
}

/** The layout of one bus directory. */
export function busPaths(dir: string): BusPaths {
	const members = join(dir, MEMBERS_DIR_NAME);
	const mail = join(dir, MAIL_DIR_NAME);
	const claims = join(dir, CLAIMS_DIR_NAME);
	const hosts = join(dir, HOSTS_DIR_NAME);
	return {
		dir,
		members,
		mail,
		claims,
		hosts,
		recordOf: (id) => join(members, `${storedName(id)}${JSON_SUFFIX}`),
		inboxOf: (id) => join(mail, storedName(id)),
		unheldOf: (inbox) => join(inbox, UNHELD_MARKER_NAME),
		claimOf: (path) => join(claims, `${storedName(path)}.json`),
		messageOf: (to, id) => join(mail, storedName(to), `${id}${JSON_SUFFIX}`),
		hostOf: (host) => join(hosts, `${host}${JSON_SUFFIX}`),
	};
}
