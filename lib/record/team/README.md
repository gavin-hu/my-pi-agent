# team — the chosen identity

What a session is *called*, and who else is here. [`../session/`](../session/) is the floor — the
bus's records and reads; this directory is the vocabulary above it: the key a record carries, the
take that decides a name, the retirement that outlives a row, the `team` section of `bytefly.json`,
and the rows a page draws.

The direction is one way and it is a gate (`test/layering.test.ts`): nothing here reaches
`workflow/`, an extension, or a surface. The board's records are below this rung and are reached
freely — a card, a contract, a signature — so the seat's lease, the round's words and the membership
table sit here rather than in either extension that prints them (#1553).

| Module | Responsibility |
|---|---|
| [`teammate.ts`](./teammate.ts) | The team's key on a session record, and the row projection it makes. |
| [`name.ts`](./name.ts) | The take: which name a session answers to, and the pool it draws from. |
| [`retirement.ts`](./retirement.ts) | The retirement document: its shape, its parser, its path. |
| [`team-retired.ts`](./team-retired.ts) | The retirement a build before `retirement.ts` wrote, read so a name it barred stays barred. |
| [`standings-legacy.ts`](./standings-legacy.ts) | The old store's `standings` upgrade, run by the one door that names a session. |
| [`join.ts`](./join.ts) | Membership: `onTeam`, `joinTeam`, `namePool`, `membershipAt`, and the tool offer that spends the same fact. |
| [`seat.ts`](./seat.ts) | The seat's lease: its record, its four verbs under the board's lock, and the refusals they answer with. |
| [`who.ts`](./who.ts) | What a session is called: `SessionName`, `wordOf`, `actorOf`, and `whoAt` over its seams. |
| [`round-text.ts`](./round-text.ts) | What the round and a card's row print: the round's lines, its tallies, its history. |
| [`tab.ts`](./tab.ts) | The Team tab's rows and the part of a frame's signature they own. |

### teammate.ts

The key. `TEAM_KEY` is spelled here and nowhere else, `teammateOf` narrows a record's opaque block to
the one field a build understands, and `teamPatch` is the only producer of the block a register
writes — one owner per fact, so the bus stores the envelope and never learns a key.

### name.ts

The take: which name a session answers to, decided before any record is written. The name this session
already wears while no older live claim answers to it too, the name a person typed, or the first name
the project's list leaves free — and a refusal in the words the door prints. `Wearer` is one live
record's claim and `wearerOf` settles
two claims on one name by the record's start time and then its id, so a `--take`, a sync client or two
panes drawing one name still leave exactly one session holding it, and the loser re-takes at its next
register. `freeNames` reads the same three sets the draw does, so a join's printed pool cannot offer a
name a take would refuse.

### retirement.ts

The names a person retired, as board state: `<board>/team.json`, beside `seat.json`, holding a reason,
a person to ask and the moment. It is the one name that outlives the sessions that wore it, because it
is a decision rather than a session fact. `retireName` is one locked write, and
both refuse a record this build cannot read — debris is never repaired into "nothing is retired". What
is *worn* is handed in: whether a retired name is still in use is the roster's answer, not this file's.

### tab.ts

The Team tab's rows, split out of `view.ts` when the frame's owner rows had to carry an `id` beside
their label (#925): that file is named at the module bar and may only fall, and who is here, what to
call them and when a repaint is owed is a behaviour of its own. `teammatesOf` turns a `TeammateRow`
into a `ViewTeammate` — the team's `name` from the slot the caller read, the bus's `label` beside it,
the state `rosterStateOf` answers, and the `lead` mark compared against the lease's holder id — and
`rosterSignature` is the part of a frame's signature that moves when a teammate joins, goes quiet or
is owed a letter. `refusedSuffix` is the fragment it shares with the queue's half of the signature.
