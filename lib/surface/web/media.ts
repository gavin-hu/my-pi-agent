/**
 * What the reader's device says, and the kit's one vocabulary for asking it.
 *
 * A query is a literal — CSS variables cannot drive one — so two pages that each spell the same
 * preference are two chances to word it differently. The two every page answers are shipped as
 * {@link WEB_MEDIA_CSS}, laid down once; the three a page asks only where it applies are the
 * builders below, so the query text has one home and a page passes the rules, not the wording.
 */

export const WEB_MEDIA_CSS = `/* A printed page is not a viewport: the shell un-constrains, its chrome goes,
   and the panes stop scrolling so the document prints whole. */
@media print{
.bf-app,.bf-app__body,.bf-app__main,.bf-app__sidebar,.bf-panel{display:block!important;height:auto!important;min-height:0!important;max-height:none!important;overflow:visible!important}
.bf-app__head,.bf-app__sidebar,.bf-app__foot,.bf-gauge,.skip,.bf-dialog{display:none!important}
.bf-app__head{position:static!important;border:0!important}
.bf-app__main{padding:0!important}
}
/* Windows High Contrast replaces colour but not a drawn control, so the one
   hand-drawn box names a system colour and the ring stays visible. A filled
   strip's pressed place is a background and nothing else, so it names the
   system's own selection pair rather than losing its state to the theme. */
@media (forced-colors:active){
a{color:LinkText}
:focus-visible{outline-color:CanvasText}
.bf-md .md-check{border-color:CanvasText}
.bf-md .md-check:checked{forced-color-adjust:none;background:Highlight;border-color:Highlight}
.bf-tabs--fill .bf-tabs__item:where([aria-pressed="true"],[aria-selected="true"]){forced-color-adjust:none;background:Highlight;color:HighlightText}
}`;

/** One query and the rules a page gives it, wrapped the one way. */
function answer(query: string, rules: string): string {
	return `@media (${query}){\n${rules}\n}`;
}

/** Rules for a reader who asked their system for less motion, or for none. */
export function reducedMotion(rules: string): string {
	return answer("prefers-reduced-motion: reduce", rules);
}

/** Rules that only move where the reader's system has not asked for less motion. */
export function motionAllowed(rules: string): string {
	return answer("prefers-reduced-motion:no-preference", rules);
}

/** Rules for a finger rather than a mouse: a target a thumb can hit at any window width. */
export function coarsePointer(rules: string): string {
	return answer("pointer:coarse", rules);
}

/** Rules for a device with no hover at all, where an affordance revealed on hover never appears. */
export function hoverless(rules: string): string {
	return answer("hover:none", rules);
}
