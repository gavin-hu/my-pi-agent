# board — the record

[`../session/`](../session/) is the floor — the bus's records, its reads and the caller contract. This
directory is the record above it: what a card is, what it promises, who signed it, and the files a board
is made of. [`../team/`](../team/) is the vocabulary above both, and [`../workflow/`](../workflow/) the
rules, doors and shapes every surface renders.

The direction is one way and it is a gate (`test/layering.test.ts`): nothing here reaches `team/`,
`workflow/`, an extension or a surface. The one exception is [`../session/who.ts`](../session/who.ts),
whose words the signature's record compares (`sign.ts`) and the settings read a team's names with
(`settings.ts`) — a label is one word in the tree, and a second copy of the rule that compares two would
be a second answer.

| Module | Responsibility |
|---|---|
| [`card.ts`](./card.ts) | The card's record: its shape, the field caps, the `normalize*` boundary, and `isCard`. |
| [`contract.ts`](./contract.ts) | The four lines a card promises, the actor a write is made as, and the words a sign says. |
| [`id.ts`](./id.ts) | The id allocator: the next number, and the counter two machines agree through. |
| [`lane.ts`](./lane.ts) | The five lanes as data, and the block a card carries in `blocked`. |
| [`escalation.ts`](./escalation.ts) | The escalation reason codes, their ledger I/O, and the interventions report. |
| [`lock.ts`](./lock.ts) | One board's write lock: the exclusive create, the wait, and the takeover. |
| [`mark.ts`](./mark.ts) | What kind of work a card is, how urgent it is, and whether it breaks an existing user. |
| [`path.ts`](./path.ts) | Every file name in a board's directory, and the lock's own place outside it. |
| [`pile.ts`](./pile.ts) | Reading: one file's gate, and the pile a board is. |
| [`settings.ts`](./settings.ts) | The `board`, `pen` and `team` sections of `bytefly.json`, and the shape each setting is read into. |
| [`sign.ts`](./sign.ts) | The signature's record, who may write one, and which one still speaks. |
| [`write.ts`](./write.ts) | Publishing one card file, and removing one only when it is proved. |

### card.ts

The shape one card file holds, the caps a write is held to, and the parser that decides whether a file on
disk is still a card: `Card`, `CardOwner`, `CardNote`, `CardTransition`, `CardShelved` (a pool card set
aside — a decision about the pool, which no lane owns) and the `EndedCard` a dropped card becomes, with
`CARD_VERSION` / `SUPPORTED_VERSIONS` / `ENDED_VERSION` saying which build wrote what and `MAX_TITLE` …
`MAX_DEPENDS` the caps. The `normalize*` boundary is what a model's arguments pass — `normalizeTitle`,
`normalizePathHints` (hints, never claims), `normalizeNote`, `normalizePlanPath`, `normalizeShelfNote`,
`normalizeCardId` — and each answers `{ error }` instead of throwing, because a bad argument is a refusal a
reader can act on rather than a crash.

