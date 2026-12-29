/**
 * The web layout's viewport breakpoints, owned here so a page atom can name the same width without
 * importing the shell styles or its look.
 */

/** Viewport width, in px, at and below which the sidebar becomes a disclosure. */
export const SIDEBAR_COLLAPSE_MAX = 860;

/**
 * Viewport width, in px, at and below which the plan review's rail folds to a band.
 *
 * The review names the same number as its own collapse; the notes drawer has to know where the
 * band's row ends, because a drawer from the body's top covered it (card 1631).
 */
export const NOTES_DRAWER_MAX = 1180;
