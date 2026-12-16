# team — the chosen identity

What a session is *called*, and who else is here. [`../session/`](../session/) is the floor — the
bus's records and reads; this directory is the vocabulary above it: the key a record carries and the
round's layout. The seat's lease, the retirement document, the legacy retirement/store readers and
the human queue are team-entry modules now, under `packages/pi-bytefly-team/extensions/team/` (#1824).

The direction is one way and it is a gate (`test/layering.test.ts`): nothing here reaches
`workflow/`, an extension, or a surface. The board's records are below this rung and are reached
freely — a card, a contract, a signature.

What the *extension* answers with — the take, the membership table, the roster's words and the tab's
rows — moved into `packages/pi-bytefly-team` once the shared-home law counted roots rather than
scripts (#1696). Their notes are kept below so the rule they state is not lost with the file.

| Module | Responsibility |
|---|---|
| [`teammate.ts`](./teammate.ts) | The team's key on a session record and the name read from it. |
| [`root.ts`](./root.ts) | One root's layout, including `TEAM_FILE`, `SEAT_FILE`, `LEGACY_DIR`, `LEGACY_DONE_DIR`, and the `escalations/` ledger directory composed from `board/escalation.ts`. |

### teammate.ts

The key. `TEAM_KEY` is spelled here and nowhere else and `teammateOf` narrows a record's opaque block
to the one field a build understands. The patch and row projection (`teamPatch`, `namedRows`,
`displayName`, `wordFor`, `labelOf`) moved into `extensions/team/roster/name.ts` (#1825) — one owner
per fact, so the bus stores the envelope and never learns a key.

### The take, now `extensions/team/roster/name.ts`

The take's module also holds the team's patch and row-naming helpers over the key above: `teamPatch`
is the only producer of the block a register writes, and `namedRows`/`displayName`/`wordFor`/
`labelOf` are the one bodies a surface names a session by (#1825).

The take: which name a session answers to, decided before any record is written. The name this session
already wears while no older live claim answers to it too, the name a person typed, or the first name
the project's list leaves free — and a refusal in the words the door prints. `Wearer` is one live
record's claim and `wearerOf` settles
two claims on one name by the record's start time and then its id, so a `--take`, a sync client or two
panes drawing one name still leave exactly one session holding it, and the loser re-takes at its next
register. `freeNames` reads the same three sets the draw does, so a join's printed pool cannot offer a
name a take would refuse.

### The tab's rows, now `extensions/team/roster/tab.ts`

The Team tab's rows, split out of `view.ts` when the frame's owner rows had to carry an `id` beside
their label (#925): that file is named at the module bar and may only fall, and who is here, what to
call them and when a repaint is owed is a behaviour of its own. `teammatesOf` turns a `TeammateRow`
into a `ViewTeammate` — the team's `name` from the slot the caller read, the bus's `label` beside it,
the state `rosterStateOf` answers, and the `lead` mark compared against the lease's holder id — and
`rosterSignature` is the part of a frame's signature that moves when a teammate joins, goes quiet or
is owed a letter. `refusedSuffix` is the fragment it shares with the queue's half of the signature.
