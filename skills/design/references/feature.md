# What a person can do, before what builds it

`The feature` is the first section of the document because it is the first thing a reader can judge: what a
person can now do that they could not, and what happens when it does not go their way. A design that starts
at the mechanism is a design nobody approved the outcome of.

## The flow

- Three to six numbered steps, each one an actor doing something a person could watch happen.
- The happy path only. A branch is a state, and states have their own table.
- No component names: if a step needs one to be true, the step is describing the mechanism and belongs in
  `Shape`.

## The states, and what each one owes

| State | The document says |
|---|---|
| empty | what a first-time reader sees, and the one action offered |
| loading | what is shown while waiting, and what happens if it is slow |
| partial | what arrives first, and what can be done with it before the rest |
| error | the message, who may retry, and what survives the retry |
| permission-denied | who is refused, and what they see instead of the control |
| long | a hundred rows, a long name, a pasted wall of text |

**Recovery in the product.** For the states that leave a person stuck, name how they get out: retry, undo,
or the support path and what support does. A table that stops at `error` hands the most-read half of the
feature to whoever answers the ticket.

## An acceptance criterion

- Observable from outside: a person who did not write it can watch it hold.
- One line, no adjective, no "as designed": `the panel wraps under its column at the floor width` is a
  criterion; `the panel reads well` is a wish.
- Three to seven of them. One is a demo, ten is a test plan.

## What this section does not say

- No internal name, no table name, no service name.
- No non-goal that only an engineer would raise: that belongs in `Not doing`.
- What a person would reasonably expect and will not get, which is the list that stops a review from
  re-litigating scope.