Three rules are here because two surfaces need each and a second copy would be a second answer:
`matchesQuery` with `MATCHES_QUERY_JS` (the `list` query and the page's filter box), `holds` with `cardRef`
/ `signatureOf` / `cardRefOf` (naming a card, and noticing that it changed), and `dependsOf` with
`laneSince`. The id's *spelling* is here too — `canonicalCardId`, `normalizeCardId`, `cardRef`, `cardArg` —
while the allocator is [`id.ts`](./id.ts)'s: the record owns how a caller names one, the counter owns which
number is next.

It must not drift from [`pile.ts`](./pile.ts): this module decides the shape every read is held to,
`pile.ts` maps an older file onto it, and `SUPPORTED_VERSIONS` is the one list both read. **It sits at 599
of the 600-line bar**, so the next field or rule has to take a line back rather than add one: the split
into `note.ts` — the notes, their cap and their two normalizers — is declined, because one more floor
module is one more node the `board` entry evaluates at registration and its `ENTRY_BUDGET` (62, and every
row may only fall) cannot pay for it. The block left instead, when a trim was owed, because
[`lane.ts`](./lane.ts)'s table is one every entry holding a card already pays.

### contract.ts

What a card promises before it may be executed, and the actors a write is made as. `Contract` is `goal`,
`acceptance`, `scopeOut` and `verify`; `CONTRACT_LINES` is every line a complete contract states while
`CONTRACT_FIELDS` is the keys `isContract` requires — the fourth is not one, because a contract stored
before `verify` was required has no such key and must still read. The plan file says how and the contract
says what and why, so a session picking a card up does not renegotiate it and one finishing it is checked
against something it did not write. `mergedContract` drops the sign when an edited line arrives, and
`missingContractFields` / `contractComplete` / `contractApproved` are the gate `workflow/steps.ts` asks;
`normalizeContractField` and `normalizeInstruction` are the two boundaries a model's arguments pass.

The rest is who writes and what a sign says: `Actor`, the `Verification` and `Handoff` records with
`isVerification` / `isHandoff` / `isTold`, and `SIGN_WORDS` / `TELL_FIELDS` — the sentences a refusal
and a notice print, stated beside the sign they are about so `workflow/signs.ts` and `workflow/lead.ts` say them rather than
spell them again. `signNext` appends the independent-reviewer clause to a plain review's presentation. It must not drift from [`sign.ts`](./sign.ts), which holds the record and the readers of
"which sign still speaks", nor from `workflow/steps.ts`, whose gates read the two lists here.

### id.ts

The card ids a board hands out, and the counter two machines agree through: `NEXT_ID_FILE`, and
`nextCardId`, which takes the **maximum** of the counter and the highest id any pile holds — so two hosts
scanning the same directory cannot issue one number, and a losing write of a smaller value lowers nothing.
Ended and archived cards count, because a number spent is never handed out again: a note or a handoff
naming `#29` must not come to mean another feature tomorrow.

The real guard is not here: [`write.ts`](./write.ts)'s `publishCard` hard-links a temp onto the name, so
the loser of a race learns the id was taken and asks for the next one. The allocator is reached through an
`import()` from the store rather than a static edge, because `test/dependencies.test.ts` pins what each
entry evaluates and a board that has not added a card yet should not pay for the directory walk. It must
not drift from [`path.ts`](./path.ts), whose piles it scans, nor from `pile.ts`'s `CARD_FILE` — the pattern
that says which names in a pile are card files.

### lane.ts

The five lanes as data — `LANES` / `Lane` / `isLane` — and the one fact the record holds about the
`blocked` lane: `CardBlock` (a kind, and the sentence a person reads), `BLOCKERS` / `BlockerKind`,
`MAX_BLOCKED`, `normalizeBlock` for a `move`'s `blocker` / `blockedBy`, `blockFields`, and `isBlock`, which
`isCard` applies. `OWNERLESS_LANES` is the pool, stated here because it is the record's own invariant: the
lane nobody holds is the card no session owns, so `isCard`'s ownership check needs no rule module, and
`workflow/transitions.ts` derives its `ownerless` flag from this set rather than restating it.

What a lane *prints*, and where it may go, are not here: `workflow/tone.ts` holds the word and the colour,
and `workflow/transitions.ts` the moves with the gates in front of them. This module is the record's half,
and the block is the one record the domain's move table requires of a card.

### lock.ts

One board's write lock: `lockBoard` creates `<board>/.lock-board` exclusively, waits `LOCK_WAIT_MS` for a
live holder, takes over a lock older than `LOCK_STALE_MS` — a holder needs one board read and one rename,
so a file still there seconds later is a process that died inside its window — and answers the `release`
that clears it. The unit is the board, not the card: a mutation reads the whole board because the rules ask
about *other* cards — has this lane a slot, would this link close a loop, does anything wait on the card
being dropped — so a per-card lock let two writers answer one rule from two snapshots, a rule passed twice
rather than a file overwritten.

Neither removal is a plain unlink: a stat and a removal are two instants, so both the takeover and the
release go through [`write.ts`](./write.ts)'s `removeIfProven`, which proves the file it moved aside and
puts a fresh rival's back. `create` takes no lock and neither does a read. It must not drift from
[`path.ts`](./path.ts) — `presenceDirFor` is where the lock lives, on this machine and outside anything a
sync client replicates — nor from `write.ts`, which owns the removal window both callers rely on.

### mark.ts

What kind of work a card is (`type`), how urgent (`priority`), and whether it breaks an existing user
(`breaking`) — the three markers a changelog line and a lane's order answer. `CARD_TYPES` is the closed
table and `normalizeType` refuses anything else rather than defaulting to a kind nobody chose;
`normalizeBreaking` takes a boolean and `breakingOf` reads an absent marker as not breaking; `PRIORITIES`
with `DEFAULT_PRIORITY`, `normalizePriority`, `priorityOf` and `priorityRank` decide the lane's first key
after the lane itself. Only the priority has a meaning when absent — a card is ordinary until somebody says
otherwise — because a default kind would put a word on a face nobody wrote.

`Skip` — the file a pile refused, and why — is declared here and filled by [`pile.ts`](./pile.ts), because
it is the record of a refusal rather than its sentence: `workflow/skipped.ts` words it. It must not drift
from [`card.ts`](./card.ts), which holds the three fields and imports the types: this module owns the
tables and the boundary, the record owns the shape.

### path.ts

Every name in a board's directory — `<agent-dir>/board/<repo-key>/cards/0004.json` — as data:
`BOARD_DIR_NAME`, `CARDS_DIR_NAME`, `ENDED_DIR_NAME`, `ARCHIVE_DIR_NAME`, `boardPaths`, `boardDirFor` and
`fileNameFor`, plus `presenceDirFor` for the one place outside the store a board keeps state. `cards/` is
the board, `archive/` is where a finished card is set aside, `ended/` keeps a `drop`'s record alone, and the
counter beside them is [`id.ts`](./id.ts)'s.

Nothing is opened, stat'd or written here, which is why the floor's modules can agree about the layout
without any of them reading the disk. The names it does not spell: `NEXT_ID_FILE` belongs to `id.ts`,
beside the allocator that opens it, and `write.ts` names the bytes. The lock's directory is this machine's
— keyed like every other per-repository location, so a worktree and its checkout reach one lock, and
outside the shared store so a peer on another machine is not mistaken for a local holder.

### pile.ts

The one gate a card file read passes, and the pile a board is. `readCard` maps every version this build can
read onto the current record — a v1 file's `status`, `plan` and `blockedBy`/`blocker` become `lane`,
`planPath` and `blocked` — and stamps `CARD_VERSION`; the map is read-time only, so no file is rewritten
and a board full of older cards reads as a board rather than as a pile of refusals. `scanPile` is the
directory: one read per card file, on the bound `lib/pool.ts` sets, answering the cards, the files it
refused (`Skip`) and the bytes they occupy, so a page's frame reads the board once. `readCardFile`,
`readdirSafe` and `sortForLane` are its pieces.

It must not drift from [`card.ts`](./card.ts): `isCard` and `SUPPORTED_VERSIONS` decide what is a card, and
this module decides what an older file becomes. It must not drift from `workflow/door.ts` either, which
writes: a file is opened here to be read, and nowhere else.

### settings.ts

The `team` section of `bytefly.json`, and the shape and default each setting is read into: `TeamConfig`
carries `names`, `wip` (`WipLimits` with `DEFAULT_WIP` and `MAX_WIP`), `pen` (`BoardAuthority` /
`DEFAULT_AUTHORITY` / `normalizeAuthority` and `BoardWaiver` / `DEFAULT_WAIVER` / `normalizeWaiver`),
`contract` (`ContractRule` defaults, closed), `land` (`BoardGate` / `DEFAULT_GATE` / `normalizeGate`) and
`mail` (`TeamMailConfig`, minutes). `DEFAULT_TEAM_CONFIG`, `MAX_TEAMMATES`, `normalizeTeamConfig` and
`readTeamConfig` are the section's face, with `effectiveAuthority` / `effectiveWaiver` clamping a card's
contract under the board's ceiling. A missing key keeps its default and every number is clamped, so a typo
cannot freeze a board; a stated team replaces the list whole, `[]` included, because that is a project
saying nobody is on its team.

The arithmetic is not here: `workflow/limits.ts` spends a limit and words its refusal, and
`team/card/config.ts` flattens the section for a store. This module is the reader — the floor's, so
both are read downward rather than copied — and `extensions/bytefly` reads the same sections for its
settings screen, so the screen shows what the loader keeps rather than a default of its own.

### sign.ts

The signature's record: `SignRecord` / `SignKind` / `isSign`, `SignRequest` with `isSignRequest` (whose `id`
names the session that asked), and the acts a session makes — `signMark` /
`penMark` (the mark, and the `authority` it was written on: `person`, `lead`, or `reviewer` for an
independent session answering a plain review), `signedAs`, and the person at the keyboard (`PERSON_LABEL`, `PERSON_SIGN`,
`personActor`, `isPerson`), the one actor a file can name that is not a holder, so a repository worked by
one session is not stuck behind its own holder rule.

