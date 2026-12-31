/**
 * Runs one document extraction in a killable worker thread with one deadline for the call.
 *
 * The deadline races the worker's answer and terminates the thread on expiry or turn abort, so a
 * CPU-bound parser cannot outlast the configured limit. The worker is always terminated in
 * `finally`, including after a successful answer.
 */

import { Worker } from "node:worker_threads";
import { createBudget } from "@gavin-hu/pi-bytefly/lib/host/budget.ts";
import type { FormatId } from "../formats.ts";

/** What the worker receives: the format to run and the real absolute file path. */
export interface WorkerInput {
	formatId: FormatId;
	path: string;
}

export interface WorkerClientDeps {
	/** Test seam: create the worker handle; production starts `worker.js` next to this module. */
	createWorker?: (input: WorkerInput) => Worker;
}

export interface ExtractWorkerOptions {
	timeoutMs: number;
	timeoutMessage: string;
	signal?: AbortSignal;
}

function startWorker(input: WorkerInput): Worker {
	return new Worker(new URL("./worker.js", import.meta.url), { workerData: input });
}

type WorkerReply = { ok: true; text: string } | { ok: false; error: string };

function replyOf(message: unknown): WorkerReply {
	if (typeof message === "object" && message !== null) {
		const candidate = message as { ok?: unknown; text?: unknown; error?: unknown };
		if (candidate.ok === true && typeof candidate.text === "string") return { ok: true, text: candidate.text };
		if (candidate.ok === false && typeof candidate.error === "string") return { ok: false, error: candidate.error };
	}
	return { ok: false, error: "Extraction worker returned an invalid result." };
}

export async function extractInWorker(
	formatId: FormatId,
	path: string,
	options: ExtractWorkerOptions,
	deps: WorkerClientDeps = {},
): Promise<string> {
	const budget = createBudget({
		timeoutMs: options.timeoutMs,
		signal: options.signal,
		message: () => options.timeoutMessage,
	});
	let worker: Worker | undefined;
	let termination: Promise<number> | undefined;
	const terminate = (): void => {
		if (!worker || termination) return;
		termination = worker.terminate().catch(() => 0);
	};
	try {
		budget.stage("extraction");
		const spawned = (deps.createWorker ?? startWorker)({ formatId, path });
		worker = spawned;
		const result = new Promise<string>((resolve, reject) => {
			let settled = false;
			const settle = (outcome: WorkerReply): void => {
				if (settled) return;
				settled = true;
				if (outcome.ok) resolve(outcome.text);
				else reject(new Error(outcome.error));
			};
			spawned.once("message", (message: unknown) => settle(replyOf(message)));
			spawned.once("error", (error: Error) => {
				if (settled) return;
				settled = true;
				reject(error);
			});
			spawned.once("exit", (code: number) => {
				if (settled) return;
				settled = true;
				reject(new Error(`Extraction worker exited with code ${code}.`));
			});
		});
		const onAbort = (): void => terminate();
		if (budget.signal.aborted) onAbort();
		else budget.signal.addEventListener("abort", onAbort, { once: true });
		return await budget.race(result);
	} finally {
		budget.dispose();
		terminate();
		if (termination) await termination;
	}
}
