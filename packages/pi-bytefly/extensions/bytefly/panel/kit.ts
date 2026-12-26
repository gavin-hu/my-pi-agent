/**
 * What `/bytefly` needs once it opens, and nothing a start needs.
 *
 * The settings listing, its prices, and the theme names are read only when the
 * command runs, so they are imported here — behind one dynamic `import()` in
 * `commands.ts` — rather than in the registration graph every entry pays on every
 * start.
 */

/** The pending sentences the confirm and the refusal notice read, loaded with the kit. */
export { applyPending } from "../settings/pending.ts";
export { formatSettingsListing } from "./format.ts";
export { pricesReport } from "./prices.ts";
export { shippedThemeNames } from "../settings/themes.ts";
