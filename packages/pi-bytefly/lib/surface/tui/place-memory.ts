/**
 * The place memory a tabbed dock screen keeps: one row id filed per place, so switching
 * away and back returns to the row the reader left rather than re-entering on the first.
 *
 * Value-only: the map lives on the instance and dies with the screen.
 */

export class PlaceMemory {
	private readonly rows = new Map<string, string>();

	/** File the row under the place being left. */
	remember(place: string, rowId: string): void {
		this.rows.set(place, rowId);
	}

	/** The row filed for the place now on screen, or undefined when it was never visited. */
	rowFor(place: string): string | undefined {
		return this.rows.get(place);
	}
}
