# The kinds a design is made of

A design is one or more of six kinds, and most changes are two of them: a screen that stores
something is visual and data; a new command that reports progress is structural and visual. Read
the kinds to decide what to ask, what to draw and what to prove. They are a reading list, not a
form to fill.

| Kind | What it decides | Forces it answers to | What it owes |
|---|---|---|---|
| structural | components, boundaries, who reaches whom | layering, size bars, ownership, the existing pattern | the edge list drawn, each component's home |
| visual | the frame a person reads | design-system roles, marks, columns, contrast, the themes | one sketch per state, roles and marks by name |
| interaction | verbs, keys, flows, what a refusal says | the surface's existing keys, one vocabulary, reversibility | a state → key → outcome table and the sentences |
| interface | a tool, function, route or event signature | the always-on cost, the project's naming, compatibility | the delta, and what it costs |
| data | what is stored, where, for how long | lifetime, migration, one owner, restart and resume | the record's shape and its migration |
| content | which page owns which words, and for whom | one doc per audience, the template, the reader | the page, its rows, its reader |

## The forces, by class

| Force | What it decides | Where the project's instance lives | If the project has none |
|---|---|---|---|
| compatibility | what must not break | its docs, its public surface, its versions | name the promise you keep anyway |
| stored state | what survives a restart, a resume, a second machine | its schema, its stores, its replay tests | say that nothing is stored, or that it is |
| always-on cost | what every request pays | its prompt, its schemas, its bundle budget | measure what you add, and say the number |
| bars | the size, shape and naming limits | its instructions, its ratchets, its gates | compare with the code around it, and say so |
| access | contrast, keyboard paths, narrow widths, themes | its design system and its accessibility tests | name the three states you checked |
| failure | what must not happen when it breaks | its error surfaces, its refusals, its retries | name each failure path and its outcome |
| budget | effort, review cost, what becomes harder next | its plan, its board, its release cadence | state what this costs to undo |

A force with no source is `assumed`: write it, mark it, and let the reader argue with it. Never
import a threshold from another project, and never invent a number the project did not choose.

## Prior art, and what each read proves

- **The module or screen that already solves this class of problem.** `path:line`, and what would
  have to change there — the best design is often "extend that one", and the second is "split it
  first".
- **The sibling surface.** The shape a neighbouring feature chose, and whether its reasons still
  hold: a pattern copied with its reason is a pattern; copied without one, it is a coincidence.
- **The pattern the code repeats.** Three copies of a thing are the argument for a shared one, and
  one copy is the argument against.
- **A parked card, a closed issue, an earlier attempt.** Its stated reason is evidence: a design
  that ignores it repeats the mistake, and one that answers it is already better than the last.
- **Its tests.** What the project already promises, in the place the promise is enforced — which
  is also where the design's own proof will go.
