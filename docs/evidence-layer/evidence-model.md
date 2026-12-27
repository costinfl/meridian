# Meridian — Evidence & Document Model (design reference)

This is the agreed target design. `IMPLEMENTATION_PLAN.md` builds it phase by phase. Do not change the model silently: any deviation goes into the Decisions & deviations log in `PROGRESS.md` and is raised at the next phase review.

## Platform

Meridian is a **client-only** React 18 / Vite 5 app, deployed as static files to GitHub Pages on every push to `master`. All data lives in the browser (IndexedDB, via `src/storage/StorageService.js`). The evidence layer follows the same model (ADR-0005):

- **Storage:** new object stores in the existing IndexedDB database (`meridian-v1`, version bumped). Binary files stay as blobs (current behaviour) or are read on demand from a local folder.
- **No backend, no SQL.** Everything Postgres would have done (constraints, triggers, `daterange`, full-text, AGE) is done in JavaScript: repository functions enforce invariants, indexes are rebuilt in memory or serialised to IndexedDB.
- **Heavy work in Web Workers:** OCR, PDF rendering, index rebuilds and entity resolution must not block the timeline UI.
- **Native bundle stays the backup and sharing format** (ADR-0001, ADR-0002): it gains an `evidence.json`. GEDCOM export stays verified-only (ADR-0003).
- **Recommended browser:** Chromium (Chrome/Edge) for the File System Access API. Other browsers fall back to file pickers and stored blobs.
- Browser storage can be evicted: the app requests `navigator.storage.persist()` and reminds the user to export a bundle regularly.

## Principles

1. **Four layers, one direction.** Sources → Text → Evidence → Conclusions. Each layer references only the layers below it, so a conclusion can always be traced to a region of a scan.
2. **Evidence is append-only.** Assertions and text layers are never edited or deleted. A correction creates a new record that supersedes the old one.
3. **Everything derived has an agent.** Each text layer, assertion and conclusion records who or what produced it (the user, an OCR engine, an LLM, an import), with version and timestamp (PROV-O pattern: entity, activity, agent).
4. **Original and normalised side by side.** Names, places and dates keep the spelling and calendar of the record next to the normalised form used for search.
5. **Uncertainty is first-class.** Confidence scores, date ranges, calendar flags and candidate links are stored, never rounded away.
6. **Evidence is a shared library, conclusions are per project.** The evidence stores are global in the browser; each Meridian project owns its conclusions. A project bundle carries the evidence it references.
7. **Indexes are projections.** Search and graph structures are rebuilt from the object stores and never hold data that exists nowhere else.

## Layer 1 — Sources and documents (library)

| Entity (store) | Represents | Key fields |
| --- | --- | --- |
| Repository (`evRepositories`) | Where an original or copy is held or accessed (archive branch, library, online database such as Arcanum) | name, kind (archive, library, online, private), location, url |
| LibrarySource (`evSources`) | The original work: parish register volume, civil register, newspaper issue, book, census | kind, title, issuing authority, place, date range, languages, script, repositoryId, call number (fond, inventory, file), parentSourceId, citation (APA7) |
| DigitalCopy (`evCopies`) | One file held of a source | sourceId, content SHA-256 (identity), mime type, file name, page count, storage (`blob` → blobKey, or `folder` → relative path in the linked folder), accessedVia (repositoryId), access URL, accessed at |
| Page (`evPages`) | One page inside a copy | copyId, page index, printed folio/page label (e.g. "f. 23v"), width, height, rotation |
| Region (`evRegions`) | A located part of a page: article, register row, cell, text block, whole page | pageId, box, optional polygon, kind, label (Title, Body, Caption…), parentRegionId |

