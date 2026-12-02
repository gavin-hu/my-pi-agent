/**
 * The daemon as a program: a store directory in, one bound socket out.
 *
 * This file is spawned, not imported, so it takes its store from the first argument or from
 * `PI_JOB_STORE`, publishes the pid file, and waits. It reaches for no host module — a daemon that
 * needed Pi installed to hold a child would be a second kind of dependency for one process — so the
 * only seams it names are the process's own: a signal, and the store it was handed.
 *
 * Being the program entry is decided by comparing `process.argv[1]` with this module's own path
 * rather than by `import.meta.main`, which not every runtime that reads this file offers.
 */

import { readFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DAEMON_LIMITS, createDaemon } from "./server.ts";

/** The variable a launcher sets instead of passing the store as an argument. */
export const STORE_ENV = "PI_JOB_STORE";

/** Where the store directory is: the argument first, then the environment, resolved either way. */
export function storeDirOf(argv: readonly string[], env: NodeJS.ProcessEnv): string | undefined {
	const named = argv[2] ?? "";
	if (named !== "") return resolve(named);
	const fromEnv = env[STORE_ENV] ?? "";
	return fromEnv === "" ? undefined : resolve(fromEnv);
}

/** Whether this module is the program being run. */
export function isDirectRun(argv: readonly string[], moduleUrl: string): boolean {
	const entry = argv[1];
	return entry !== undefined && resolve(entry) === resolve(fileURLToPath(moduleUrl));
}

/** The build that answers: the package's own version, read beside this module. */
export function buildVersion(): string {
	try {
		const parsed: unknown = JSON.parse(readFileSync(new URL("../../../package.json", import.meta.url), "utf-8"));
		if (typeof parsed === "object" && parsed !== null && "version" in parsed && typeof parsed.version === "string") {
			return parsed.version;
		}
	} catch {
		// A package read that fails is a daemon without a version to report, not a daemon that stops:
		// the field is for a person reading `jobd.pid`, and everything else is the socket.
	}
	return "unknown";
}

/**
 * Run one store's daemon until it is signalled or has been idle long enough to leave.
 *
 * The exit code says how the process ended: 0 for a signal or an idle exit, 1 when the store could
 * not be taken, and 2 for a command line that named no store at all.
 */
export async function main(argv: readonly string[], env: NodeJS.ProcessEnv): Promise<number> {
	const dir = storeDirOf(argv, env);
	if (dir === undefined) {
		process.stderr.write(`usage: ${basename(fileURLToPath(import.meta.url))} <store dir>, or set ${STORE_ENV}\n`);
		return 2;
	}
	let finish: (code: number) => void = () => undefined;
	const stopped = new Promise<number>((resolveStop) => {
		finish = resolveStop;
	});
	const daemon = createDaemon({
		dir,
		version: buildVersion(),
		limits: DAEMON_LIMITS,
		onIdle: () => finish(0),
	});
	const onSignal = (): void => finish(0);
	process.on("SIGTERM", onSignal);
	process.on("SIGINT", onSignal);
	try {
		await daemon.listen();
	} catch (error) {
		process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
		process.off("SIGTERM", onSignal);
		process.off("SIGINT", onSignal);
		await daemon.close();
		return 1;
	}
	const code = await stopped;
	process.off("SIGTERM", onSignal);
	process.off("SIGINT", onSignal);
	await daemon.close();
	return code;
}

if (isDirectRun(process.argv, import.meta.url)) {
	process.exitCode = await main(process.argv, process.env);
}
