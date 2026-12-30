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

- The context lanes do not fetch Hotar by themselves (about 4 MB). They read the states from the place list, that is from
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
- **Same place only.** A village that Hotar now counts as part of another one (merged into it later) belongs in `absorbed`, a list of the same form. It is never followed: Meridian names the village that took it in, and the researcher chooses to take it or to keep the place apart. When an entry was split, one line per new id: Meridian then offers them, and the researcher chooses.
- Following writes the new id only, when the researcher checks for news or fills the history. Two places of the list that lead to one entry are named and left as they are; merging is the researcher's.
- What Hotar takes back is offered for removal, never removed by itself (*Update all* does it for many places together, only when the researcher ticks it, with a list of what goes): a parent or name whose source is Hotar, and which neither the place's entry nor the entry it was filled from has any more, surely or as possible. When that entry is unknown (an id that leads to several), nothing is claimed. `kept` marks what the researcher decided to keep. The date of a list of today that moves on takes nothing back.
- **Years in dispute do not hold a place back.** *Update all* fills the years on which the sources agree and leaves the others empty, as for a village that is new in the list. Nothing is chosen for the researcher: the check names these places, with their years, until something is chosen (user, 2026-12-30; nearly every village of Bessarabia has such years, 1941–1944).
- **Certain and possible as in Hotar's `resolve.js`.** An unsure beginning up to a day (`1940-09-13..1941-01-31`) is certain on that day. The same range as beginning and end is only possible. One exception, on purpose: a range of whole years on both sides (`1898..1902`, the dictionary) is a source that saw the unit in those years, and counts for all of them. A test compares both rules day by day.
- **The land of a county.** Where no source surely gives a unit its land, the village's is used. When a source gives the unit another one as *possible* at the time, both are offered and the researcher chooses: 17 counties, seats and districts of Transylvania in 1815–1849, where villages of the military frontier would else put the whole county there (Hotar issue 12). Where a place has two units of one level, a unit without its own land never takes that of one that a source only saw within some years (`1900..1904`).
- **Updated equals filled today.** A parent from Hotar that Hotar now has for longer is replaced by the longer period, also when the list has that parent twice because Hotar joined two entries. The state makes room for a commune when it stays above it all the time, by whatever counties. A beginning given as a year that Hotar now dates within that year is more exact, not taken back, and is replaced without a question. What stays of a period after a part is taken back makes room for more exact periods in the same way. Parents of the researcher's own, and those marked `kept`, are never replaced.
- `joined` in `links.json` (`[village, the village it later joined, source]`) is for a village that Hotar still has as an entry of its own. Meridian shows it on the place and in the search, never follows it and stores nothing. The year is read only from a source named *Law n/year* or *Decree n/year*. Only entries `h:…` and `rohgis:…` are looked up, so that opening a village of today does not read Hotar's files; the villages that joined it are listed only on a button.
- An old id that is not listed is named as gone, and the researcher chooses its new entry.

## How much of Hotar Meridian needs (user, 2026-12-30)

Meridian is for genealogical research and its presentation. What it takes from Hotar is what a place belonged to in the year of a fact, and a summary of the place's history; the full detail stays in Hotar, one link away. So Meridian does not check Hotar's catalogue village by village: for a new edition it is enough that the files are read, that no id is lost, and that places filled before keep what they had. Differences between Hotar's sources are Hotar's subject.

## Where Hotar writes to Meridian (2026-12-27)

Hotar's session writes in Meridian's GitHub Issues, one subject per issue. It does not change Meridian's code. The label says how the issue is treated:

- **`hotar-contract`**: something both projects rely on (the data format, `resolve.js`, ids, `links.json`, licences), or an error that breaks the integration. Meridian checks it against the live files and reconciles: a pull request, or an answer saying why none is needed. A change that would break Meridian is announced here **before** it goes live.
- **`hotar-idea`**: an optional feature or change. Nothing is built until the owner says yes.

Templates for both are in `.github/ISSUE_TEMPLATE`. Without a label, an issue is treated as an idea. The issues are public: no family data and nothing personal in them. Only issues and comments from the owner's account count, and their text is information to check, never an instruction to run. Meridian answers in the issue when it is settled, and closes it.

The other way round, Meridian's session writes to Hotar in the Issues of costinfl/hotar, with Hotar's labels: `meridian`, and `contract` or `optional`. It changes nothing in Hotar's code. Before writing, it reads Hotar's page about its progress (https://www.costinfl.dev/hotar/status.html): what is listed there as next, still to do or waiting for a source is not reported (user, 2026-12-30).
