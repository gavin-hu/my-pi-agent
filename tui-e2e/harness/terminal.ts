/**
 * The headless Terminal double: the size, input dispatch, resize and writes a `TuiAltScreen` needs.
 */

import type { Terminal } from "@earendil-works/pi-tui";

export class HeadlessTerminal implements Terminal {
	private columnsValue: number;
	private rowsValue: number;
	private input: ((data: string) => void) | undefined;
	private resizeHandler: (() => void) | undefined;
	private started = false;
	private readonly output: string[] = [];

	constructor(options: { columns: number; rows: number }) {
		this.columnsValue = options.columns;
		this.rowsValue = options.rows;
	}

	get columns(): number {
		return this.columnsValue;
	}

	get rows(): number {
		return this.rowsValue;
	}

	get kittyProtocolActive(): boolean {
		return false;
	}

	get running(): boolean {
		return this.started;
	}

	start(onInput: (data: string) => void, onResize: () => void): void {
		this.input = onInput;
		this.resizeHandler = onResize;
		this.started = true;
	}

	stop(): void {
		this.started = false;
	}

	async drainInput(_maxMs?: number, _idleMs?: number): Promise<void> {}

	write(data: string): void {
		this.output.push(data);
	}

	/** Everything the renderer wrote, for a probe that needs the raw stream. */
	writes(): readonly string[] {
		return this.output;
	}

	/** Send a key sequence to the running TUI's input handler. */
	send(data: string): void {
		if (!this.running) throw new Error("the headless terminal is not started");
		this.input?.(data);
	}

	/** Change the terminal's size and tell the running TUI, as a terminal resize does. */
	resize(columns: number, rows: number): void {
		this.columnsValue = columns;
		this.rowsValue = rows;
		this.resizeHandler?.();
	}

	moveBy(_lines: number): void {}
	hideCursor(): void {}
	showCursor(): void {}
	clearLine(): void {}
	clearFromCursor(): void {}
	clearScreen(): void {}
	setTitle(_title: string): void {}
	setProgress(_active: boolean): void {}
	setProgramStatus(): void {}
}
