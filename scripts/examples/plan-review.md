# Cache the price table between runs

## Goal & Non-Goals

Stop paying a provider round trip on every start: keep the last good price table on disk, serve it
for a day, and fall back to the bundled rates when the network or the provider is down.
— not-doing: patching rows into a cached table, because the provider replaces the whole table and a merge would invent rates nobody published
— not-doing: caching anything the `price` settings decide — the currency and its precision are configuration, not a fetched fact

> [!REVIEW] Age the cache by the provider's `updatedAt` field rather than the fetch time, so an unchanged table is not refetched daily.

## Context & Reference Patterns

- The footer prices a run from a table the process fetches at startup, so a cold start waits on the
  network before it can draw.
- The table is under 40 KB, versioned by the provider, and replaced wholesale rather than patched, so
  a cache is one file and one timestamp.
- `lib/host/files.ts` is where a document is read and written; the cache keeps that seam rather than
  opening its own, so a test drives it without a real home directory.

— files: + lib/base/price-cache.ts · + lib/base/price-cache.test.ts · ~ lib/host/files.ts · ~ docs/configuration.md

## Domain Rules & State Invariants

- The bundled table is always the floor: a run with no cache, no network and no readable file prices
  exactly as it does today.
- `stale -> fresh` happens only on a fetch that returned a whole table; a failed fetch leaves the
  served table where it was.
- One writer per agent directory: the background refresh writes a temp file and renames it, so a
  reader never opens a half-written table.

## Data & Interface Contracts

- `<agent-dir>/prices.json`: `{ version, updatedAt, fetchedAt, table }` — `version` is the shape's
  number, `updatedAt` the provider's stamp, `fetchedAt` the moment it was fetched.
- `readPriceCache(path, now)` → `{ table } | undefined`, undefined for a missing file, an unreadable
  one, an unknown `version`, or a table older than a day.
- `writePriceCache(path, table, now)` → the path it wrote, or the error its rename met.
- A record whose `version` this build does not know is a miss, never a default.

## Edge Cases & Failure Modes

- The provider is down or the network is gone — guard: `readPriceCache` is asked first and the tests drive a rejecting fetch, so the fallback is a path and not an accident.
- A clock that jumps backwards makes the cache look fresh forever — guard: age by the `updatedAt` inside the file, never by the file's mtime.

> [!REVIEW] The stale refresh has to be cancellable, or a slow provider keeps the process alive after the reply is already on screen.

- A crash mid-write leaves a partial table — guard: the temp file and the rename, so the reader sees the old table or the new one.
- A cache written by an older build lacks a field the new one needs — guard: an unknown `version` is a miss, and the fixtures carry one.

> [!REVIEW] @priya: A cache written by an unknown version should be discarded outright; treating it as a miss leaves a half-parsed table on disk for the next start.

## Definition of Done

— keeps: a cold start with no cache and no network draws today's footer from the bundled rates → the same footer, from the same table, with the cache read and missed.
— reproduces: `bun test extensions/bytefly/footer/` green on the current tree → green with the cache in place, and no test reaching the network.
- A cold start with a warm cache spends no network call. — run: `bun test lib/base/`
- A stale cache is refreshed in the background and serves the old table until it lands. — run: `bun test lib/base/`
- The file is documented beside the other `bytefly.json` facts. — judged

What `pi context` reports once the cache exists:

```bash
$ pi context
prices   cached 2h ago   ~/.pi/agent/prices.json   1,204 models
```

## Execution Steps

1. Add `lib/base/price-cache.ts` with `readPriceCache` and `writePriceCache`, the temp-file rename
   included, and a suite that drives both against a scratch directory. — gate: `bun test lib/base/`
2. Stamp the provider's `updatedAt` and the fetch time beside the table, and read the age from the
   former. — gate: `bun test lib/base/`
3. Serve the cache when it is younger than a day, before any fetch is attempted. — gate: `bun test extensions/bytefly/footer/`
4. Refresh in the background when it is stale, cancellably, keeping the served table until the new
   one lands. — gate: `bun test extensions/bytefly/footer/`
5. Document the file under `Configuration`, and the fallback chain it belongs to. — gate: `bun test test/`

## File Changes

- + lib/base/price-cache.ts
- + lib/base/price-cache.test.ts
- ~ lib/host/files.ts
- ~ docs/configuration.md
