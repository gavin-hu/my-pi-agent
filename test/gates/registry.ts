/**
 * The package-level laws, as one list.
 *
 * No logic lives here, and that is the point: a law is a module under `test/gates/rules/`, this file
 * imports it and puts it in `LAWS`, and `laws.test.ts` runs two loops over the result. A new law is
 * one export plus one line here — it cannot skip the case that proves it bites, because that case is
 * the loop and not a copy beside the law.
 *
 * The list is sorted by id so a diff shows a law arriving where a reader looks for it, and
 * `laws.test.ts` fails an unsorted or duplicated list.
 */

import type { Law } from "./law.ts";
import { browserBudget } from "./rules/browser-budget.ts";
import { caseBudget } from "./rules/case-budget.ts";
import { changelogNotes } from "./rules/changelog-notes.ts";
import { configDocs } from "./rules/config-docs.ts";
import { conventions } from "./rules/conventions.ts";
import { deferrals } from "./rules/deferrals.ts";
import { docCounts } from "./rules/doc-counts.ts";
import { docLinks } from "./rules/doc-links.ts";
import { docsRowText } from "./rules/docs-row-text.ts";
import { docTables } from "./rules/doc-tables.ts";
import { docsParity } from "./rules/docs-parity.ts";
import { domReads } from "./rules/dom-reads.ts";
import { drift } from "./rules/drift.ts";
import { entryBudget } from "./rules/entry-budget.ts";
import { fixtures } from "./rules/fixtures.ts";
import { heroAlt } from "./rules/hero-alt.ts";
import { importCycles } from "./rules/import-cycles.ts";
import { installRowsLaw } from "./rules/install-rows.ts";
import { layout } from "./rules/layout.ts";
import { libIndex } from "./rules/lib-index.ts";
import { moduleSizes } from "./rules/module-sizes.ts";
import { names } from "./rules/names.ts";
import { nextSkill } from "./rules/next-skill.ts";
import { noMeasure } from "./rules/no-measure.ts";
import { packages } from "./rules/packages.ts";
import { packaging } from "./rules/packaging.ts";
import { pageShell } from "./rules/page-shell.ts";
import { paletteCopies } from "./rules/palette-copies.ts";
import { paletteDistinctness } from "./rules/palette-distinctness.ts";
import { planStart } from "./rules/plan-start.ts";
import { planVerbs } from "./rules/plan-verbs.ts";
import { previewSkill } from "./rules/preview-skill.ts";
import { refactorSkill } from "./rules/refactor-skill.ts";
import { scriptsSurface } from "./rules/scripts-surface.ts";
import { sharedHome } from "./rules/shared-home.ts";
import { skillBank } from "./rules/skill-bank.ts";
import { skillDocs } from "./rules/skill-docs.ts";
import { suiteSizes } from "./rules/suite-sizes.ts";
import { testDocs } from "./rules/test-docs.ts";
import { testOwnership } from "./rules/test-ownership.ts";
import { themeRamp } from "./rules/theme-ramp.ts";
import { toolActivation } from "./rules/tool-activation.ts";
import { tuiExpandKey } from "./rules/tui-expand-key.ts";
import { tuiFocusGetter } from "./rules/tui-focus-getter.ts";
import { tuiFrameCall } from "./rules/tui-frame-call.ts";
import { tuiRendererReuse } from "./rules/tui-renderer-reuse.ts";
import { tuiToolBudget } from "./rules/tui-tool-budget.ts";

/** Every law, sorted by id. */
export const LAWS: readonly Law[] = [
	browserBudget,
	caseBudget,
	changelogNotes,
	configDocs,
	conventions,
	deferrals,
	docCounts,
	docLinks,
	docTables,
	docsParity,
	docsRowText,
	domReads,
	drift,
	entryBudget,
	fixtures,
	heroAlt,
	importCycles,
	installRowsLaw,
	layout,
	libIndex,
	moduleSizes,
	names,
	nextSkill,
	noMeasure,
	packages,
	packaging,
	pageShell,
	paletteCopies,
	paletteDistinctness,
	planStart,
	planVerbs,
	previewSkill,
	refactorSkill,
	scriptsSurface,
	sharedHome,
	skillBank,
	skillDocs,
	suiteSizes,
	testDocs,
	testOwnership,
	themeRamp,
	toolActivation,
	tuiExpandKey,
	tuiFocusGetter,
	tuiFrameCall,
	tuiRendererReuse,
	tuiToolBudget,
];
