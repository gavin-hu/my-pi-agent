/**
 * Which machine wrote a record: this one's identity, and every machine a bus has heard from.
 *
 * A host file is what makes a foreign claim decide anything: a claim another machine wrote lapses on
 * that machine's heartbeat rather than on a local pid, and a row draws the machine it came from. The
 * identity lives in the agent directory's `presence/` and not in the store, because a sync client
 * replicates the store — an identity that arrived from the other machine would name this one with
 * that machine's id and the two would read as one.
 *
 * Value-only: reading is a read, and the create is `lib/json.ts`'s exclusive one.
 */

import { randomBytes } from "node:crypto";
import { hostname } from "node:os";
import { join } from "node:path";
import { JSON_SUFFIX, listJson, publishNew, readJsonAs } from "../../kernel/core/files.ts";
import { busPaths } from "./layout.ts";

/** The machine-local directory that must never replicate: the board's write lock, and this identity. */
const PRESENCE_DIR_NAME = "presence";
/** This machine's identity, inside {@link PRESENCE_DIR_NAME}. */
const HOST_IDENTITY_FILE = "host.json";

/** One machine's entry in `hosts/`: what it is called, and when it last beat. */
export interface HostRecord {
	/** The identity, as {@link HostIdentity} names it. */
	host: string;
	/** The name to draw: a host's hostname when it first wrote, which it keeps. */
	name: string;
	/** When a session on that machine last wrote its record — the one liveness a peer cannot read locally. */
	lastSeen: number;
}

/** This machine's identity: what its records name, and what every other machine draws it as. */
export interface HostIdentity {
	/** 16 hex characters, made once and never edited: a hostname can change and two machines can share one. */
	id: string;
	/** `os.hostname()` as it was when the identity was made, kept because it is only a label. */
	name: string;
}

/** Hex characters a host id carries, so a file name can be recognised as one. */
const HOST_ID_LENGTH = 16;
const HOST_ID = /^[0-9a-f]{16}$/;
/** The longest name a machine contributes: a label on a row, not a document. */
const MAX_HOST_NAME = 60;

/** Whether a string is a host id, which is what a file in `hosts/` must be named. */
export function isHostId(value: string): boolean {
	return HOST_ID.test(value);
}

/** One machine's record, read only when it is the shape this build writes. */
function isHostRecord(value: unknown): value is HostRecord {
	if (typeof value !== "object" || value === null) return false;
	const { host, name, lastSeen } = value as Record<string, unknown>;
	return (
		typeof host === "string" &&
		isHostId(host) &&
		typeof name === "string" &&
		name !== "" &&
		typeof lastSeen === "number"
	);
}

/**
 * Every machine the bus has recorded here, oldest name first.
 *
 * A file whose name is not a host id, or whose record is not this shape, is skipped the way the
 * card store skips a client's `0042 (conflicted copy).json`: a sync client's copy of a host file
 * is not a machine, and one that cannot be read must not cost the rows that can.
 */
export async function readHosts(dir: string): Promise<HostRecord[]> {
	const hosts: HostRecord[] = [];
	const directory = busPaths(dir).hosts;
	for (const file of await listJson(directory)) {
		const id = file.slice(0, -JSON_SUFFIX.length);
		if (!isHostId(id)) continue;
		const record = readJsonAs(join(directory, file), isHostRecord);
		// The name is the identity, so a file whose record disagrees with its own name is debris
		// from a rename or a copy, and believing either half would split one machine into two rows.
		if (record !== undefined && record.host === id) hosts.push(record);
	}
	return hosts;
}

/** This machine's identity as it stands, or nothing when it has not been made yet. */
export async function readHostIdentity(agentDir: string): Promise<HostIdentity | undefined> {
	const read = readJsonAs(join(agentDir, PRESENCE_DIR_NAME, HOST_IDENTITY_FILE), isHostIdentity);
	return read;
}

function isHostIdentity(value: unknown): value is HostIdentity {
	if (typeof value !== "object" || value === null) return false;
	const { id, name } = value as Record<string, unknown>;
	return typeof id === "string" && isHostId(id) && typeof name === "string" && name !== "";
}

/**
 * This machine's identity, made once.
 *
 * It lives in the agent directory's `presence/` and not in the store, because a sync client
 * replicates the store: an identity that arrived from the other machine would name this one with
 * that machine's id and the two would read as one. The create is `publishNew`, so two sessions
 * starting at once agree on one id rather than each writing its own.
 */
export async function ensureHostIdentity(agentDir: string): Promise<HostIdentity> {
	const present = await readHostIdentity(agentDir);
	if (present !== undefined) return present;
	const made: HostIdentity = {
		id: randomBytes(HOST_ID_LENGTH / 2).toString("hex"),
		name: hostname().slice(0, MAX_HOST_NAME) || "this machine",
	};
	const path = join(agentDir, PRESENCE_DIR_NAME, HOST_IDENTITY_FILE);
	if (await publishNew(path, made)) return made;
	// The other caller won the exclusive create, so its identity is this machine's from here.
	const won = await readHostIdentity(agentDir);
	if (won === undefined) throw new Error(`${path} was created by another session and could not be read back`);
	return won;
}
