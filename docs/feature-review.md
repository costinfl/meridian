# Feature review, December 2026

Are Meridian's features complete, do they fit together, and do they serve genealogical research? Reviewed on 2026-12-21 at `849810d` (after PR #56). No code was changed by the review itself.

**Decided 2026-12-21:** start with Round 1; the *Merge or drop* table is accepted as proposed.

**Round 1 built 2026-12-22**, in two pull requests: marriages, living people and the source rule (#58); check the tree, the small repairs, Legacy facts moved and Notable people dropped (the next one).

**Round 2, first part built 2026-12-22**: parents by birth and adoptive parents of one child. **Second part, built 2026-12-22**, brought forward from Round 3 and made larger: the **tree as a 3D tree** (8). **Third part, built 2026-12-22**: the **person page** (5), with portraits; Evidence → People moved into it. **Fourth part, built 2026-12-23**: **conflicts and conclusions** (6), on facts and family ties. **Added on request, 2026-12-24**: the **forest**, a 3D tree for each family of the extended family. **2026-12-25**: Meridian's conclusions read back from GEDCOM, and pictures of people in a GEDZIP offered as portraits. The table below is the state before the rounds.

**Round 2, research log built 2026-12-26** (7): questions with the searches under them, places still to look, one entry for several people, logging from the Archives indexes, searches a conclusion rests on, a list to print, and notes in GEDCOM. This completes Round 2.

**Round 3, printable report built 2026-12-26** (9): one person or a family line, with facts, conclusions, numbered source notes and, if wanted, portraits, record images, the research log and a family chart. With the tree built earlier, the three rounds are complete.

**One list of sources built 2026-12-26**: the Sources page replaces the side panel and brings in the works of the evidence library; the same work twice can be joined. This was the last open row of *Merge or drop*.

## In short

Meridian is strong at **getting evidence out of documents** and weak at **what a researcher does before and after that**: planning a search, noting that nothing was found, weighing records that disagree, writing the conclusion and showing the result.

Do these three first. They affect the correctness or privacy of what leaves the app:

1. **Marriages are exported wrongly.** A marriage goes out as a loose event on each partner, not as the couple's marriage, unless an accepted marriage record stands behind it.
2. **Living people are exported like everyone else**, with no warning or option.
3. **Impossible dates are accepted silently.** A woman who died before she was born, with a child born after her death, was imported without a word.

## How it was checked

- **Tried in the browser** on the sample project: the timeline, family panel, a GEDCOM import of 603 people, the + relative list, the opening view of all nine Evidence sections, and a phone-width window. No page errors.
- **Checked by running the code**: the marriage, living-person and impossible-date cases.
- **Read in the code and user guide only**: everything else. The Evidence sections were opened without documents in them; their working features were checked in the browser when each was built, not again here.
- **Compared** with the Genealogical Proof Standard and, through their published descriptions, with RootsMagic and Gramps. Those programs were not run.

## Against the Genealogical Proof Standard

| Element | Meridian today | Verdict |
| --- | --- | --- |
| Reasonably exhaustive research | Search in your documents and in the Archives indexes. No list of questions, no record of where you looked or what you did **not** find | **Missing** |
| Complete, accurate citations | Down to the box on the page, with quality. But a source cannot be edited after it is added | **Strong, one gap** |
| Analysis and correlation | Matches, records per person, associates, places and calendars | **Strong** |
| Resolving conflicts | The data can say that a record contradicts a fact, but **Attach evidence** always means *supports*; only a stamp or note with another death year is marked as contradicting | **Barely there** |
| A written conclusion | Proof notes exist in the data, search and Matches, but no screen lets you write one | **Not reachable** |

## Along the researcher's path

| Step | State | What is missing or in the way |
| --- | --- | --- |
| Question | Missing | Only free-text notes and brackets |
| Search | Good | The Archives indexes do not keep a search that found nothing in a form you can cite |
| Document | Good | OCR reads Romanian only; Hungarian, German and Latin registers of Transylvania need Transkribus or AI |
| Record | Complete | — |
| Person | Scattered | Facts are on the lane, family in a panel, associates under Evidence → People, sources in another panel. There is no page with one person's whole file |
| Family | Incomplete | A marriage has no place of its own: adding a spouse adds no marriage, and it cannot be seen or edited on the couple. No divorce, and no adopted, step or foster children |
| Conclusion | Incomplete | See conflicts and proof notes above |
| Sharing | Incomplete | Bundle and GEDCOM only: no family tree chart, no printable report |

## Feature by feature

| Feature | Verdict | Note |
| --- | --- | --- |
| Timeline, eras, context lanes | Complete | What makes Meridian different. Keep |
| Dates (both calendars, about / before / between) | Complete | |
| Verified marks, rings, weak citations | Complete | |
| Family panel | Partial | Marriage and kinds of child missing. Escape does not close it, nor the other dialogs built on the same window, and it has no close button |
| Finding a person | Partial | With 611 people, Focus is one long unsorted list and + relative has no search box |
| Duplicate people | Missing | Two people of the tree cannot be merged; a second GEDCOM can easily create such pairs |
| Names | Partial | One text field; no separate surname, birth name or other names. Choosing which linked spelling to display was designed and coded, but has no button |
| Sources panel | Partial | Add, verify, remove; no edit |
| Documents, OCR, Transkribus, AI reading | Complete | |
| Records, To review | Complete | |
| Search by words | Complete | Does not find people of your tree |
| Search by meaning | Complete | A 330 MB download; the right passage came first in 15 of 22 test searches |
| Matches, Name variants | Complete | |
| Archives indexes | Complete | Rare among genealogy programs; a real strength for Romania |
| Places | Complete | |
| People (Evidence) | Hard to find | Useful, but belongs with the person |
| Legacy facts | Outlived its place | A one-time conversion with a permanent menu entry, also in new projects |
| GEDCOM import | Complete | |
| GEDCOM export | Partial | Marriages, living people. Godparent ties are not written as links either |
| Bundle backup | Partial | The reminder is one small line on the Evidence page |
| Phone | Not supported | As the guide says; the toolbar and names take most of the screen |

## Recommendations

Size is relative: S is a small change, M is like one of the recent PRs, L is several.

### Round 1: make what leaves the app right

| | What | Why | Size |
| --- | --- | --- | --- |
| 1 | **Marriage on the couple**: date, place, citations and divorce in the family panel, shown on both timelines from that one entry, exported as `MARR` / `DIV` | Other programs lose the marriage today | M |
| 2 | **Living people on export**: leave out, or export as *Living* without details; people with no death and born less than 100 years ago count as living unless you say otherwise | Privacy of relatives | S |
| 3 | **Check the tree**: a list of impossible or unlikely dates (death before birth, parent too young or dead, event after death), with *It is right* to put one aside | Catches misreadings and wrong matches | M |
| 4 | **Small repairs**: edit a source; search box for people; Escape closes every dialog, and a close button on the family panel; a visible backup reminder; correct the user guide, which still calls record extraction and matching future work | Daily friction | M |

### Round 2: the person's file and the proof

| | What | Why | Size |
| --- | --- | --- | --- |
| 5 | **Person page**: facts with their evidence, family, records, associates and sources of one person. With it, a child can have **both sets of parents**, by birth and adoptive (decided 2026-12-22) | Gathers what is now in four places | L |
| 6 | **Conflicts and conclusions**: attach a record as *supports* or *contradicts*, see the two side by side, write why you decided as you did | Two of the five elements of proof; the data model is ready | M |
| 7 | **Research log**: questions per person, where you looked, what you found or did not find; Archives index searches can be logged with one click | The first element of proof | M |

### Round 3: showing the result

| | What | Why | Size |
| --- | --- | --- | --- |
| 8 | **Tree chart**: ancestors and descendants of the focus person; a click makes someone the focus | The view relatives expect, and a way around a large tree | M |
| 9 | **Printable person report** with numbered source notes and the proof notes | Something to give to family or an archive | M |

### Later, if you need them

- **Merge two people** of the tree (M). Move this up if you import GEDCOM files from others.
- **OCR in Hungarian, German and Latin** (S to M; a larger download). Move this up if you work on Transylvania.
- **Adopted, step and foster children** (S), **birth name and other names** (M), **godparents in GEDCOM** (S).

### Merge or drop

| What | Proposal | Reason |
| --- | --- | --- |
| Legacy facts | **Move** into Settings & tools, shown only while something is left to convert | One-time step |
| Evidence → People | **Merge** into the person page (5) | Same subject, two places |
| A source's own *Verified* switch | **Drop** as a condition for export | It silently leaves the citation out of a verified fact; the citation's quality now says this better |
| Sources panel and Documents' sources | **Merge** into one list | Two lists of the same works, linked behind the scenes |
| Notable people of these places | **Drop** | Off by default, slow for a large town, and not about your family |
| Display-name choice | **Finish** with the person page (5) | Coded, never reachable |
| Search by meaning | **Keep as it is**, build no more on it | Optional and off by default, but costly for what it adds |

Everything else stays. I found no other feature that duplicates another or works against the purpose of the app.

## What I would not build

- **Online sync or shared editing**: it needs a server, against ADR-0005 and the promise that data stays on your computer.
- **DNA tools**: a field of its own, well served elsewhere.
- **More AI**: reading and extracting on demand is enough; the gaps above are not AI problems.

## Sources

- Genealogical Proof Standard: [Wikipedia](https://en.wikipedia.org/wiki/Genealogical_Proof_Standard), [FamilySearch](https://familysearch.org/blog/en/genealogicalproofstandardpart2), [GenealogyBank](https://www.genealogybank.com/genealogical-proof-standard). These are descriptions of the standard, not its publisher's own text.
- RootsMagic: [tasks and research logs](https://help.rootsmagic.com/RM10/tasks-page.html), [features, including problem search](https://rootsmagic.co.uk/about/features/).
- Gramps, options for living people and reports: [Wikipedia](https://wikipedia.com/wiki/GRAMPS), [LinuxLinks](https://www.linuxlinks.com/gramps).
