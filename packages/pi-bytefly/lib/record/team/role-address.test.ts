import { describe, expect, test } from "bun:test";
import {
	HUMAN_QUEUE_ID,
	ROLE_WORDS,
	roleAddressOf,
	roleInboxId,
	roleResolutionText,
	resolveRoleAddress,
	type RolePeer,
} from "./role-address.ts";

const NOW = 10_000;

function peer(id: string, label: string, extra: Partial<RolePeer> = {}): RolePeer {
	return { id, label, state: "live", startedAt: 100, ...extra };
}

describe("role vocabulary", () => {
	test("matches the three role words after trim and case-fold, and nothing else", () => {
		expect(ROLE_WORDS).toEqual(["lead", "reviewer", "person"]);
		expect(roleAddressOf(" lead ")).toBe("lead");
		expect(roleAddressOf("REVIEWER")).toBe("reviewer");
		expect(roleAddressOf("Person")).toBe("person");
		expect(roleAddressOf("lead-2")).toBeUndefined();
		expect(roleAddressOf("leads")).toBeUndefined();
		expect(roleAddressOf("billing-core")).toBeUndefined();
		expect(roleAddressOf("")).toBeUndefined();
	});

	test("names the synthetic inbox a vacancy parks in", () => {
		expect(roleInboxId("lead")).toBe("role:lead");
		expect(roleInboxId("reviewer")).toBe("role:reviewer");
	});
});

describe("lead resolution", () => {
	test("reaches the live seat holder's row", () => {
		const resolution = resolveRoleAddress({
			address: "lead",
			peers: [peer("s-lead", "tom"), peer("s-other", "sam")],
			sender: "s-other",
			now: NOW,
			seat: { holder: "s-lead", leaseUntil: NOW + 1 },
		});
		expect(resolution).toMatchObject({
			address: "lead",
			outcome: "session",
			recipients: ["s-lead"],
			labels: ["tom"],
		});
		expect(roleResolutionText(resolution)).toBe("lead → tom");
	});

	test("is vacant when the lease lapsed, its row is gone, or nobody holds it", () => {
		const lapsed = resolveRoleAddress({
			address: "lead",
			peers: [peer("s-lead", "tom")],
			sender: "s-other",
			now: NOW,
			seat: { holder: "s-lead", leaseUntil: NOW },
		});
		expect(lapsed).toMatchObject({ outcome: "unheld", recipients: ["role:lead"] });
		expect(roleResolutionText(lapsed)).toBe("lead → vacant (Unheld)");

		const gone = resolveRoleAddress({
			address: "lead",
			peers: [peer("s-lead", "tom", { state: "gone" }), peer("s-next", "sam")],
			sender: "s-next",
			now: NOW,
			seat: { holder: "s-lead", leaseUntil: NOW + 1 },
		});
		expect(gone).toMatchObject({ outcome: "unheld", recipients: ["role:lead"] });

		const missing = resolveRoleAddress({
			address: "lead",
			peers: [],
			sender: "s-other",
			now: NOW,
			seat: { holder: "s-lead", leaseUntil: NOW + 1 },
		});
		expect(missing).toMatchObject({ outcome: "unheld", recipients: ["role:lead"] });

		const none = resolveRoleAddress({ address: "lead", peers: [peer("s-lead", "tom")], sender: "s2", now: NOW });
		expect(none.outcome).toBe("unheld");
	});
});

describe("reviewer resolution", () => {
	test("prefers an idle session over a working one, then the oldest start, then id", () => {
		const peers = [
			peer("s-working", "working", { startedAt: 1, turnAt: NOW }),
			peer("s-idle-new", "newer", { startedAt: 300 }),
			peer("s-idle-old-b", "older-b", { startedAt: 100 }),
			peer("s-idle-old-a", "older-a", { startedAt: 100 }),
		];
		expect(
			resolveRoleAddress({ address: "reviewer", peers, sender: "s-sender", now: NOW }),
		).toMatchObject({
			outcome: "session",
			recipients: ["s-idle-old-a"],
			labels: ["older-a"],
		});
		// With the oldest idle rows removed, the remaining idle wins before the older working row.
		expect(
			resolveRoleAddress({
				address: "reviewer",
				peers: peers.slice(0, 2),
				sender: "s-sender",
				now: NOW,
				exclude: ["s-idle-new"],
			}),
		).toMatchObject({ recipients: ["s-working"] });
	});

	test("excludes the sender, gone rows, and caller-named ids; parks when the pool is empty", () => {
		const peers = [
			peer("s-sender", "me"),
			peer("s-gone", "gone", { state: "gone" }),
			peer("s-held", "holder"),
		];
		expect(
			resolveRoleAddress({
				address: "reviewer",
				peers,
				sender: "s-sender",
				now: NOW,
				exclude: ["s-held"],
			}),
		).toMatchObject({ outcome: "unheld", recipients: ["role:reviewer"], labels: ["vacant (Unheld)"] });
	});

	test("a quiet row is eligible, and the text names the resolved recipient", () => {
		const resolution = resolveRoleAddress({
			address: "reviewer",
			peers: [peer("s-quiet", "sam", { state: "quiet" })],
			sender: "s-sender",
			now: NOW,
		});
		expect(resolution).toMatchObject({ outcome: "session", recipients: ["s-quiet"] });
		expect(roleResolutionText(resolution)).toBe("reviewer → sam");
	});

	test("case-folded addresses resolve like their word", () => {
		expect(
			resolveRoleAddress({
				address: roleAddressOf(" Reviewer") ?? "reviewer",
				peers: [peer("s-sam", "sam")],
				sender: "s-me",
				now: NOW,
			}).recipients,
		).toEqual(["s-sam"]);
	});
});

describe("person resolution", () => {
	test("always lands in the shared human queue, never a session", () => {
		const resolution = resolveRoleAddress({
			address: "person",
			peers: [peer("s-lead", "tom")],
			sender: "s-lead",
			now: NOW,
			seat: { holder: "s-lead", leaseUntil: NOW + 1 },
		});
		expect(resolution).toEqual({
			address: "person",
			outcome: "human",
			recipients: [HUMAN_QUEUE_ID],
			labels: ["human queue"],
		});
		expect(roleResolutionText(resolution)).toBe("person → human queue (NEEDS YOU)");
	});
});
