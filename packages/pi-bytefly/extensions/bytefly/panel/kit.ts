/**
 * What `/bytefly` needs once it opens, and nothing a start needs.
 *
 * The panel's listing, its prices, and the theme names are read only when the
 * command runs, so they are imported here — behind one dynamic `import()` in
 * `commands.ts` — rather than in the registration graph every entry pays on every
 * start.
 */

/** The pending sentences the confirm and the refusal notice read, loaded with the kit. */
export { applyPending } from "../resources/pending.ts";
export { formatListing, formatSettingsListing, SKILL_NOUN } from "./format.ts";
export { buildPanelModel, buildSkillModel, extensionName, installedExtensions } from "./join.ts";
export { pricesReport } from "./prices.ts";
export { shippedThemeNames } from "../resources/themes.ts";
