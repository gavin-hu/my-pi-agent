# board — the team pack's card record and store

[`../session/`](../session/) is the bus record layer's home. This directory is the board's record and
store: what a card is, what it promises, who signed it, the files a board is made of, and the round's one
root (`root.ts`, `open.ts`). The id allocator, board write lock and card writer live here too (#1824),
as do the escalation ledger I/O and the interventions report under [`../escalation/`](../escalation/)
(#1825). The team's key on a session record is [`../roster/teammate.ts`](../roster/teammate.ts).

The board, round and bus records live here in the team pack, not in base; base names none of them, and
`packages/pi-bytefly/extensions/pack-boundary.test.ts` holds that boundary with an empty allowlist. This
pack contributes its tools' policy effects and verb tables, its settings rows, its readiness row and its
artifact provider to base over `pi.events`; with the team pack absent base runs solo without a board,
and those rows, cells and doors are absent. The board and both round tools belong to team mode:
`/team join` activates them, and `/team leave` withdraws them.

The direction is one way: nothing here reaches an extension or a surface. The one exception is base's
shared identity module
[`record/session/who.ts`](../../../../pi-bytefly/lib/record/session/who.ts), whose words the signature's
record compares (`sign.ts`) and the settings read a team's names with (`settings.ts`) — a label is one
word in the tree, and a second copy of the rule that compares two would be a second answer.

| Module | Responsibility |
|---|---|
| [`card.ts`](./card.ts) | The card's record: its shape, the field caps, the `normalize*` boundary, and `isCard`. |
| [`contract.ts`](./contract.ts) | The four lines a card promises, the actor a write is made as, and the words a sign says. |
| [`lane.ts`](./lane.ts) | The five lanes as data, and the block a card carries in `blocked`. |
| [`escalation.ts`](./escalation.ts) | The escalation reason codes and the mark a park carries. |
| [`mark.ts`](./mark.ts) | What kind of work a card is, how urgent it is, and whether it breaks an existing user. |
| [`path.ts`](./path.ts) | Every file name in a board's directory, and the lock's own place outside it. |
| [`pile.ts`](./pile.ts) | Reading: one file's gate, and the pile a board is. |
| [`settings.ts`](./settings.ts) | The `board`, `pen` and `team` sections of `bytefly.json`, and the shape each setting is read into. |
| [`sign.ts`](./sign.ts) | The signature's record, who may write one, and which one still speaks. |
| [`root.ts`](./root.ts) | The round's one root: `TEAM_DIR_NAME`, `TEAM_FILE`, `SEAT_FILE`, `PAGE_FILE`, `DISPATCH_FILE`, `TeamPaths`/`teamPaths`, `teamDirFor`, `roundDirBesidePlans`, `adoptionSources` and its adopt entries. |
| [`open.ts`](./open.ts) | Opening it, with its `repo` seam: `openTeamStore`, `TeamLocation`, `TeamRepo`, `OpenTeamOptions`, `teamNeedsGit`/`teamNeedsGitOnPath`/`teamGitRefusal`. |
| [`types.ts`](./types.ts) | The record's shared shapes leaf: `Card` fields, `Actor`, `Contract`, `SignRecord`, `Handoff`, `CardLanding` and the lane/mark unions. |
| [`verification.ts`](./verification.ts) | The run a sign records: `Verification`, `isVerification`, `optionalText` and `SizeGatesOutcome`, with no execution. |
| [`links.ts`](./links.ts) | The dependency graph over `BoardIndex`: blockers, dependents, `wouldCycle`, `waitingOn`, `readiedBy`, `normalizeDepends`. |
| [`round.ts`](./round.ts) | The lead's rollup: `RoundGroup`/`RoundSummary`/`buildRound`, the gate words `gateOf`/`GATES`, and the page's `DECISION_*_JS`. |
| [`pair.ts`](./pair.ts) | A sign's commit/tree pair: `commitAndTree` in one `git rev-parse`, `treeOfCommit`, `pairRefusal`. |
| [`id.ts`](./id.ts) | The card-id allocator: `nextCardId`, the counter file `NEXT_ID_FILE` beside the cards. |
| [`lock.ts`](./lock.ts) | The board write lock: `lockBoard`, `lockPathFor`, `RECORD_LOCK_NAME`, `writerOf` and `LockOptions`. |
| [`record-write.ts`](./record-write.ts) | The replicated-record write protocol: `RecordFile`, `publishRecord`, `underBoardLock`, proof and restore of the written bytes. |
| [`write.ts`](./write.ts) | One card file's bytes and publication: `serialize`, `writeCardFile`, `publishCard`, `writeEnded`, `moveCard`, `renameInto`, `removeIfProven`. |

### card.ts

The shape one card file holds, the caps a write is held to, and the parser that decides whether a file on
disk is still a card: `Card`, `CardOwner`, `CardNote`, `CardTransition` and the `EndedCard` a dropped card
becomes, with
`CARD_VERSION` / `SUPPORTED_VERSIONS` / `ENDED_VERSION` saying which build wrote what and `MAX_TITLE` …
`MAX_DEPENDS` the caps. The `normalize*` boundary is what a model's arguments pass — `normalizeTitle`,
`normalizePathHints` (hints, never claims), `normalizeNote`, `normalizePlanPath`, `normalizeCardId` — and
each answers `{ error }` instead of throwing, because a bad argument is a refusal a
reader can act on rather than a crash.

Three rules are here because two surfaces need each and a second copy would be a second answer:
`matchesQuery` with `MATCH_RANK_JS` (the `list` query and the page's filter box), `holds` with `cardRef`
/ `signatureOf` / `cardRefOf` (naming a card, and noticing that it changed), and `dependsOf` with
`laneSince`. The id's *spelling* is here too — `canonicalCardId`, `normalizeCardId`, `cardRef`, `cardArg` —
while the allocator is `./id.ts`'s: the record owns how a caller names one, the
counter owns which number is next.

It must not drift from [`pile.ts`](./pile.ts): this module decides the shape every read is held to,
`pile.ts` maps an older file onto it, and `SUPPORTED_VERSIONS` is the one list both read. It sits under
the 600-line bar, so it stays one module: the split into `note.ts` — the notes, their cap and their two
normalizers — is declined, because one more floor module is one more node the `board` entry evaluates at
registration, and `scripts/entry-graph.test.ts` caps each entry's static closure. The block left instead, when a trim was
owed, because
[`lane.ts`](./lane.ts)'s table is one every entry holding a card already pays.

### contract.ts

What a card promises before it may be executed, and the actors a write is made as. `Contract` is `goal`,
`acceptance`, `scopeOut` and `verify`; `CONTRACT_LINES` is every line a complete contract states while
`CONTRACT_FIELDS` is the keys `isContract` requires — the fourth is not one, because a contract stored
before `verify` was required has no such key and must still read. The plan file says how and the contract
says what and why, so a session picking a card up does not renegotiate it and one finishing it is checked
against something it did not write. `mergedContract` drops the sign when an edited line arrives, and
`missingContractFields` / `contractComplete` / `contractApproved` are the gate `card/steps.ts` asks;
`normalizeContractField` and `normalizeInstruction` are the two boundaries a model's arguments pass.

The rest is who writes and what a sign says: `Actor`, the `Verification` and `Handoff` records with
`isVerification` / `isHandoff` / `isTold`, and `SIGN_WORDS` / `TELL_FIELDS` — the sentences a refusal
and a notice print, stated beside the sign they are about so `card/signs.ts` and `card/lead.ts` say them rather than
spell them again. `signNext` appends the independent-reviewer clause to a plain review's presentation. It must not drift from [`sign.ts`](./sign.ts), which holds the record and the readers of
"which sign still speaks", nor from `card/steps.ts`, whose gates read the two lists here.

### lane.ts

The five lanes as data — `LANES` / `Lane` / `isLane` — and the one fact the record holds about the
`blocked` lane: `CardBlock` (a kind, and the sentence a person reads), `BLOCKERS` / `BlockerKind`,
`MAX_BLOCKED`, `normalizeBlock` for a `move`'s `blocker` / `blockedBy`, `blockFields`, and `isBlock`, which
`isCard` applies. `OWNERLESS_LANES` is the pool, stated here because it is the record's own invariant: the
lane nobody holds is the card no session owns, so `isCard`'s ownership check needs no rule module, and
`card/steps.ts` derives its `ownerless` flag from this set rather than restating it.

What a lane *prints*, and where it may go, are not here: `card/tone.ts` holds the word and the colour,
and `card/steps.ts` the moves with the gates in front of them. This module is the record's half,
and the block is the one record the domain's move table requires of a card.

### mark.ts

What kind of work a card is (`type`), how urgent (`priority`), and whether it breaks an existing user
(`breaking`) — the three markers a changelog line and a lane's order answer. `CARD_TYPES` is the closed
table and `normalizeType` refuses anything else rather than defaulting to a kind nobody chose;
`normalizeBreaking` takes a boolean and `breakingOf` reads an absent marker as not breaking; `PRIORITIES`
with `DEFAULT_PRIORITY`, `normalizePriority`, `priorityOf` and `priorityRank` decide the lane's first key
after the lane itself. Only the priority has a meaning when absent — a card is ordinary until somebody says
otherwise — because a default kind would put a word on a face nobody wrote.

`Skip` — the file a pile refused, and why — is declared here and filled by [`pile.ts`](./pile.ts), because
it is the record of a refusal rather than its sentence: `card/skipped.ts` words it. It must not drift
from [`card.ts`](./card.ts), which holds the three fields and imports the types: this module owns the
tables and the boundary, the record owns the shape.

### path.ts

Every name in a board's directory — `<agent-dir>/repos/<id>/team/cards/0004.json` — as data:
`BOARD_DIR_NAME`, `CARDS_DIR_NAME`, `ENDED_DIR_NAME`, `ARCHIVE_DIR_NAME`, `NEXT_ID_FILE`, `boardPaths`,
`boardDirFor` and `fileNameFor`, plus `presenceDirFor` for the one place outside the store a board keeps
state. `cards/` is the board, `archive/` is where a finished card is set aside, `ended/` keeps a `drop`'s
record alone, and the counter beside them is named here beside them; the allocator that opens it lives in
`./id.ts`.

Nothing is opened, stat'd or written here, which is why the floor's modules can agree about the layout
without any of them reading the disk. The names it does not spell are the card writer's bytes
(`./write.ts`). The lock's directory is this machine's — keyed like every other
per-repository location, so a worktree and its checkout reach one lock, and outside the shared store so a
peer on another machine is not mistaken for a local holder.

### pile.ts

The one gate a card file read passes, and the pile a board is. `readCard` maps every version this build can
read onto the current record — a v1 file's `status`, `plan` and `blockedBy`/`blocker` become `lane`,
`planPath` and `blocked` — and stamps `CARD_VERSION`; the map is read-time only, so no file is rewritten
and a board full of older cards reads as a board rather than as a pile of refusals. `scanPile` is the
directory: one read per card file, on the bound `lib/pool.ts` sets, answering the cards, the files it
refused (`Skip`) and the bytes they occupy, so a page's frame reads the board once. `readCardFile`,
`readdirSafe` and `sortForLane` are its pieces.

It must not drift from [`card.ts`](./card.ts): `isCard` and `SUPPORTED_VERSIONS` decide what is a card, and
this module decides what an older file becomes. It must not drift from `card/door.ts` either, which
writes: a file is opened here to be read, and nowhere else.

### settings.ts

The `team` section of `bytefly.json`, and the shape and default each setting is read into: `TeamConfig`
carries `names`, `wip` (`WipLimits` with `DEFAULT_WIP` and `MAX_WIP`), `pen` (`BoardAuthority` /
`DEFAULT_AUTHORITY` / `normalizeAuthority`),
`contract` (`ContractRule` defaults, closed), `land` (`mode` only; the repository's check command is
base's neutral `project.check`, read through `card/gate.ts`), `lock` (`TeamLockConfig`, waitMs
clamped 50..10000, 750 default) and `mail` (`TeamMailConfig`, minutes). `DEFAULT_TEAM_CONFIG`, `MAX_TEAMMATES`, `normalizeTeamConfig` and
`readTeamConfig` are the section's face, with `effectiveAuthority` clamping a card's
contract under the board's ceiling. A missing key keeps its default and every number is clamped, so a typo
cannot freeze a board; a stated team replaces the list whole, `[]` included, because that is a project
saying nobody is on its team.

The arithmetic is not here: `card/limits.ts` spends a limit and words its refusal, and
`card/config.ts` flattens the section for a store. This module is the reader — the floor's, so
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
`card/signs.ts` (the ask and the presentation a person answers) nor `card/lead.ts` (the ladder that
refuses one): those are above it and say their own sentences.

### types.ts

The record's shared shapes leaf: the `Card` fields, `Actor`, `Contract`, `SignRecord`, `Handoff`,
`CardLanding` and the lane/mark unions every record and gate module reads. Keeping them here lets the
record, lane, contract, settings and sign modules depend on the shapes without guarding each other's
fields in both directions. It must not drift from [`card.ts`](./card.ts), which owns the record's parser
and caps, nor from [`verification.ts`](./verification.ts), which owns the verification shape.

### verification.ts

The run a sign records: `Verification` is the evidence of one execution of the contract's acceptance
command, with `isVerification` refusing a record this build could not have written. `optionalText` and
`SizeGatesOutcome` serve the same record guard. Nothing here executes anything or decides whether a run
is green: the contract and signs own the gates. It sits at the floor so
[`contract.ts`](./contract.ts), [`sign.ts`](./sign.ts) and [`card.ts`](./card.ts) do not import each
other's values.

### links.ts

The dependency graph, answered over an index of the whole board rather than per card: `BoardIndex` and
`indexOf`, `blockersOf`, `dependentsOf`, `wouldCycle`, `waitingOn`, `readiedBy`, `dependedOn`,
`normalizeDepends`, `lanesText` and the dependent indexes. A link is one id in the waiting card's own
file and the reverse edge is never stored. Pure: no I/O, no clock and no state. It must not drift from
[`card.ts`](./card.ts), which owns the link field and its caps, nor from `card/rules.ts`, whose gates
read the same answers.

### round.ts

The lead's rollup computed from the cards alone: `RoundGroup`, `RoundSummary` and `buildRound` answer
what `card list` with `round: true` returns and what the page's Team view draws, so the two cannot disagree.
The groups overlap on purpose; `UNTOUCHED_MS` states the age behind `untouched`. `gateOf` with `GATES`
and `DECISION_KINDS` is the one word a queue and the page's rows print, and `DECISION_LABEL_JS` /
`DECISION_RANK_JS` carry the same bodies to the page. Pure: no I/O and no clock of its own. It must not
drift from [`sign.ts`](./sign.ts), which answers which sign still speaks, nor from
`roster/round-text.ts`, which formats the rollup.

### pair.ts

The pair a sign records: `commitAndTree` reads a commit and its tree in one `git rev-parse`, so a ref
moving between calls cannot produce a contradictory pair; `treeOfCommit` asks git what tree a recorded
commit names and `pairRefusal` refuses a pair whose halves do not name each other. It owns no process,
output or bound. It must not drift from [`verification.ts`](./verification.ts), whose `Verification`
holds the pair, nor from `card/proof.ts`, which runs the landing checks.

### id.ts

The card-id allocator: `nextCardId` reads the highest card file in the pile and the `NEXT_ID_FILE`
counter (`./path.ts`'s name, re-exported here), then advances it; no state lives in memory. It is reached
with `import()` from `create`, so a board that never adds a card pays nothing for the counter's reader.
It must not drift from [`card.ts`](./card.ts), which owns the id's spelling, nor from
[`path.ts`](./path.ts), which names the counter beside the cards.

### lock.ts

One board's write lock: the file a mutation holds across the read of the board, the check it makes
against that read, and the write that follows. The unit is the board, not the card, because the rules
ask about other cards; `create` and reads take none. The exclusive create is the decision, a dead
holder is taken over rather than waited on, and takeover/release remove through `removeIfProven` so a
rival's fresh file is not unlinked. `writerOf` names the holder, `lockPathFor` keys the lock per
repository outside the shared store, and `lockBoard` is the one entry point. It must not drift from
[`write.ts`](./write.ts) for `removeIfProven` nor from `card/session.ts`, which calls it before its
suite seam.

### record-write.ts

The replicated-record write protocol shared by the seat's lease and the retired names: `publishRecord`
under `underBoardLock` takes the board lock, runs a write against the record, renames the new bytes into
place and reads them back to prove the bytes that landed are the bytes this call wrote. `RecordFile`
carries the directory, lock directory and `afterWrite` seam; `LockResult` and `PublishResult` are its
answers. It must not drift from [`lock.ts`](./lock.ts), which it enters through, nor from
[`write.ts`](./write.ts), whose `renameInto` publishes the bytes.

### write.ts

One card file's bytes and the ways one is published: `serialize` and `writeCardFile` build and write the
temp, `publishCard` hard-links a create or renames an update over the old file, `writeEnded` writes a
drop's tombstone, `moveCard` renames an archive unchanged, and `sweepTemps`/`renameInto` handle temp
sweeps and publication. `removeIfProven` is the one-instant removal window for a lock's takeover or a
card's drop. What it does not know is whether a write may happen: that is `card/door.ts`'s. It must not
drift from [`pile.ts`](./pile.ts), which reads the same files, nor from [`path.ts`](./path.ts), which
names them.

