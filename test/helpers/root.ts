/**
 * The repository root, defined once.
 *
 * `test/helpers/` sits two directories below it, so the path is arithmetic rather than a configured
 * value. It lives in its own module because the readers above it need it and two of them need each
 * other: `scan.ts` walks the checkout and `packages.ts` reads its manifests, so a root declared in
 * either would make the other import upward.
 */

import { join } from "node:path";
import { posixPath } from "./files.ts";

export const repo = posixPath(join(import.meta.dir, "..", ".."));
