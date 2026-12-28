/**
 * The dock leaf, deferred once for the rewind entry: both of its screens mount from a command,
 * so both command files ask this loader rather than importing the leaf a second time, and the
 * loader lives apart from either command so neither needs the other.
 */

export const loadDockSlot = () => import("@gavin-hu/pi-bytefly/lib/surface/tui/dock.ts");
