/**
 * One section's words, as `sectionSignature` hashes them.
 *
 * The reading lives in `lib/record/plans/text.ts`: `board` hashes the plan a contract was approved
 * against with the same words, and the two entries may not import each other, so the one reading
 * is in `lib/` and this is the plan's name for it.
 *
 * It is reached with a top-level `await import()` because the entry's registration graph may only
 * fall (`test/dependencies.test.ts`): the reading is needed when a section is signed, not when the
 * extension registers, and `doc/words.test.ts` holds the words it produces.
 */

const { planWords, plainInline } = await import("@gavin-hu/pi-bytefly/lib/record/plans/text.ts");

export { planWords as sectionWords, plainInline };
