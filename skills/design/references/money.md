# Money, and the record it leaves

Read this when a part writes money. Everything here constrains the `record` medium; none of it is a section
of its own, and a design that moves no money never opens this file.

## An amount

- **minor units and a currency**, never a float.
- A correction is a **reversal**, never an update: the wrong row stays, and the compensating row names it.

## Two clocks

- **`effectiveAt` is not `recordedAt`** — what the books say happened, and when we learned it.
- Name which one every reader of the record reads. A report reading the wrong one is wrong by a day,
  forever.

## A backfill

- A migration that touches money is **reconciled by total**, not by row count, or it is not done.
- The reconciliation runs over the same window as the backfill, and its output is kept.

## Retention

- A retention window is a **constraint, not a default**: as long as the mandate says, and longer than any
  retry window a client might use.
- The record is append-only. Nothing in it is edited in place, by a person or by a job.
