# Meridian — Family Time Atlas

> *Meridian: the cartographic line you read positions from — echoing the vertical crosshair that anchors every life to shared historical terrain.*

Meridian is a genealogical timeline. Instead of a family tree, it lays lives out as horizontal lanes on one shared, zoomable year axis, with local, national and world history above them. You read a family as parallel biographies: who was alive at the same time, how old each person was in a given year, which wars and reforms they lived through.

![The Meridian timeline: era names and context lanes on top, the focus person in the middle, relatives below](docs/images/timeline.png)

It runs entirely in your browser. There is no server and no account, and your data stays on your computer.

**Use it now:** <https://costinfl.github.io/meridian/> (the app is published from this repository with GitHub Pages).

## Contents

- [What you can do](#what-you-can-do)
- [Five-minute tour](#five-minute-tour)
- [Your data and backups](#your-data-and-backups)
- [Run it locally](#run-it-locally)
- [Documentation](#documentation)
- [Project status](#project-status)
- [Browser support](#browser-support)

## What you can do

- **Compare lives in time.** One *focus* person, any number of relatives below, history above. Hover anywhere and a crosshair shows the year and everyone's age.
- **Record a life.** Birth and death, point events (marriage, office, property, military…), roles and occupations as bars, named groups of years, research brackets with notes, and full-height era bands.
- **Keep your sources.** Attach scans, documents, audio, video, links or transcriptions; cite them from any item; pin an image to a year.
- **Separate what you know from what you suspect.** Every fact is *unverified* (dashed, hollow) until you mark it *verified* (solid, ✓).
- **Organise several projects**, each saved automatically in the browser.
- **Share and back up** with a single `.zip` bundle, and exchange data with other genealogy software through GEDCOM (read 5.5.1; write 5.5.1 or 7.0, with the records behind your facts cited and, if you like, the page images in a zip).

## Five-minute tour

1. Open the app. The first time, it loads a sample project: the Hariton family of Ploiești and Săhăteni, Romania.
2. **Scroll** to zoom, **drag** to pan. Move the mouse over the board to see the year and each person's age.
3. Choose another person in the **Focus** list, or click **+ relative** to add a comparison lane.
4. Click any marker or bar to read its details.
5. Turn on **research mode** to edit: click an item to change it, click empty space in a person's lane to add an event, or drag across a lane to add a period, group or bracket.
6. Open **Sources** to add a document or link, then cite it from an item.
7. Use **Export ▾ → Meridian project (.zip)** to save a backup.

The full walkthrough is in the [user guide](docs/user-guide.md).

## Your data and backups

- Everything is stored in your browser's IndexedDB, on your device, for the site you opened (the public site and a local copy keep separate data).
- Changes are saved automatically about 1.5 seconds after you stop editing. A red dot next to the project name means a save is pending.
- **Browsers can delete site data** (when you clear browsing data, in private windows, or when the disk is nearly full). The `.zip` bundle is your backup: export one regularly and keep it somewhere safe.
- A bundle contains the whole project and its attached files. Import it on any computer with **Import**.

## Run it locally

You need [Node.js](https://nodejs.org/) 22.22.2 or newer and a current npm.

```bash
git clone https://github.com/costinfl/meridian.git
cd meridian
npm install -g npm@latest   # the lockfile needs a recent npm (see note below)
npm ci
npm run dev
```

The app opens at <http://localhost:5173/meridian/> (note the `/meridian/` path).

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server with hot reload |
| `npm test -- --run` | Run the test suite once (`npm test` watches for changes) |
| `npm run build` | Production build into `dist/` |
| `npm run preview` | Serve the production build locally |

**If `npm ci` fails** with "package.json and package-lock.json are not in sync", your npm is too old. Either update it as shown above or run `npx -y npm@latest ci` without installing anything globally.

More detail, including the test setup, deployment and troubleshooting, is in the [development guide](docs/development.md).

## Documentation

| Document | For |
| --- | --- |
| [User guide](docs/user-guide.md) | Using the app: every screen, button and file format |
| [Development guide](docs/development.md) | Running, testing, building, deploying, contributing |
| [Architecture](docs/architecture.md) | How the code and data are organised |
| [Architecture decisions](docs/adr/README.md) | Why key choices were made (ADR-0001 to 0006) |
| [Evidence layer design](docs/evidence-layer/evidence-model.md) | Target design of the evidence features |
| [Evidence layer plan](docs/evidence-layer/IMPLEMENTATION_PLAN.md) and [progress](docs/evidence-layer/PROGRESS.md) | What is being built, phase by phase |

## Project status

The timeline, sources, projects, bundles and GEDCOM exchange work today.

An **evidence layer** has been added in phases: document ingestion, OCR, extraction of people and facts with a citation to the exact region of a scan, search, and matching of the same person across records. All ten phases (0 to 9) are built: the data model, storage, conversion of existing facts into evidence, reading documents (PDF and DOCX text, OCR of scans and images, and AI transcription of handwriting), and extracting records, people and facts by hand or with an AI provider (Anthropic Claude or OpenAI, with your own key), reviewing them and attaching them to timeline facts, and searching everything read (with Romanian spelling folding, name variants and sound-alike names, and, if you turn it on, by meaning: *died of cholera* finds *a murit de holeră*, with a language model downloaded once and run in your browser). Handwritten pages can also be read in Transkribus: import its PAGE XML export, or send a page directly with your Transkribus account. Dates show both the Julian and Gregorian calendars. **Their page** gathers everything known about a person: facts with their evidence, family, records, sources, a portrait, and who stood beside them in the records (godparents, witnesses, informants, neighbours), and the timeline gives precise kinship labels (great-grandfather, first cousin once removed, brother-in-law, related twice…). A **Matches** view proposes which person named in a record is which person of your tree (and groups records of someone not in the tree yet), on your device and without AI; nothing is linked until you accept it. A **Name variants** screen lists the spellings you paired (Ioan – Iohannes), for given names, surnames or both, suggests more from your records and tree (with the usual Romanian forms of given names), and shows where each name occurs; nothing is paired until you choose. A **Places** view keeps one place list for records, tree and context lanes, with names and the units places belonged to over time (from Wikidata, GeoNames with your own free user name, or by hand); Meridian suggests which place a text is, and you confirm. A stamp or margin note can be linked to the entry it is on, and its person is then proposed for the same person of your tree. A page scanned sideways or upside down is noticed when OCR reads it poorly: Meridian suggests the turn that reads well, and one click turns the page and reads it again. Text in Romanian Cyrillic or the transitional alphabet is kept as written, found by a Latin search, and shown with its modern Latin reading beside it; a small letter palette helps to type it. It is on by default, on its own **Evidence** page next to the timeline, and can be switched off per project in **Projects → Evidence layer**. AI (Anthropic Claude or OpenAI, your own key) is used only on demand, for one page or one drawn box at a time, after showing the estimated cost. What it does today is described in the [user guide](docs/user-guide.md#evidence-layer).

Known gaps in the current app:

- Births, deaths, events, and the ends of roles, groups and eras can carry a day and month in the calendar they were written in (both calendars are shown for Julian dates); the board places them at that date.
- People are added with **+ relative → Add new person**, on a relative's page or from Matches, and deleted from their own page (with Undo right after).
- Parents, spouses and children are edited on a person's page (click their name); GEDCOM import reads families too.
- The context lanes follow the people on the board: local history of the places they lived in, the countries those places belonged to at the time, and world history, from Wikidata (cached, place names only) or the built-in sample offline.

## Browser support

Any current desktop browser works for the timeline. Chrome or Edge is recommended, because the evidence layer will read documents from a folder on your computer through an API that only Chromium browsers provide. The app is designed for a mouse or trackpad and a wide screen.

Fonts (Fraunces, Archivo, IBM Plex Mono) are loaded from Google Fonts; without a connection the app falls back to system fonts.
