/**
 * One section's words, as `sectionSignature` hashes them.
 *
 * The reading lives in `lib/record/plans/text.ts`: `board` hashes the plan a contract was approved
 * against with the same words, and the two entries may not import each other, so the one reading
 * is in `lib/` and this is the plan's name for it. The module is small and pure, so it rides the
 * scanner's import graph rather than a module-scope await.
 */

import { planWords, plainInline } from "@gavin-hu/pi-bytefly/lib/record/plans/text.ts";

export { planWords as sectionWords, plainInline };