- `parentSourceId` builds hierarchies: newspaper title → issue, register series → volume.
- **Content hash, not file name or Drive id, is the identity of a copy.** Re-adding or moving a file never duplicates it.
- **Duplicates are flagged, not silently merged.** A byte-identical file returns the existing copy, flagged `identical`. A file with the same name in the same source (or the same folder path) but different bytes may be another edition or a better scan: it is stored as its own copy, flagged `possible-version`, and a person chooses **keep both** (the new copy gets a distinguishing label) or **replace** (the new copy takes over; the old copy is kept, marked superseded, because evidence read from it still cites it). Evidence derived from a replaced copy is listed for re-review and is never rewritten.
- Regions nest (article → blocks; page → rows → cells) and **a child region must lie inside its parent's box**. Regions are never edited: a wrong box is corrected by adding a region that **supersedes** it; old citations keep pointing at the region that was actually read, and text read from the old box is not carried over to the new one. Every citation ends at a region; a "whole page" region exists for every page.
- **One coordinate convention:** boxes normalised to 0–1 in the unrotated page image. Processor-specific coordinates are converted once, on import; originals stay in the raw processor output.
- **Page orientation.** `page.rotation` (0, 90, 180, 270, clockwise; a PDF page's own /Rotate when it is registered) says only how to turn the page to read and show it; it is a setting the researcher changes, not evidence. Boxes stay on the unrotated page whatever the turn, so turning a page never moves a region or a citation. OCR reads the page turned and maps its word boxes back (`unrotateBox`, `src/evidence/domain/box.js`); Review text, crops and the drawing overlay turn with the page and map the pointer back (`unrotatePoint`). A Transkribus export of the page turned the same way (90 or 270) has its line boxes mapped back the same way; **Read with Transkribus** (API) sends a turned page turned, and its lines are mapped back by the page's turn (any of 90, 180, 270).
- Existing `project.sources` entries (ADR-0002) stay as the project's source list; each gets a `librarySourceId` (and its blob becomes a DigitalCopy) when it is first used as evidence.
- **One list of sources** (2026-12-26): the user sees both as one list. The project keeps its own copy of the shared words (title, kind, date, archive, reference, citation, address), so a bundle reads the same without the library; `source.workAt` is the work's `updatedAt` when the two last agreed. A newer work is taken over when the project opens; any other difference is left to the user.
- **Joined works:** a work the user joined into another stays stored with `joinedIntoId`. Its copies and child works move to the other; reading its id gives the other, lists leave it out, and a bundle carries both. No assertion, record or region changes (I1).

## Layer 2 — Processing and text (library)

| Entity (store) | Represents | Key fields |
| --- | --- | --- |
| ProcessingRun (`evRuns`) | One execution of a processor over a batch | processor (router, pdf-text, docx-text, tesseract, transkribus, llm-reading, llm-extraction, entity-resolution, manual, import), processor version, model id, parameters, schema version, started/finished at, overall status |
| ProcessingRunItem (`evRunItems`) | The outcome of a run for one page | runId, pageId, status, error, units billed, rawOutputId |
| RawOutput (`evRawOutputs`) | Processor output kept verbatim | media type, schema version, SHA-256, blob |
| TextLayer (`evTextLayers`) | Text for one page or region from one run | kind (`transcription` = what a processor read, the default; `reading` = the researcher's modern reading), regionId, runId, original text, normalised text, language, script, confidence, words (optional: text + box, and the OCR engine's confidence 0–1 when it gives one), supersedesId; a reading also has annotations (start, end, before, after, optional http(s) link, note, replacedBy) and startedFromLayerId; an AI transcription (processor `llm-reading`) may carry `proposedReading`, a modern reading the user applies with a click |

- The router is a run too: its output is the page classification (embedded text good, needs OCR, handwritten → awaiting HTR) and the processor chosen.
- Normalised text folds diacritic variants (ş/ș, ţ/ț), removes accents for matching, and transliterates Romanian Cyrillic and transitional-alphabet text into modern Romanian Latin (see *Old Romanian alphabets* below).
- Several text layers per region is normal; the current one is the newest that is not superseded.
- Transcriptions and readings are two separate chains on a region: a reading never supersedes a transcription or the reverse, so the machine's text stays exactly as read. A reading starts as a copy of the current transcription (or empty) and is written only by user actions (`startReading`, `correctReading`, `rewriteReading`, each with its own `manual` run); every save is a new layer that supersedes the previous reading. A correction replaces one fragment and records the old fragment, the new text, and optionally the link where the right text is known from. Uncertain parts of a reading are written in [square brackets]. A Transkribus import (`transkribus`, PAGE XML) adds a transcription per page whose `words` are the text lines with their boxes; the PAGE XML is kept as raw output. An AI reading (`llm-reading`) adds a new transcription (the OCR layer stays) and only proposes a modern reading; `adoptProposedReading` (user action) starts the reading from it or saves it as a new version.
- One run per batch; re-running one page is a one-page batch.
- **Doubtful words.** Tesseract words keep their confidence (`words[].confidence`, 0–1). Layers stored before that get it from their raw output, read-only (`wordConfidencesOf`, src/ingest/pipeline.js; the layer is never rewritten, I1). `src/evidence/domain/doubtful.js` finds the words under 60% (strong under 30%) in a text: in the transcription by aligning its words in order (`alignWords`), in a reading by a token diff from the transcription it started from (`mapWords`, longest common subsequence), so a changed or corrected word loses its tint wherever the edits are; corrected ranges are excluded. `doubtfulCountOf` counts them per page (in the reading when there is one, else in the transcription) for Documents (`textStatusOf`: `doubtfulWords`, `mostDoubtful`) and Search hits. Display only; nothing is stored.
- **Orientation check** (`src/ingest/orientation.js`). When OCR reads a page poorly (fails the quality check, confidence under 60, or fewer than 40% of its tokens are words of three letters or more) and the page is not turned, a copy of at most 1000 px is read again turned 90°, 180° and 270°. A turn is suggested when it reads acceptably, has at least twice the words (and at least 5) and more than twice the score (words × confidence). The suggestion is stored on the OCR run item as `result.orientation = { suggested, preview, scores }`; nothing is turned automatically. **Not now** (`setAsideOrientation`) marks it `setAside` (with `setAsideAt`) on that item: a display preference about a processor suggestion, not evidence; a later OCR reading makes a fresh suggestion. After 3 pages in a row with no better turn (a handwritten register), the check stops for the rest of the batch. `orientationSuggestionOf` reads the suggestion of a page's latest text reading; the OCR run's parameters record the turns it read with (`rotations`).
- Rendered page images are a **disposable cache** (`evPageCache`), always regenerable from the copy.

### Old Romanian alphabets

Documents before about 1860 are written in Romanian Cyrillic; those of about 1830–1862 in the transitional alphabet, which mixes Latin letters with ш, ц, ꙟ, ȣ, ѣ and others. `src/evidence/domain/transliterate.js` (pure) holds one letter table (`LETTERS`: letter, capital, Latin reading, note, archaic or not), used by both the transliterator and the letter palette.

- `toLatin(text)` gives modern Romanian Latin with diacritics, word by word, and leaves words without Cyrillic untouched. Readings follow Romanian usage: г → g (gh before e/i), к → c (ch before e/i), ч → c before e/i and ci elsewhere, џ → g/gi likewise, ц → ț, ш → ș, щ → șt, ꙋ/ȣ/оу → u, ѣ → ea, ꙗ/я/ѧ → ia, ѫ/ы → î, ꙟ → în (îm before б/п), ѳ → t, ѡ → o, ѿ → ot, ѱ → ps, ѯ → x, ѕ → dz; ъ and ь are ă and i inside a word and silent at its end; titlo marks are dropped. Examples: Іѡанъ → Ioan, Георге → Gheorghe, Букꙋрещи → București.
- **Mixed words** (Latin letters with Cyrillic ones, as in the transitional alphabet or a typing slip): Cyrillic letters that look like Latin ones (а е о р с х у і ј and capitals such as В Н Р Т) are read as the Latin letter they look like; the period's own letters are read by sound. Шtefan → Ștefan, Рopescu → Popescu.
- **Keys, not text.** The text as written is never changed. Transliteration is used only inside `searchKey()` (so search, Daitch–Mokotoff codes, matching, place and persona name keys and name variants treat the scripts as one) and for display, as a grey Latin reading beside the text.
- Keys stored before transliteration (persona `nameKey`/`surnameDm`, place-name `nameKey`, name-variant keys) are recomputed once by `refreshKeys` (`src/evidence/maintenance.js`) at app start, only on rows whose text has Cyrillic, guarded by the device setting `evidenceKeyVersion` = 2; the search index schema version is 2, so the index rebuilds once. Only derived keys are rewritten; evidence values are untouched (I1).
- Search (not matching) also looks each word up in its other spelling (`src/search/spelling.js`: â/î inside a word, from the word as typed; ea/ia; oie/oe; both ways, at most two rules deep), so the letter-by-letter reading of an old spelling is still found by the modern one.

## Layer 3 — Evidence (library)

| Entity (store) | Represents | Key fields |
| --- | --- | --- |
| Record (`evRecords`) | One event entry found in a source (baptism row, marriage entry, burial, census line, newspaper notice) | kind, regionIds, event date (FuzzyDate), placeId, runId |
| Persona (`evPersonas`) | A person as described in one record | recordId, name as written, role (child, father, mother, godparent, witness, groom, deceased, priest…), stated age, occupation, residence, house number |
| Assertion (`evAssertions`) | One atomic claim about a record or persona | subject (record or persona id), property, original value, normalised value, objectPersonaId (relations), citation (regionId, or sourceId + page label for manual/import), agent, runId, confidence, status, decidedBy/decidedAt, supersedesId |

- Assertions are the source of truth; persona fields are a convenience view of current confirmed assertions.
- Relations inside a record are assertions whose subject and object are both personas of that record.
- Status workflow: `proposed` → `confirmed` | `rejected`, only through an explicit user action. **A decision is its own append-only event** (one per assertion); the assertion itself is never rewritten, and readers see the effective status. Rejected assertions stay, so the same wrong extraction is not re-proposed.
- Witnesses and godparents are personas, not notes (they feed FAN analysis).
- A citation region is mandatory, except agent `manual` (source + page label) and agent `import` (source, possibly the "Legacy Meridian data" source).
- **Extraction contract:** LLM/OCR extraction returns JSON matching a versioned JSON Schema (a record, its personas, assertions with region references), validated before anything is stored; the schema version is stored on the run.

## Layer 4 — Conclusions (per project, inside the project document)

Conclusions stay in the existing project object so the timeline, GEDCOM and bundle code keep working.

| Entity | Where | Key fields |
| --- | --- | --- |
| Person | `project.people` (existing shape) | existing fields; each fact (birth, death, event, period, group) gains `assertionIds` and `preferredAssertionId` |
| Family | `project.families` (new) | partner1Id, partner2Id (either may be null), children (personId + birth order), `marriage` and `divorce` (facts of the couple, 2026-12-21; see below), status, rationale |
| PersonaLink | `project.personaLinks` (new) | personId, personaId, status (candidate, accepted, rejected), score + per-signal breakdown, method (run or manual), rationale, decidedAt, supersedesId |
| Relationship | `project.relationships` (new) | personAId, personBId, type (godparent, neighbour, associate, guardian…), status, rationale |
| ConclusionEvidence | `project.conclusionEvidence` (new) | conclusion ref (fact, family, link or relationship), assertionId, stance (supports, contradicts); `detachedAt` once detached from a fact (2026-12-16: the entry is kept as a trail; attaching again clears it) |
| ProofNote | `project.proofNotes` (new) | subject refs, text, createdAt; optional `supersedesId` (a new wording is a new entry, I1) and `removedAt` (2026-12-23). A subject is a fact, a couple `{ kind: "family", id }` or a parent `{ kind: "parent", id: "<childId>><parentId>" }` |
| ConflictCheck | `project.conflictChecks` (2026-12-23, optional) | conclusion ref (fact or parent), recordId, decision (supports, contradicts, none), `print` of the values compared, at. When the print no longer fits, the question is open again |

- **Deleting a person** (2026-12-15, `src/conclusions/deletePerson.js`, a user action): the person, their facts, their place in families (empty families go; children keep the other parent), their lane brackets, the conclusionEvidence of their facts, relationships with them and proof-note subjects pointing at what went are removed from the project. Their persona links are superseded, not removed (I1): accepted ones by `unlinkMatch` (rejected, *Person deleted*; proposals rejected only because of them come back), candidates rejected. The library is not touched. Undo restores the project from before (kept in memory until something else changes; review answer a on PR #25). When record links were freed, a full matching run follows at once (review answer b), applied unless the deletion was undone. **Unlink (wrong)** and **Back to waiting** in Matches do the same: `unlinkMatch`, then a full run on the resulting project (`MatchesSection.unlink`). `waitingMatches` lists `entity-resolution` and `manual` candidates, so a link made by hand and put back to waiting is shown among the proposals, marked *by hand* (review answer a on PR #27); `legacy-import` candidates wait in Legacy facts.
- **Conflicts** (2026-12-23, `src/conclusions/conflicts.js`) are worked out when shown and never stored; only the researcher's word on one is (`conflictChecks`). They read confirmed values of records attached to the fact or accepted for the person; the rules are in the user guide. A record marked as contradicting offers no date, is not a fact's verification in GEDCOM and does not make a citation strong.
- **A fact's date** (2026-12-15, `src/models/factDate.js`): births, deaths and events keep `year` (the board position) and may add `month`, `day` and `calendar` ("julian" | "gregorian", only with a month), as written. Its date assertion's `originalValue` is the date as written (*12 March 1850 (Julian)*) and its `normalizedValue` a day- or month-precision FuzzyDate in that calendar; a year-only fact keeps its year assertion unchanged, so adding a day supersedes it (I1). `dateOfferFor` (`src/conclusions/factEvidence.js`) offers the newest attached confirmed day- or month-precise date in the fact's year; it is applied only by the researcher's click. `boardYearOf` gives the board position: the start of the year for a year alone, else the real moment from the Gregorian equal (PR #23 review, b). GEDCOM import guesses a date without a calendar marker with `likelyCalendar`; export marks Julian dates and pre-1919 Gregorian ones (review, a).
- **A range's dates** (2026-12-16, `src/models/factDate.js`): roles, groups and eras keep `start` and `end` years and may add `startMonth`/`startDay`/`startCalendar` and `endMonth`/`endDay`/`endCalendar`. `boardStartOf` is the start of the start day or month, `boardEndOf` the end of the end day or month; a year alone keeps its old position. A role's or group's `x-legacy.period`/`x-legacy.group` assertion adds those parts to its value and the range as written to its text; a year-only range keeps its old content, so nothing is superseded until a day or month is added (I1). GEDCOM OCCU dates carry each end (`FROM … TO …`, each read like a birth date). `rangeDateOffersFor` (`src/conclusions/factEvidence.js`) offers a record's day or month for the end of a role or group whose year it falls in, unless it would put the start after the end; applied only by the researcher's click (PR #29 review, b). A year-alone end keeps meaning the start of that year (review, a).
- **`verified` keeps its ADR-0003 meaning:** a fact is verified exactly when all its active assertions are confirmed (a birth or death has a date and a place assertion). GEDCOM export logic is unchanged.
- **A couple's marriage and divorce** (2026-12-21, `src/models/coupleFacts.js`) are facts stored once on the family: date fields, place, note, citations, `verified`, `assertionIds`, like an event. `derivePeopleFromFamilies` gives each partner a derived event (id `<familyId>#marriage`, with `familyId`) while it has a year; it is never edited itself. `patchFact`, `removeFact` and `setCoupleFact` change a fact wherever it lives. Its conclusionEvidence reference is `<familyId>#marriage` from either partner. Separate *Marries …* events are joined into it only by the user (I6): their evidence entries are re-pointed, one per assertion, and no assertion is changed (I1). Families imported before have the GEDCOM text `{ date, placeText }`, left as it is until joined (I8). When a partner is deleted, the other keeps it as an ordinary event, with its evidence.
- **Living** (`person.living`: `"yes"`, `"no"` or absent) is the user's word; `src/models/living.js` works it out when absent, and only GEDCOM export uses it (`src/gedcomLiving.js`).
- **Family is the source of truth for parents and spouses;** `fatherId`, `motherId` and `spouseIds` become values derived from families in `normalizeProject`, so existing components keep reading them (confirmed in Phase 0 review).
- **Portrait** (2026-12-22): `person.portrait = { sourceId, x, y, r }`, a round frame over a picture of the project's Sources: the centre as parts of width and height, the radius as a part of the shorter side. Optional; without it, or without the file, initials are shown. Set only by the researcher (I6). A bundle carries it unless the researcher leaves out the portraits of living people.
- **Adoption** (2026-12-22): a child's entry in a family may say `adoptedBy` (`"father"`, `"mother"`, `"both"`). A child with parents by birth and adoptive parents is in two families; `fatherId` / `motherId` are then those by birth and the derived `adoptiveParents` holds the others. `parentLinks(person)` (`src/graph/kinship.js`) gives every parent once, with `adoptive`; code that means *all* parents uses it, not the two fields.
- Entity-resolution output lands as `candidate` links; nothing becomes `accepted` without the user. Rejected links are kept so false matches are not re-suggested.
- **Display name:** a person is shown under the first name identified for them (the earliest-linked persona's name). The researcher can choose "Display person with this name instead" for any other linked name (for example the Hungarian spelling found in pre-1918 archives instead of the Romanian one). This is display only: nothing is merged, renamed or re-linked.
- Person facts are chosen, not merged: conflicting assertions stay visible, the preferred one is marked (with a ProofNote when it matters). A computed best guess may be displayed when nothing is pinned, but is never stored as a conclusion.
- Research braces (`project.annotations`) may cite assertions or ProofNotes in addition to sources.

## Places, names and dates (library)

| Entity (store) | Represents | Key fields |
| --- | --- | --- |
| Place (`evPlaces`) | Settlement, parish or administrative unit | kind, coordinates, GeoNames, Wikidata and Hotar ids, mergedInto (set when merged into another place) |
| PlaceName (`evPlaceNames`) | One name of a place | placeId, name, language, valid from, valid to, optional source (title, link, licence), alt (a lesser name of its language), seen (when a source without years of use saw it: "1931", "1898–1902", "today"), kept (the researcher keeps it though Hotar no longer has it; also on PlaceParent) |
| PlaceParent (`evPlaceParents`) | Position in a hierarchy at a time | childId, parentId, hierarchy (civil or church), valid from, valid to, optional source (title, link, licence) |

A place has at most one parent per hierarchy at any moment (decision, 2026-11-09): overlapping parents are rejected. Where sources disagree, the researcher picks one parent or splits the dates and records the disagreement in notes; competing parent claims are not modelled.

**The gazetteer** (2026-12-15). Places are reference data of the library, imported from Wikidata (names in ro/hu/de/en/la with their dates, official names over time, coordinates, the units above with their dates, imported up to the country, at most 6 levels) or GeoNames (villages Wikidata lacks; its administrative chain is joined to the Wikidata places with the same GeoNames id), or entered by hand (a parish in the church hierarchy). Places, names and parent edges can be edited; a merge never deletes: the merged place keeps its row with `mergedInto` and leaves the lists, and what pointed at it moves to the place kept.

**Place links.** A place as written stays text; which gazetteer place it is, is a decision:
- *Records and personas*: linking the text of an `event.place`, `birth.place`, `death.place` or `residence` assertion adds a user-entered, confirmed assertion with the same `originalValue` and `normalizedValue: { placeId }` that supersedes it (I1: the old one stays; a proposed value is thereby also confirmed). Readers take a record's place from that link (else `record.placeId`): search (place filter, up the hierarchy), the graph (AT) and matching.
- *The tree*: `project.settings.placeLinks` maps a folded place text (first part before a comma) to a placeId or `"none"`; `placeLinkAuto` marks the links the context lanes made by themselves (suggestions: not used by matching until confirmed); `placeSkips` lists texts set aside as "not a place". The context lanes read the Wikidata item of the linked place; the older `settings.contextPlaces` are moved into the gazetteer once. A person's lane shows the records of the personas accepted for them (`src/conclusions/personRecords.js`): one mark a year, "used" when one of their facts' `assertionIds` holds an assertion about the record or one of its personas; read-only (I7). The Local lane also shows your records at a linked place, one mark a year (`src/context/recordMarks.js`): records whose current `event.place` assertion links there (confirmed or proposed, counted apart), else whose `record.placeId` is that place, and records with a persona whose current `residence` links there; undated ones are counted per chip; board texts of one place share a chip (`chipAliases`: two texts linked to one place, or a text not linked whose core is a name of exactly one linked place); read from the search snapshot, nothing stored (I7).
- Suggestions (never applied without the researcher): places named so at the record's date first, then at any time; raised when the place lies in the area of places already linked from the same source. Matching compares two linked places through the gazetteer (the same place, or one inside the other, agrees; blocking also keeps two places with a common parent).
**Stamps and margin notes** (2026-12-15). A box drawn around a stamp or margin note (region label starting `Margin note / stamp`) is read as its own record, often a later marriage, death, adoption or divorce of the person of the main entry. Which entry it is on, and whom it is about, are two user-entered, confirmed assertions citing the note's region (`linkNote`, `unlinkNote` in `src/evidence/notes.js`; user actions):
- `noteOn` on the note's record, `normalizedValue: { recordId }` (the entry; `originalValue` a readable label such as "baptism · 1850 · Ion Popa");
- `noteSubjectOf` on the note's persona, `normalizedValue: { personaId }` (a persona of that entry; across records, so a value and not a relation).
A change supersedes them, and unlinking supersedes them with `null` (I1). Meridian only suggests: the entry whose box is around the note, overlaps it, or is nearest (beside it first), and the entry person with the best role (child, deceased, groom/bride…), given name, surname and sex; officials (priest, witness, informant, godparent) are never proposed. Note links are not text (search leaves them out) and not evidence of a fact. In Matches (`noteCandidates`, `src/conclusions/matching.js`), a linked note person becomes a **candidate** (`entity-resolution`, score 1, `signals.note`) for the tree person the entry person is accepted for, after the link and after each matching run; a pair with a current link and a note person already accepted for someone are left alone (I6).
- *Matching through the entry* (review answer b): in `personaProfiles` a note person with a confirmed `noteSubjectOf` borrows from the entry person's profile: the birth window (the overlap of both, else the narrower), parents and spouse, sex, surnames and places when the note has none (`noteOf`, `fromEntry`, `surnameFrom: "entry"`). An incremental run recompares a note person when its entry's record changed.
- *The note's event on the timeline* (review answer a, `src/conclusions/noteFacts.js`): for an accepted note person, `noteFactOffers` offers the note's event (year and place from its `event.date` / `event.place`, else `record.event`): a death or burial fills an empty death or is attached to the death there (supports for the same year, else contradicts); another kind becomes a new event (`type` = record kind, `fromRecordId`) or is attached to an event of that type within a year. `addNoteFact` (user action) confirms the note's still-proposed date and place on the same click and attaches them (`attachToProject`); `skipNoteFact` stores `settings.noteFactSkips`. An offer is gone once its assertions are attached to a fact of the person or a fact was made from it.

| NameVariant (`evNameVariants`) | A spelling/language pair a person has entered (Ioan – Ion) | canonical form, variant, language, origin (manual or learned from confirmed links) |

- NameVariant pairs are statements about spelling, **not** about identity: search expands a name by its directly paired spellings only (one hop, either direction), never transitively, and a pair never links two personas. Whether two people are the same is a PersonaLink decision.

**FuzzyDate** (plain object embedded wherever a date appears):

| Field | Example |
| --- | --- |
| asWritten | "12 Martie 1843", "45 ani" |
| earliest, latest | ISO dates `1843-03-12` / `1843-03-12`, or a computed range for a stated age |
| earliestDay, latestDay | integer day numbers, indexed in IndexedDB for range queries |
| calendar | `julian` or `gregorian` |
| precision | day, month, year, about, before, after |
| derivedFrom | `stated` or `computed` |

- The calendar is stored per record (state and church practice may differ). Existing year-only timeline values stay; the timeline reads `earliest`'s year when it needs one number.

## Search, graph and bundle

**Search index** (Web Worker, serialised to `evSearchIndex`, always rebuildable): one document per region with original and normalised text, Daitch–Mokotoff codes of persona names (JavaScript implementation verified against published test vectors), expanded name variants, date bounds, place ids expanded up the hierarchy, source kind. Fuzzy matching covers OCR noise. Project scope = the project's source list (the default scope is the whole library, reviewer decision 2026-11-17). Every hit returns its region so the UI can show the crop. Proposed values are indexed and marked; rejected and superseded assertions are not. IndexedDB v6 holds one row: the serialised index plus what it has seen (the latest timestamp and the rows at it), so an update re-reads only the regions whose text layers, regions, records, personas, assertions or decisions changed; a new name variant rebuilds everything. Incremental and full builds give identical results (I7, tested).

**Graph projection** (in memory, built from the stores; no graph database):

| Node | Edges |
| --- | --- |
| Persona | APPEARS_IN → Record (role); CO_OCCURS ↔ Persona (godparent of, witness at, same house) |
| Person | SAME_AS ← Persona (link status, score); RELATED ↔ Person; PARENT_OF → Person (derived from Family) |
| Family | PARTNER ← Person; CHILD ← Person |
| Record | FROM → Source; AT → Place |
| Place | WITHIN → Place (validity) |

- One module owns the projection; the rest of the app uses its query functions.
- All traversals are bounded or use a visited set, so endogamy (the same ancestor via several lines) cannot loop.
- Rebuild from scratch equals the incrementally maintained result.
- **Inputs** (`src/graph` imports only `src/evidence`): the library snapshot (records, personas, assertions, decisions, pages, copies, sources) and, passed in by the caller, the project's people, families, persona links resolved to their current status (`currentLinks`) and accepted relationships. Rejected and superseded assertions are left out; CO_OCCURS carries the relation assertions between two personas of a record (with status, so proposed ones can be marked) and "same house".
- **Links:** accepted SAME_AS links are followed; candidate links are kept and shown as **"possible"** (counted separately); rejected links are never in the graph. `candidateClusters` groups personas joined by candidate links (input for Phase 9).
- **Updates:** records touched since the last build (exact snapshot mark shared with the search index, `src/evidence/domain/snapshotMark.js`) are recomputed; the person layer is rebuilt when a fingerprint of people, families, links and relationships changes.
- **FAN** (`fanOf`): per record of a person (newest first), their role and the other personas with roles, relations and linked persons; 1 or 2 steps (2 = the records of the associates' linked persons, each record once; accepted links first, then candidate links marked "possible" — reviewer decision; rejected never), filters by role and years, at most 300 records.
- **Kinship** (`kinshipLabel`, over people's fatherId / motherId / spouseIds): today's labels first, unchanged (father, mother, spouse, child, sibling, grandparent, grandchild); then great-…grandparent/grandchild, uncle/aunt, nephew/niece (and great-), nth cousin m times removed, ", related twice / N ways" when the nearest common ancestors are on different lines (a couple counts as one line), step-relations, in-laws, "husband/wife of the <blood relative>", gendered when the sex is known; "relative" when no line is found. Walks are generation by generation with a 30-generation limit; ancestors and siblings are cached per tree.

**Entity resolution** (Phase 9; `src/resolve`, automated: it only proposes):

- **Profiles.** A persona: the name (name assertion, confirmed before proposed, else as written), given names and surnames folded, sex (stated, else from the role), a birth window (stated date; else stated age at the event ± 1 year; else a role window), death (stated, or the event of a death/burial record), alive at the event, places, the relatives in the record (relation assertions and the usual roles), and `usesProposed`. A child without a surname takes the father's; a wife the husband's (as borrowed). A tree person: names (display name, maiden names, names of accepted personas, and for a woman her husband's or her children's birth surname), sex, years (else a birth window from relatives' years), parents, spouses and children (from families), accepted personas.
- **Blocking.** Daitch–Mokotoff code of a surname × first letter of a given name (both with one step of name variants); pairs whose birth windows are more than 10 years apart are dropped; places optional (off). Persona → person for personas not accepted for anyone; persona ↔ persona across records.
- **Signals** (0–1 or unknown; unknown never counts against): given name, surname (Jaro–Winkler, variants 1, DM floor 0.85; a borrowed or a woman's surname that differs is unknown), dates (overlap by narrowness; vetoes: named alive after the death, before a known birth), sex (veto on mismatch), place, relatives (by name and by their own dates), FAN (shared associates through accepted links).
- **Score.** Weighted mean of the known signals (given 0.2, surname 0.15, date 0.2, relatives 0.2, place 0.1, FAN 0.1, sex 0.05), less when under 0.6 of the weight is known, pulled down by a different given name or surname or by relatives named differently; capped at 0.65 unless corroborated (a close date, two agreeing relatives, one relative with agreeing dates or the same linked person, a shared associate). Proposed at 0.80 or more, at most 3 per persona.
- **Results.** Candidate PersonaLinks only (`method: "entity-resolution"`, score, signals, run id), and open groups (`project.matchGroups`). Never again: a pair with a current link of any status, a dismissed group pair (`project.matchDismissed`). Each run is a ProcessingRun `entity-resolution`; the snapshot mark and a print per person (`project.settings.matching`) make the next run incremental. Decisions are user actions (`src/conclusions/matching.js`).
- **Calibration.** Acceptance per score band and per signal from decided proposals; suggested weights and threshold after 20 decisions, used only when chosen.

**Native bundle v2** (ADR-0006, extending ADR-0001/0002): `project.json` (unchanged role), `evidence.json` (library entities referenced by the project: sources, copies, pages, regions, text layers, records, personas, assertions, places, name variants, runs), `media/` (copy blobs, optional as before). Raw outputs and page caches are optional. Importing merges library entities by id and by copy hash, never overwriting existing evidence. API keys and folder handles never enter a bundle.

## Decisions

| Topic | Decision |
| --- | --- |
| Platform | Client-only, same repo, same Pages deployment (ADR-0005). No backend. |
| Storage | IndexedDB: existing database, new object stores, forward-only version upgrades with tests that existing projects survive. |
| Existing data | Kept in place. Each existing fact gets import-agent assertions citing its `sourceId` source, or the "Legacy Meridian data" source: a birth or death gives a date assertion and a place assertion, other facts one assertion. All start proposed; a one-time user step confirms those of `verified` facts. The legacy persona is linked to its person as a candidate, accepted per person by the user. Editing a converted fact adds a user-entered assertion that supersedes the old one. |
| Documents | Chromium: link the Drive-for-desktop folder with `showDirectoryPicker()` and read files on demand (handle stored in IndexedDB; permission re-confirmed per session). Fallback: file picker / drag-and-drop into blobs. |
| Text extraction | pdf.js for embedded PDF text (with word positions) and rendering; mammoth for DOCX; legacy `.doc` unsupported (convert via Drive export to DOCX/PDF). |
| OCR | tesseract.js in a Web Worker, `ron` default (configurable), versions recorded on the run. |
| Handwritten registers | Transkribus — deferred (likely needs the local companion, see Backlog). |
| Arcanum API | Deferred. Newspaper pages arrive as exported PDFs with Arcanum's text layer. |
| LLM extraction | Called from the browser with the user's own API key, stored only on the device; provider must allow browser (CORS) calls. |
| Search | In-browser full-text index (e.g. MiniSearch) with Romanian folding, fuzzy matching and Daitch–Mokotoff codes. |
| Graph | In-memory projection (plain maps or graphology), no graph database. |
| Entity resolution | Hand-rolled in JS in a Web Worker: blocking (phonetic surname key, birth decade, parish), Jaro–Winkler, date overlap, place compatibility, FAN overlap (1–2 hops); weighted score tuned from user decisions. |
| Separate component | Not now. A local "ingest companion" in a separate repo is a backlog option only if in-browser OCR/HTR or external APIs (CORS, keys) prove impractical; it would produce bundle-format evidence for import. |
