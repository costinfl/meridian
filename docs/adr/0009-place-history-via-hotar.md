# 9. Place history read from Hotar

- Status: Accepted
- Date: 2026-12-26
- Deciders: project maintainer

## Context

A record names a place as it was organised that day. The gazetteer keeps names and parents over time, but fills them from
Wikidata, where dated parents are optional, and GeoNames, which has none. When Wikidata has no dated states,
`src/context/historicalStates.js` falls back to a table by today's county: all of Suceava counts as Bukovina, Hungarian
rule over Northern Transylvania in 1940–1944 is missing, and Bessarabia, Northern Bukovina and Southern Dobrogea have no
entry.

The maintainer's separate project **Hotar** (costinfl/hotar) publishes villages, their names and the units they belonged
to, as dated claims with sources, in static files on the same site as Meridian (www.costinfl.dev/hotar/).

## Decision

Meridian reads Hotar's static files from the browser, on demand, as it reads IDX Finder's (ADR-0008). ADR-0005 and
ADR-0007 still hold: no server of ours, and nothing is sent but the file paths.

- `src/atlas/hotarIndex.js` is the only network code. It fetches, caches for the session and resolves. The architecture
  rules get `atlas: []`, and `gazetteer` may import `atlas`. Hotar's `resolve.js` is copied verbatim and tested with
  Hotar's own fixtures, with the source commit.
- Evidence → Places gets Hotar as a third look-up source. A place already in the list gets **Fill history** and
  **Open in Hotar at this date**.
- **Nothing is replaced silently.** `linkParent` skips a parent that overlaps an existing one, so an undated Wikidata
  parent would hide the whole history. Fill history shows the parents to add and those to end or remove, and writes only
  after the researcher confirms.
- **Disagreements are not decided.** The store allows one civil parent at a time. Where Hotar has several, the researcher
  chooses one or leaves the period empty.
- Hotar's `to` is the day of the change and Meridian's `validTo` is included: the importer ends a parent the day before
  (or the year or month before, for a partial date).
- Names and parent edges get an optional `source` (title, link, licence), shown in the place's detail. Records without
  one stay valid.
- The table in `historicalStates.js` remains the offline fallback, after Hotar.

### As built

- The context lanes do not fetch Hotar by themselves (about 2 MB). They read the states from the place list, that is from
  what Fill history wrote and the researcher confirmed; Wikidata and the table fill only the other years. A region's table
  that contradicts those states is not used: a village of today's Suceava county that was in Romania in 1900 gets
  Moldavia's.
- A new village imported from look-up gets its history at once, except for the periods on which the sources disagree.
  Importing a village already in the list adds only names and Hotar's id; its parents go through Fill history.

## Consequences

- The evidence bundle (ADR-0006) must carry `source`; older bundles import unchanged.
- Offline, or when Hotar cannot be reached, the section says so and nothing else changes.
- If Hotar changes its file format, Meridian's reader must follow (the manifest carries `format`, now 1).
- Licences differ by source: the attribution is shown wherever Hotar's data is shown.

## Replaced ids (2026-12-27)

Hotar's ids should not change, but a provisional entry (`h:sat-…`, a village known only from an old list) can later be matched with today's village. So that places tied to the old id follow, Meridian reads an optional list in Hotar's `links.json` (the ids here are only an example):

```json
"moved": [["h:sat-porcaret-comuna-pungesti-judet-vaslui", "siruta:165693", "matched by name and commune"]]
```

- Each entry is `[old id, new id, reason]`; the reason is optional. The format number stays 1: a file without the list is read as before.
- An entry stays in the list for good. Steps may be chained (a → b, later b → c).
- An id that Hotar still publishes is never followed.
- **Same place only.** A village absorbed into another belongs in `joined`, not here. When an entry was split, one line per new id: Meridian then offers them, and the researcher chooses.
- Following writes the new id only, when the researcher checks for news or fills the history. Two places of the list that lead to one entry are named and left as they are; merging is the researcher's.
- An old id that is not listed is named as gone, and the researcher chooses its new entry.
