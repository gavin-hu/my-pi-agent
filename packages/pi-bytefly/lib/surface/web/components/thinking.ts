/**
 * The reasoning scale: seven levels, one pill each, and the level a session is on.
 *
 * Pi's `thinkingOff`…`thinkingMax` are a *scale* rather than seven roles, and a scale is the one
 * shape a page may draw as a pill: the ends are a half of its own height, so a level never reads as
 * a chip (the badge's 4px) or an action (a button's box). The inks are the theme's own, exposed as
 * `--thinking-<level>`, and a neighbouring pair is held at least eight OKLab steps apart —
 * a scale whose steps a reader cannot see is one step.
 *
 * The current level is the one filled pill, on the accent fill with the palette's on-accent ink, so
 * a session's level is legible at a glance. Every other level is an ink on the chip plane; the
 * data-level ink rules come first so the filled rule wins the label colour at equal specificity.
 */
export const WEB_THINKING_CSS = `.bf-thinking{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:0;padding:0;list-style:none}
.bf-thinking__level{padding:1px 9px;border-radius:var(--radius-pill);background:var(--surface);box-shadow:inset 0 0 0 1px var(--inset-chip);font:var(--fw-bold) var(--fs-xs)/var(--lh-snug) var(--font-ui);color:var(--muted);white-space:nowrap}
/* Each level wears its own ink. A data-level attribute rather than a modifier per name: the seven
   steps are the theme's, and a page reads one attribute instead of seven classes. */
.bf-thinking__level[data-level="off"]{color:var(--thinking-off)}
.bf-thinking__level[data-level="minimal"]{color:var(--thinking-minimal)}
.bf-thinking__level[data-level="low"]{color:var(--thinking-low)}
.bf-thinking__level[data-level="medium"]{color:var(--thinking-medium)}
.bf-thinking__level[data-level="high"]{color:var(--thinking-high)}
.bf-thinking__level[data-level="xhigh"]{color:var(--thinking-xhigh)}
.bf-thinking__level[data-level="max"]{color:var(--thinking-max)}
/* The filled current level comes last so its label keeps on-accent over the level ink above:
   the accent fill's label is the palette's on-accent, not the mark violet. */
.bf-thinking__level[aria-current="true"]{background:var(--accent);box-shadow:none;color:var(--on-accent);font-weight:var(--fw-extrabold)}`;
