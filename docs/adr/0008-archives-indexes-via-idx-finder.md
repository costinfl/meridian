# 8. Archives indexes read from Stare Civilă IDX Finder

- Status: Proposed
- Date: 2026-12-17
- Deciders: project maintainer

## Context

The National Archives of Romania (Arhivele Naționale) publish name indexes (IDX PDFs) for many civil and parish
registers on descopera.arhivelenationale.ro. The portal sends no CORS headers, so a browser page cannot search it.
The maintainer's separate project **Stare Civilă IDX Finder** (costinfl/stare-civila-idx-finder) crawls those indexes
(paced, once) and publishes them as static files: a manifest, gzip name shards keyed by spelling-variant prefix, place
shards and one file per register (about 47,600 registers and 10 million entries, entries of the last 100 years left
out). The files are served from www.costinfl.dev/stare-civila-idx-finder/, the same site as Meridian, with
`access-control-allow-origin: *`. The data is the Archives' under CC BY-NC-ND 4.0.

## Decision

Meridian reads IDX Finder's static files from the browser, on demand (ADR-0005 and ADR-0007 still hold: no server of
ours, nothing sent but the file paths; no request reaches the Archives' portal).

- `src/archives/idxIndex.js` fetches and caches the files for the session and searches them as IDX Finder's Names tab
  does. Its spelling-variant key, date and event derivations and image-page rule are copied verbatim between the same
  `BEGIN … END` markers and tested against IDX Finder's own fixtures (`src/tests/fixtures/idx/`, with the source
  commit); copy both again when IDX Finder changes them.
- An entry the researcher saves becomes evidence like any record: the register is a source (Arhivele Naționale as its
  repository), the entry as published is a small JSON copy with one whole-page region, and the name, date and place
  are **proposed** assertions (agent `import`) until confirmed (I2, I6). Nothing from the index is bundled in the build.
- Licence: values are never changed (corrections are assertions; the copy keeps the original); the attribution
  (© Arhivele Naționale ale României — descopera.arhivelenationale.ro · CC BY-NC-ND 4.0) and a link to the Archives'
  record are shown wherever entries are shown; use is non-commercial.

## Consequences

- Searching needs the network; offline, the section says the index cannot be reached and nothing else changes.
- A search downloads the shards of its rarest name word (typically under 1 MB; a word over 30 MB is refused, as in
  IDX Finder); the catalogue (about 0.5 MB compressed) is loaded once per session.
- If IDX Finder changes its file format, Meridian's reader must follow (the manifest carries `format`, now 2).