Which sign still speaks is one rule for three readers: `laneReview` asks whether this execution had one at
all, `signStale` whether the card has been written since, and `currentReview` is both — so the lead's
queue, a card's reason line and the `done` gate cannot read one stale sign two ways, and
`CURRENT_REVIEW_JS` is the same bodies as the page receives them. It must not drift from
`workflow/signs.ts` (the ask and the presentation a person answers) nor `workflow/lead.ts` (the ladder that
refuses one): those are above it and say their own sentences.

### write.ts

One card's file: the bytes it holds, the temp it is built in, and the ways one is published — never patched.
`publishCard` hard-links a temp onto the name, so a create loses to an id already taken; `writeCardFile`
renames over the old file; `writeEnded` writes the tombstone into `ended/` before `drop` removes the card,
so a crash between the two leaves an explanation rather than a card gone silently; and `moveCard` renames a
finished card into `archive/` unchanged, because the pile it lies in is the whole of what an archive means.
`renameInto`, `sweepTemps`, `serialize` and `TEMP_STALE_MS` are its pieces, and `removeIfProven` is the one
removal that is not a write of a card: it moves a file aside, has the caller prove it, and puts a fresh
rival back.

Whether a write may happen is not here: `workflow/door.ts` takes the lock, asks `applyOp`, and only then
calls one of these, so a rule that seems to need a write belongs in an operation and the store applies it
with a re-read. It must not drift from [`lock.ts`](./lock.ts), whose takeover and release are
`removeIfProven`'s two callers, nor from [`path.ts`](./path.ts), which spells every name used here.
