# Meridian user guide

This guide explains how to use Meridian. To install or run it on your own computer, see the [README](../README.md#run-it-locally).

- [The screen](#the-screen)
- [Moving around](#moving-around)
- [People on the board](#the-page-of-a-person)
- [Reading a lane](#reading-a-lane)
- [Editing: research mode](#editing-research-mode)
- [Verified and unverified](#verified-and-unverified)
- [Check the tree](#check-the-tree)
- [Sources](#sources)
- [Projects](#projects)
- [Saving, backup and sharing](#saving-backup-and-sharing)
- [A report to print](#a-report-to-print)
- [GEDCOM](#gedcom)
- [Evidence layer](#evidence-layer)
- [Limits you should know about](#limits-you-should-know-about)
- [Questions and problems](#questions-and-problems)

## The screen

![The Meridian timeline](images/timeline.png)

From top to bottom:

| Area | What it shows |
| --- | --- |
| **Toolbar** | Project name, focus person, and the main actions |
| **Eras** | The names of the era bands (e.g. *Kingdom of Romania*), when the project has any; each band's shading runs down the whole board. Click a name to open the era. A name stays at the left edge while its era began before the view; names that would overlap take a second row |
| **Context** | History lanes that follow the people on the board: **Local** (the places they lived in), **National** (the countries those places belonged to at the time), **Global** (the world over their combined lifetimes). See [Context lanes](#context-lanes) |
| **Years** | The time axis, shared by every lane |
| **Focus** | The person you are studying |
| **Compare** | Relatives you have added, one lane each |
| **Status bar** | Short hints on the left; on the right, `local`, `national`, `global` switch each context lane on or off |

Toolbar buttons, left to right:

| Control | Action |
| --- | --- |
| Project name | Opens **Projects** (create, open, rename, delete). A red dot means changes are waiting to be saved |
| **Focus** | Chooses the focus person |
| **+ relative** | Adds a comparison lane |
| **Check the tree** | Lists dates that cannot be right or are unlikely, with their number. See [Check the tree](#check-the-tree) |
| **Back up** | Appears when this project has changed and its last bundle is over 14 days old, or it never had one. A click saves the bundle |
| **research mode** | Switches editing on and off |
| **Legend** | Explains the event markers |
| **Context source** | **Wikidata + built-in** (looks up history on Wikidata) or **Built-in only (offline)** |
| **Import** | Loads a Meridian bundle (`.zip`) or a GEDCOM file (`.ged`, or a GEDZIP `.gdz`) |
| **Export ▾** | Saves a Meridian bundle or a GEDCOM file, or makes a [printable report](#a-report-to-print) |
| **Sources** | Opens the [Sources](#sources) page; click again to go back to the timeline |
| **Evidence** | Only shown when the evidence preview is switched on |
| **+** / **−** | Zoom in and out |
| **Fit life** | Frames the focus person's lifetime |
| **All** | Frames everyone in the project |

## Moving around

**Escape** closes the window on top, as does its **×**. If you typed something that is not saved, you are asked first.

| Gesture | Action |
| --- | --- |
| Scroll wheel | Zoom towards the mouse pointer |
| Horizontal scroll (trackpad) | Pan |
| Drag | Pan (when research mode is off) |
| Move the mouse over the board | A vertical line follows the pointer; the year is shown on the axis and each person's age at that year appears on their lane |
| Hover a marker | A tooltip with its details, including the day and month when known |
| Click a marker, bar, group or bracket | Opens its details |

Zoom and position are remembered per project.

## People on the board

- The **focus** person has the tall lane in the middle. Choose them in the **Focus** box: click it and type part of a name (accents do not matter) or a year of birth or death; the arrows and Enter pick, or click.
- Click **+ relative** to add someone to **Compare**. Type to find someone, as in Focus. The list shows everyone not yet on the board, with their relationship to the focus person and their years: father, mother, spouse, child, sibling, grandparent, grandchild as before, and more precise labels for everyone else: great-grandfather (2× great-…), uncle, aunt, nephew, niece, first cousin once removed, father-in-law, brother-in-law, son-in-law, stepmother, "wife of the nephew", "husband of the aunt", and ", related twice" when someone is related through two lines (for example double first cousins, or cousins who married). "relative" is left only when no line is found in the tree.
- Each comparison lane has **⌖ focus** (make this person the focus; the previous focus moves to Compare) and **×** (remove the lane; the person stays in the project).

- **+ relative** also has **Add new person**: type a name; the person is added to the board and their page opens.

## The page of a person

Click a person's **name** in their lane to open **their page**: everything Meridian knows about them in one place. It opens from the tree's card (**Open their page**), from **Check the tree**, and from any relative's name too. **← Back to …** returns to where you came from; the address (`#person=…`) survives a reload, and the browser's Back button works.

![The page of a person](images/person.jpg)

- **On top:** the portrait or initials, the name, birth and death, and how they are related to the focus person, with the nearest common ancestors. Change the name, the sex and **Living** here. **Focus on the timeline** and **Show on the tree** go there.
- **Shown as** appears when their linked records spell the name otherwise, for example in Hungarian. Choose which name Meridian shows. The name you entered is kept, and GEDCOM uses that one.
- **Facts,** in date order: each with its date, place and note, its citations and the records it rests on (**Open the page** goes there), and whether it is verified, has no source yet, or stands on weak citations only. **Edit** and **Add a fact** open the same form as on the timeline, also outside research mode.
- **Family:** set or change the **father** and **mother**, add or remove **spouses**, and add **children**. Each box finds someone already in the project as you type, or adds the name you typed as a **new person**. A person cannot become their own ancestor, and you confirm before a parent is replaced. Kinship labels and Matches follow at once.
- **Sources** lists every source their facts cite or that is linked to them, once, with the facts that use it.
- **Portrait.** **Add a portrait…** takes a picture from your Sources, or one you upload, which is added to Sources. Put the round frame over the face: drag it (or use the arrow keys) and size it with the slider (or **+** and **−**). A group photo can serve several people. The picture itself is never changed. **Change portrait…** moves the frame, takes another picture or removes the portrait; the picture stays in Sources. The portrait shows here and on the tree; without one, or when its file is missing, initials show.
- **Records** (with the evidence layer on) lists every record linked to the person, also for someone not on the board: in date order (undated last), with their role in it, the other people of the record (*also in it: Ioan Hariton (father)*) and what it is evidence for (*evidence for: Birth*, or *not used yet*); **not used yet** filters the list. **Open the page** goes to the record in Evidence; in research mode, **Use for a fact…** works as on the lane, and records still **waiting in Matches** for them are listed apart.
- **Marriage and divorce** belong to the couple: one entry, shown on both timelines (*Marries …*, *Divorces …*). Under **Family** each spouse has a line such as *married 12 October 1875 (Julian), Săhăteni* with **Edit**, or **Add marriage** and **Add divorce**. A change made from either partner's timeline is a change for both, and **Delete** takes it from both. Without a year it shows on this page only. Removing the spouse (**×**) removes the marriage too, and asks first.
- **Marriages you already have as separate events** are offered in the same place: *Found on their timelines: 1875 (Dumitru), 1875 (Elena)*, with **Join into one marriage**. The notes, citations and evidence of both are kept, once each. When the dates or places differ you choose which to use, and the other is kept in the note; untick an event that is not this marriage. It stays **Verified** only when both were. **Undo** is offered until you change something else. An event is offered only when it names the spouse, or when the person has just one spouse and it names nobody else.
- **Living** at the top is *automatic*, *yes* or *no*, and matters when you export GEDCOM. Automatic says how it was worked out: a death or burial means not living; else a birth (or a possible birth) less than 100 years ago means living; without a birth, their other dates and those of their children are used; when nothing tells, they count as living.
- **Delete person…** at the bottom of the page removes someone from the tree. It first says what goes: their facts, their links to parents, spouses and children (children keep their other parent), their record links, and the evidence attached to their facts. Click **Delete** to confirm. The people in the records that were linked to them go back to waiting in **Matches**, and Meridian rechecks Matches at once (on your device, no cost), so they are proposed for other people of your tree; the notice says how many were proposed. Their marriage stays with their partner as an ordinary event (one without a year goes, and the question says so). The documents and everything read in them are kept. A notice offers **Undo** until you change something else (moving or zooming the board does not count) or close it with **×**; after that, only an earlier bundle brings the person back. The last person of a project cannot be deleted.
- **Adopted children.** On the child's page, tick **adoptive** beside the father, the mother or both. The board then says *adoptive father*, *adopted child*; the parent's age at the birth is not checked; and in Matches a baptism that names another mother does not count against the child. **Add the adoption to the timeline…** puts it on the child's lane (❦), where it can explain an inheritance or a property that came later. GEDCOM files carry it both ways. 
- **Parents by birth and adoptive parents.** A child can have both. Once a parent is marked *adoptive*, their page shows **Parents by birth** and **Adoptive parents**, each with a father and a mother; for a child whose parents by birth are entered, **Add adoptive parents…** opens the second group. When a step-parent adopts, the other parent stays in both as the parent by birth. Relatives of both families have names, and those through the adoption say so (*grandparent, by adoption*); somebody related both ways has the relation by birth. A baptism offers the parents by birth even when the adoptive ones are there, and an adoption record offers the adoptive ones. A child has one set of each kind: note a second adoption in the text of the first. When a GEDCOM file gives a child two families and marks neither as adoptive, the first is used and the import message says so.
- **Associates** (with the evidence layer on): everyone they stood beside in the records: godparents, witnesses, informants, neighbours from the same house. Each record shows its kind, date, place, source and page, their own role, and the others named in it with their role, the relation the record states, **same house** when the house number is the same, and the person of your tree they are linked to; click that name for their page. Links you **accepted** are followed, links not decided yet are shown as **possible**, rejected ones are never used. Filter by **Records with a** role and by **Years**; **Steps** 2 also shows the records of the people linked to those associates. Nothing here is saved: it is worked out from your records and tree.

### When records disagree

![A fact, its records and the conclusion](images/weigh.jpg)

Under a fact, *1 record to weigh* means that a record does not agree with it. **Compare** puts the fact and its records side by side: date, place, role, source, and a link to the page. Say for each record:

- **Supports**: you accept it as evidence for the fact all the same.
- **Contradicts**: it says something else, and you keep your fact.
- **Not a conflict**: it can be left aside, for example an age that was guessed.

Supports and Contradicts also attach the record to the fact. The fact itself never changes by this, and every click has **Undo**. If the record is right and your fact is wrong, change the fact with **Edit**.

**What Meridian compares.** Only values you confirmed, in records attached to the fact or accepted for the person in Matches:

| Fact | A record disagrees when |
| --- | --- |
| Birth | a birth record or a *born* date cannot be the same date; a baptism is before the birth; a stated age gives a birth more than 3 years away |
| Death | a death record or a *died* date cannot be the same date; a burial is before the death |
| Marriage, divorce, events, roles, groups | the date of a record attached to that fact is outside the fact's dates |
| The places of all these | both places are linked to the gazetteer and neither lies inside the other |

*1849* and *12 March 1849* agree. Julian and Gregorian dates are compared as days. Places not linked to the gazetteer are never called a conflict, since two spellings may be one village.

**Parents.** When a record names another father or mother, the **Family** part says so at that parent, with **Not a conflict**. A parent written with fewer or slightly different names (*Maria* for *Maria Hariton*) is not another parent.

**Write a conclusion…** answers *Why did you decide this way?* on any fact, parent or marriage, whether or not records disagree. **Reword** and **Remove** keep what you wrote before under **Earlier wordings**, with its date. Conclusions go with the project's bundle and with GEDCOM, and **Search by meaning** finds them.

**The question comes back** when you change the fact's date or place, or when the record's value changes. **Evidence → To review** lists every open one as **Conflicts to weigh**.

### The research log

The **Research** part of a person's page keeps what you want to find out and where you looked, also when you found nothing.

- **Add a question…** (*Who were Ion's parents?*). It is open until you **Answer…** it; the answer and its day are kept. **Open again** takes that back.
- **Add a search…**, under a question or on its own: **where** (your sources and the places you named before are suggested; a source's own title links to it), **what for**, the **years covered**, the **people** it is for, and a note such as *1848 is missing; pages 12 to 15 unreadable*.
- When a new entry names a place that is already in the log for one of the same people, with overlapping years, the earlier entry is shown above the result. You can still save the new one.
- Its result is **Still to look**, **Found**, **Nothing found** or **Unclear**. For a place still to look, press **I looked…** afterwards and say what came of it; the day is kept, and you can change it.
- A search for several people is one entry, shown on each one's page (*also for Ana Hariton*).
- **Change** and **Delete** can be undone right after. Deleting a question keeps its searches. The log holds working notes: a change replaces the old words.

**Evidence → Research log** has the entries of the whole project: places **still to look**, grouped so that one visit serves everybody, open questions, other searches done and answered questions. Filter by words, person or result. **Save or print the list…** gives the open questions and the places still to look, with room to write, as a web page that opens on a phone without internet (or on paper). Living people are in it by name: it is for your own use.

**From the Archives indexes:** after a search, **Log this search…** opens an entry already filled in. With no entries listed it proposes *Nothing found*; when entries are listed, or some registers of the place were not read, you choose the result. After a search for many people in **Matches**, **Log “nothing found” for N people** makes one entry for those with nothing listed; people who could not be searched, or whose entries you saved before, are not in it.

**In a conclusion:** while you write one, the finished searches for the people it is about are listed; tick those it rests on. It then says *Rests on 3 searches, 2 of them found nothing*; click to see them. Deleting a search that a conclusion rests on asks first.

Nothing is logged by itself. The log is in the project, its backups and its bundles.

### A research task for an AI agent

An AI agent that can search the web can look for a person while you do something else. Meridian writes the task and reads the answer; you start the agent yourself, wherever you use one. Meridian sends nothing.

**1. The task.** In the **Research** part of a person's page, press **Research task for an agent…**.

- Tick **what to look for**: what is missing or not settled, your open questions and places still to look, their life and times, and anything **in your own words** (one question on each line).
- **Living people** are named only if you tick them. The others appear as *a living person, not named here*. For a task about somebody living, tick them first.
- **Read the text before you give it away.** Notes you typed are in it as they are. Meridian points out full names of living people that are still in them, but cannot see a first name alone or a hint.
- **Copy the task**, or **Save as a file**, and give it to the agent. Pictures are not in it.

**2. The answer.** The agent gives back a file or a text. Press **Read the agent's answer…**, choose the file or paste the text, and untick what you do not want.

- **Records found** become records with proposed values in **To review**. The link to the person waits in **Matches**, with the agent's reasons for and against. The person's facts change only when you use a record there, as with any other record.
- **Background** becomes context events of yours, with their source.
- **Searches made** go into the research log, marked *by a research agent*. No question is answered by itself.
- **Undo the background and searches** takes those out again; a record you do not want can be withdrawn in To review. **Evidence → Documents → Found by research agents** lists them all, also those withdrawn, which can be restored there.

If something does not fit the format, Meridian says what, keeps the rest, and offers **Copy a message for the agent**. Reading the same answer twice adds nothing.

**The agent's words are not proof.** What it quotes is shown as *not checked*, with a link to the page. Open the page and compare before you confirm; agents can misread or invent.

## The family tree in 3D

**Tree** in the toolbar opens the family of the focus person as a large tree that you can turn all the way round.

![The family tree](images/tree.jpg)

- **Who is where.** The focus person sits at the foot of the trunk. Their **ancestors are the roots**, their **descendants the branches**; brothers and sisters are small stems beside the trunk, and spouses sit beside their partners. The colour of a ring is the family line. Parents and children by adoption are joined by lighter wood wound with a ribbon. A thin green vine joins two parents, or people related a second way (cousins who married).
- **Moving around.** With the mouse: drag to turn, scroll to zoom, right-drag to move. On a phone or tablet: one finger turns, two fingers zoom and move. With the keyboard: the arrows turn, Shift with the arrows moves, **+** and **−** zoom, Home shows everything. **Whole tree** steps back again.
- **Select somebody** by clicking them, or type a name or year in **Find**. Their line to the focus person lights up, and a card shows their dates and places, how they are related, and how many children and facts they have. From there: **Open their page**; **Grow the tree from here**, which makes a tree around them (**Back to …** returns; the timeline does not change); **Focus on the timeline**, which makes them the focus person and goes there.
- **Not on this tree:** uncles, cousins and in-laws' families are not drawn here. They have their own trees in the **Forest**; or find them by name, then **Grow the tree from here**.
- **Large families:** the 300 people nearest to the focus person are drawn. A small number such as **+4** on somebody says how many relatives are left out there; select them, then **Show 4 more relatives**.
- **As a list** shows the same people by generation, with the same buttons. A browser that cannot draw in 3D shows the list at once. If your device is set to reduce motion, nothing moves by itself.

### The forest: a tree for each family

![The forest](images/forest.jpg)

**Forest**, beside **Tree** at the top of the page, shows the extended family as trees standing together: one for each family joined to the focus person's by birth, marriage, partnership or adoption, and the project's other families apart from them. Your own family's tree is in the middle.

- **A family's tree** grows from its oldest known ancestor, who sits at the foot of the trunk. Above are all the descendants, through sons and daughters, with their partners. The tree has the surname of its oldest ancestor, on a sign at its foot. Two families of one name say who they come from: *Hariton, from Stoian (1790)*. When you enter an older generation, the tree starts there.
- **The same person can stand on several trees.** A mother is on her husband's family tree and on her parents'; her children are on both, and an adopted child is on both families' trees.
- **The jump.** A small leaf on somebody means that their own family has another tree. Select them, then **Go to the Văleanu tree**: you land at the same person there. **Also on** names the other trees they stand on, and an arc of light leads to each. **Back to the Hariton tree** retraces your steps. The same button is on the card in the **Tree** view, so a grandparent on the mother's side leads straight to that family's tree.
- **Other trees:** click a tree or its sign to go there, or move over to it. **Whole tree** shows the tree you are at, **Whole forest** all of them. **Find** reaches everybody in the forest.
- **Who gets a tree.** A father hands on his surname, so a man with children always has a tree of his own name or his forefathers', also when his parents are not entered. Others who married in and have no parents entered stand on their partner's tree. Enter a parent, and their family's tree grows.
- **As a list** shows the trees by name, each with its people by generation.

**Families with no known link** to the focus person stand apart, at the edge of the meadow, with a dashed sign. Once a birth, marriage or adoption links them, they move in with the others. Somebody without any relative entered has no tree.

The page only shows the project: nothing in it is changed there, but portraits and names changed on a person's page show here at once. The tree is drawn on your own device.

## Reading a lane

| Mark | Meaning |
| --- | --- |
| Thick line | The person's life, from birth to death |
| Circle at the start | Birth |
| Square at the end | Death |
| Diamond with a year and label | An event. Its colour shows the type: marriage, office or role, property, military, birth, death, media, or note (see **Legend**). Labels hide when you zoom far out |
| Labelled bar | A role or occupation over a span of years (for example *Mayor of Ploiești*). Overlapping bars stack |
| Dashed box with a tab | An event group: a named range of years that ties events together (for example *Săhăteni estate*) |
| Curly bracket with italic text | A research bracket: your own note about a range of years |
| Small image marker | A media pin: a picture or document attached to a year |
| Full-height coloured band with a label | An era that applies to the whole board (for example *Communist regime*) |

Solid, filled marks are **verified**; dashed, hollow marks are **unverified** (see below).

## Context lanes

The three lanes at the top follow the people on the board (the focus person and everyone in Compare):

- **Local**: the history of every place they lived in. A place comes from a birth or death place, or from the **Place** of a life event, role or event group (open the item, fill **Place**). A place holds from its year until the next place; a role with a place (e.g. *Student*, 1870–1874, București) holds for its years. Add a relative born in another city and that city's history joins the lane.
- **National**: the history of the countries those places belonged to **at the time**: Ploiești was in the Principality of Wallachia until 1859, the United Principalities until 1881, then the Kingdom of Romania; Cluj was in Austria-Hungary until 1918. States of one line (Wallachia → … → Romania) make one chip.
- **Global**: the world's wars, revolutions, treaties, disasters and epidemics over the combined lifetimes on the board.

A lane grows with its overlapping periods (wars, epidemics, regimes), up to six rows; what does not fit is counted as **+N more** at the right (hover for the list). Drag a lane's **bottom edge** to make it taller or shorter (or focus the edge and use ↑/↓); the height is kept in the project. **Double-click** the edge to go back to the automatic height.

Each place or country is a **chip** in the lane's header (one place, one chip: a place written another way, such as *com. Săhăteni* beside *Săhăteni*, joins the chip of the place in your list that carries that name; its hover says *also written …*); click it to fade its events (click again to bring them back). Events from the years when nobody on the board was there are dimmed: a protest in Cluj shows clearly only for the years someone on the board lived in Cluj. Hover a dot for its label when there is no room to write it.

**Places** (in the Local header) shows how each place was matched on Wikidata and the countries it belonged to; **Change…** picks another match, **None** keeps it off Wikidata. A place found automatically is a suggestion: **Confirm** makes it yours (matching then uses it too). The places go into your place list (**Evidence → Places**), shared with your records. In research mode, click a context lane to add **your own context event** (or drag for a period) and choose its place or country; your events are drawn in the focus colour.

**Your records.** With the evidence layer on, the Local lane also shows what you read in the registers of its places: one small square a year, *1850 · 2 baptisms, 1 marriage · your records*. A record counts when its place (as read) is linked to the chip's place in your place list (**Evidence → Places**), and also where someone in it lived (a linked residence: a death registered in Ploiești of a man living at Săhăteni shows at Săhăteni too, with *lived here: …* in the list). A record whose place link is still a suggestion counts too, but the square is hollow until you confirm it (hover says *1 not yet confirmed*). Records with no date cannot be placed on a year; the chip's hover counts them (*1 undated record of yours*). Hover a square for the names; click to list the records, and **Open the page** to go to the record on its page in Evidence. Records read at the place under any of its names (*com. Săhăteni*, an older name) but not linked yet don't show; the chip's hover says how many, and the place's row in **Places** says which texts, with **Review in Places**: it opens **Evidence → Places** on those texts, where you link them as usual. **Records here (n)…** on a place's row in **Places**, **Show all records here…** in a square's list, or a **double-click** on the place's chip lists every record of the place at once: by date (undated last), with *N records · 4 baptisms, 1 marriage · K undated* and a button per kind to show only those; each row says who is in it (*also in it: …*; a name accepted for someone in your tree is a link to their page), *lived here* and *place not yet confirmed* as in the square's list, with **Open the page**. Below come the records **read here, not linked yet**, with **Review in Places**. This works in **Built-in only** too: nothing is looked up.

**Refresh history** (in **Places**) looks everything up again on Wikidata instead of using what this device remembers, for example after Wikidata was corrected. Your place matches are kept.

**Where the history comes from.** With **Wikidata + built-in** (the default), Meridian looks the places up on Wikidata: only place names and years are sent, never anything about your people. Answers are kept on this device for 30 days, so the second time is instant and works offline. The first look-up can take a minute or two (Wikidata is slow for big countries); events appear as they arrive, with "looking up… 3/14" in the Local header, and "partly offline" if Wikidata did not answer (it is tried again next time). **Built-in only (offline)** uses no network: the built-in Romanian history (Ploiești, Săhăteni, Romania, the world) and your own events. Switching to it during a look-up stops the look-up at once (answers still on their way are ignored); switching back starts it again.

## Editing: research mode

Click **research mode**. The button shows a ✓ while it is on, and dragging no longer pans the board.

| To do this | Do this |
| --- | --- |
| Change an item | Click it, edit, **Save** |
| Delete an item | Click it, then **Delete** in the editor. A bracket also has a small × next to its text |
| Change an era | Click its label at the top of the board |
| Add an event | Click empty space in a person's lane at the right year |
| Add a role, group, bracket, era or media pin | Drag across a person's lane over the years it covers, then pick the type in the editor |
| Add your own context event | Click a context lane |
| Add a context period, or an era band | Drag across a context lane, then choose **Context period** or **Era band** |
| Edit birth or death | Click the birth circle or death square |

The editor has these fields, depending on the type:

- **Type** of item: Event, Role / occupation, Event group, Bracket, Era band, Media pin.
- **Title**, and **Year** or **From / To**.
- **Day** and **Month** (births, deaths and events, and each end of a role, group or era; optional), with the **Calendar** the date was written in. Meridian guesses Julian before 1919 (Romanian civil records changed on 31 March 1919, church registers in 1924); change it if your record says otherwise. A Julian date is shown with its Gregorian equal below the fields, for example *12 March 1850 (Julian) = 24 March 1850 (Gregorian)*. A day that does not exist in that month and calendar (31 April; 29 February 1900 is Julian only) is refused.
- **Date is** (births, deaths and events): *exact* (the default), *about*, *before*, *after*, *between* (with an **and year** field for the last year), *estimated* or *calculated*, as GEDCOM's `ABT`, `BEF`, `AFT`, `BET … AND`, `EST` and `CAL`. The preview, the hover and their page show it (*about 1850*, *between 1850 and 1855*); the marker stays at the year (the first year for *between*), with the span drawn faintly beside it: a whisker of ±5 years for *about*, *estimated* and *calculated*, a bar over the years of *between*, and a tail of 10 years fading away from the date for *before* and *after*. Matches widens the person's dates to fit: *about*, *estimated* and *calculated* ±5 years, *before* the 50 years up to it, *after* the 50 years from it, *between* its two years. When a confirmed record attached to the fact gives a full date within those years, the editor offers it: *The record gives the date 12 March 1851, within about 1850.* **Use it: make the date exact** sets that date (its year may change) and takes the qualifier off; nothing changes until you click. Adding a birth or death from a record also makes it exact.
- **Marker type** (events only) and **Colour**.
- **Source** (optional, required for a media pin): one of the project's sources.
- **Note**: details, context, or open research questions.
- **Verification**: tick when the fact is established.

Birth and death have only date, place and verification.

A role, group or era with a day or month runs from the start of its **From** day (or month) to the end of its **To** day (or month): *until March 1910* includes all of March. Each end has its own calendar. A **To** with a year alone ends where it always did, at the start of that year. A start after the end is refused (by real date, so the two calendars are compared correctly); years alone in the wrong order are swapped, as before. Brackets and your own context periods keep years only.

A fact with a day or month sits at its date within the year (zoom in to see it; a Julian date sits at its real day, so 25 December 1850 (Julian) is just after 1851 begins); a fact with a year alone sits at the start of its year. Hover a marker to see its full date. The age shown at the crosshair counts from the birth day when it is known. Their page shows a person's full birth and death dates under their name, and on hover over a relative's years.

Turn research mode off to pan by dragging again. With it off, clicking an item shows a read-only view with its source.

## Verified and unverified

Every fact starts **unverified**. Tick **Verified** in its editor when you are satisfied it is established, ideally with a source attached.

- Unverified: dashed outline, hollow marker.
- Verified: solid outline, filled marker, and a ✓ in labels and tooltips.

Verification matters for exchange: **GEDCOM export contains only verified facts** (and those with confirmed records behind them, or checked weak citations), so unconfirmed guesses do not spread into other people's trees. The Meridian bundle always contains everything.

Sources have their own **Verified source** switch. It is your own mark that you have checked the source; it does not decide what is exported. A fact that goes into a GEDCOM file takes all its sources with it, marked or not.

## Check the tree

**Check the tree** in the toolbar lists dates that do not fit together. Nothing is changed or blocked.

- **Impossible:** a death, burial or baptism before the birth; a burial before the death; an event or role before the birth; a parent born after the child or under 12; a mother who died before the birth, or a father over 10 months before; a marriage after the death; a date in the future; somebody who is their own ancestor.
- **Unlikely:** a life over 105 years; a parent of 12 to 14, a mother over 50, a father over 75; a marriage under 15; children of one mother born under 8 months apart (twins are fine); an event or role after the death (not a burial, a will or an event about a relative); a burial over 30 days after the death.

Julian and Gregorian dates are compared as real days. A year alone, *about*, *before*, *after* and *between* count only when no day they allow would fit.

**Open …** opens the fact to correct it, or the family; closing it brings you back to the list. **Adopted**, on a parent's age, notes that this parent adopted the child; ages are then no longer checked between them (see [adopted children](#the-page-of-a-person)). **It is right** puts a finding aside, in the project, so it travels with the bundle; **Show put aside** lists those, with **Look again**. If one of its dates changes, it is checked again. The findings are part of **N to review**, and a GEDCOM import says how many it brought.

## Sources

Click **Sources** to open the Sources page: one list of the works your facts and records rest on. It holds the sources you added to the project and, with the evidence layer on, the works your accepted records and attached values come from, each once. **All my works** adds those of your other projects and those nothing uses yet.

**Find one** by title, archive, reference, citation, note or file name, and by kind; or show only the verified ones, those nothing rests on, or those with files. **Choose one** to see its details, its files and what rests on it: every fact that cites it (click the name to open that person's page) and how many accepted records come from it. A file kept only with the project can be opened with **Read it in Documents**.

**Add a source…** and **Edit…** open the same form, in two parts:

| The work | Notes |
| --- | --- |
| Title | Required |
| Kind | Parish register, census, book, picture, web page… |
| Date | Free text, for example `1923` or `circa 1900` |
| Archive, or who keeps it | Where the original is held |
| Fond, inventory, file number | The archive reference |
| Web address, citation | The citation always travels with the project, even if the file is removed from a bundle |

| In this project | Notes |
| --- | --- |
| Description, note or transcription | Your own words about it |
| File | A picture, document, sound or film. A replaced file stays stored, since your evidence may use it |
| People, first and last year | Whom and what years it concerns |
| Verified | Your own mark that you have checked the source |

**A change to the work shows everywhere.** The form names the other projects that use it; they take the change when you next open them. If a project had worded the same field in its own way, nothing is overwritten: the source says *worded differently in the library*, and you choose the words to keep.

**The same work twice.** *2 sources may be the same* appears when two have the same title or the same file, and their dates, archives, references and web addresses do not say otherwise. *2 sources have nearly the same title*, below it, is a weaker hint: one word misspelt or missing, or the words in another order. Different numbers, volumes or kinds are not offered. Look at a pair side by side, choose the words where they differ, and **Join** them, or say **Not the same**. Citations, portraits, pins, notes, people and files all go to the joined source. **Undo** is offered until you change something else in the project or leave the page.

**Remove…** takes a source out of this project, and asks first when facts cite it: their citations of it go too. The work and its records stay in your evidence library, under **All my works**. **File missing** means the source came from a bundle without its file; its words are kept.

**Use a source**: in an item's editor, choose it under **Source** or in a citation. Works known only through your records are listed under *From your records*; citing one adds it to the project.

Attached files are stored in your browser together with the project. Large scans make bundles large.

## Projects

Click the project name in the toolbar.

- **+ New project** creates an empty project.
- **Open** switches project. **✎** renames, **×** deletes (you are asked to confirm). Deleting cannot be undone, so export a bundle first if in doubt.
- **Evidence layer** (on by default) shows the Evidence page for the open project; untick it to hide the page (nothing is deleted; see below).

The first time you open Meridian, it creates the sample project *Hariton Family* so you have something to explore.

## Saving, backup and sharing

**Saving is automatic.** About 1.5 seconds after your last change the project is written to your browser's storage. The red dot beside the project name disappears when it is saved.

**Your data lives in this browser only.** It is not uploaded anywhere. It is also not protected from the browser: clearing site data, using a private window, or a nearly full disk can remove it.

**Back up with a bundle.** **Export ▾ → Meridian project (.zip)** saves one file containing:

- `project.json`: the whole project, including every source's details and citation;
- `media/`: the attached files;
- `evidence.json`: evidence the project refers to, if you use the evidence preview.

**Portraits of living people.** When living people have portraits, **Export ▾ → Meridian project (.zip)** says how many and asks whether to include them. **Leave them out** removes the portraits and their picture files from the saved file. A picture with another use stays (a fact cites it, or it is also the portrait of someone not living), and the question says so. The titles of the sources stay, and so does everything else about living people. Your own project does not change, and such a file does not count as a backup. **Back up** in the toolbar never asks and always keeps everything.

**Restore or share** with **Import**, choosing the `.zip`. An imported project is added as a new project named "… (imported)"; it never replaces an existing one.

You may delete large files from the `media/` folder of a bundle before sharing it. The project still imports, and those sources keep their citation and are tagged **File missing**.

## A report to print

**Report…** on a person's page, or **Export ▾ → Printable report**, makes something to read on paper: for a relative, an archive or your own folder. Choose on one side and see the report on the other.

- **About:** only them, or them with their ancestors or descendants, for as many generations as you like. Everybody has a number, and family members with a section of their own are followed by it. A report holds at most 300 people, the nearest first.
- **Include:** the family chart, portraits, images of the records, the research log, and facts not verified. Those carry the words *not verified*. A fact counts as verified as in the GEDCOM export: you ticked it, or a confirmed record supports it.
- **Living people:** as *Living*, left out, or in full. Their conclusions, searches and record images go with them. Names you typed in other people's notes, conclusions, sources or research log are not searched, so check those. For a report about a living person, choose **In full**.
- **Each person on a new page**, for a family line, makes a print you can hand out or file person by person. It takes more paper.
- **Title** and **Prepared by** are for this report only and are not saved.

Each person has their family, their facts in date order with your notes and conclusions, and other records accepted for them. Small numbers lead to the **source notes** at the end. If records and facts disagree and you have not settled it, the window tells you how many such conflicts there are, and the report says so under the fact or the parent: *Not settled: a baptism record says 2 May 1851*. Untick **Conflicts not settled** to leave these lines out.

**Print** opens the browser's print window, where you can also save a PDF. **Save as a web page** makes one file, pictures included, that opens in any browser without internet. Many record images make it large; the window then says how large.

## GEDCOM

GEDCOM is the common exchange format of genealogy programs. Meridian reads and writes versions 5.5.1 and 7.0.

**Export** (**Export ▾ → GEDCOM**) opens a small dialog: choose the version (**5.5.1**, read by most programs, or **7.0**, the newer standard), and whether to **Include the records' images**. It shows what will go out (*10 people · 2 facts with sources · 4 linked records · 3 record images*). The file has:

- every person with name and sex;
- family links (parents, spouses, children);
- **only verified** births, deaths, events, roles and groups; a day and month are written as GEDCOM dates (a role as `FROM @#DJULIAN@ 12 MAR 1900 TO JUN 1925`; a group keeps its years in brackets and adds its exact dates to the note) (`@#DJULIAN@ 12 MAR 1850` for a Julian date, `@#DGREGORIAN@ 12 MAR 1850` for a Gregorian date before 1919, plain `12 MAR 1925` after; `MAR 1850` for a month alone; a qualified date as `ABT 1850`, `BEF 1850`, `AFT 1850`, `BET 1850 AND 1855`, `EST 1850` or `CAL 1850`), so other programs and Meridian read them the same way;
- the **marriage and divorce** of each couple, on their family (`MARR`, `DIV`), by the same rule, with date, place, note and citations. Marriages not joined yet still go out as events; the dialog counts them;
- the sources those facts cite, whether or not a source is marked **Verified**;
- with the evidence layer, **the records behind your facts**, and also any fact not ticked **Verified** that has a confirmed record behind it (the record counts as its verification): each fact cites the confirmed values it was read from, as a citation of the library source with where it is (`PAGE registru-1850.jpg, f. 12v`) and the words as written (`TEXT Ion: născut la 2 mai 1850`);
- **the records you accepted in Matches**: a record of the same event as a fact whose date agrees is cited on that fact (a death record on the death); a marriage of a couple of your tree is cited on their marriage when the dates agree, else goes on their family as a `MARR` of its own; any other record becomes its own event (`BAPM` for a baptism, `BURI`, `CENS`, or an event with its type), with its date and place, citing the record (*Iohannes Hariton, father · baptism 20 Feb 1877 (Julian)*). A record already cited by a fact is not repeated.

- **your conclusions**, as a note *Conclusion: …* on the fact, or on the family for a parent or a marriage. A record that contradicts a fact is cited there with the note *Contradicts this fact*, and does not count as its verification. When Meridian reads such a file back, the mark on the citation stays and the conclusions are conclusions again (see Import).
- **the research log**, only when you tick **Include the research log**: questions and finished searches as notes on each person, not the places still to look. An entry about a living person is left out for everybody unless you choose **In full**. Meridian does not read these notes back as log entries: use a bundle for that.

Only **confirmed** values and **accepted** links go out: proposed or AI-read values, candidates, waiting or rejected links, and withdrawn records never do.

**Record images.** With **Include the records' images**, the export is a zip: for 5.5.1 a `.zip` with the `.ged` and a `media` folder, for 7.0 a GEDZIP (`.gdz`) with `gedcom.ged` and `media`. Each cited record is in it once, as its box cut from the page with a small margin and turned as you see it (a record drawn on the whole page gives the whole page); its citations point to it (`OBJE`/`FILE`), and the citation's `PAGE` names the whole page. A record Meridian cannot read now (a folder document without permission) is left out and keeps its citation as text; the message says how many. Without the option, a single `.ged` is saved.

**Portraits.** With **Include the portraits**, the zip also has the portrait of each person who has one, on that person. Only the square around its frame goes out, not the rest of the picture, which may show others. The portrait of a living person goes out only with **In full**. Import a `.gdz` to be offered them again; pictures in a 5.5.1 `.zip` stay behind when you unzip it and import the `.ged`.

**7.0** differs from 5.5.1 only where the standard does: calendars are written `JULIAN 2 MAY 1850`, long text has no `CONC`, page images and repositories are their own records, and identifiers use letters, digits and `_` only.

**Living people.** When the tree has people who may still be alive, the dialog lists them and asks what to write:

- **As “Living”** (the default): only their place in the family. No name, sex, dates, events, notes, citations or images.
- **Leave out**: they are not in the file.
- **In full**: like everybody else.

With the first two, the marriages of a couple with a living partner are left out too, and so are the words and the image of any record that a living person is linked to; a fact of somebody else that rests on such a record keeps the source's title and page. Click **not living** next to a name to correct the list. Names typed in other people's notes, labels, sources, citations or research log are not searched: check those yourself. The Meridian bundle is a backup and always holds living people in full.

Roles are written as occupations with a date range, events as generic events with a type, and groups as notes. Colours, brackets, eras, media pins and unverified facts are not part of GEDCOM; use a bundle to keep them.

**Import** (**Import**, choosing a `.ged` file, 5.5.1 or 7.0, or a GEDZIP `.gdz`) adds the people in the file to the open project, with their birth and death date and place (a plain day, month and year is kept; `@#DJULIAN@` and `@#DGREGORIAN@`, or 7.0's `JULIAN` and `GREGORIAN`, say the calendar, and a date without either is guessed as in the editor, Julian before 1919 and Gregorian after, since many programs leave Julian dates unmarked; `ABT`, `BEF`, `AFT`, `BET … AND`, `EST` and `CAL` keep their qualifier, as **Date is** in the editor; `FROM … TO` keeps its first date; date phrases keep the year only), occupations, events (also baptisms, burials, censuses, residences and the other standard events that have a date), notes and sources (with the repository's name, and its call number as the reference), and their **families** (parents, spouses, children, and the marriage date and place). Add them to the board with **+ relative**: their relationship to the focus person is shown (father, grandparent, first cousin, husband of the aunt…).

- **Citations.** A fact keeps every citation in the file, each with its source, **where** in it and **what it says** (`PAGE` and `TEXT`). The first gives the fact its source. The editor lists them under the source (*Where: f. 12v · Says: "Ion: născut la 2 mai 1850"*; a citation of another source starts with that source's title), and GEDCOM export writes them all back. Choosing another source for the fact drops that source's citations and keeps the others. A citation's quality, when the file gives it (`QUAY`), is shown too: *Quality: direct evidence*, *secondary evidence*, *questionable* or *unreliable* (a register proves more than an invitation or a message); export writes it back. In research mode the editor lets you change each citation (source, where, what it says, quality), **+ Add a citation** (an invitation, a message, a letter) and **Remove** one; a fact without a source takes its first citation's. **To review** (Evidence) lists the **facts on weak citations**, those whose every citation is questionable or unreliable, with **Open the fact**: nothing about them changes, it shows where a better source would help. On the timeline such a fact has a red **dotted ring** around its marker (see the Legend), and the **N to review** count includes it. When you have looked and no better source exists, **Checked: no better source** takes it off the list and the count (**Show checked** lists them, **Look again** puts one back; changing its citations does too); its ring stays. A fact with no source at all has a grey dotted ring (*No source yet*); the Legend's **show** switch hides or shows these grey rings on this device. The fact's editor shows the check too, and in research mode a **Checked: no better source exists** box under its citations sets or clears it (changing the citations clears it). GEDCOM export writes a checked weak fact even when it is not marked verified, with its sources (the export dialog says how many), and keeps the check as a note on its first citation (*Meridian: checked, no better source exists*); importing the file reads it back. A family's marriage and divorce (`MARR`, `DIV`) are read onto the couple, with their citations; a second `MARR` of the same couple is kept in the note. Files imported before December 2026 have them as separate events: their page offers to join them. A file Meridian exported with its records comes back this way too: each record a fact cited, or each record exported as its own event, becomes a citation of its source; the records themselves are not added to your evidence library (the Meridian bundle carries those).
- **A GEDZIP's images.** With the evidence layer on, the images in a `.gdz` (JPEG, PNG, TIFF…) are added to **Documents**, each under the source of the citation that shows it (an image no citation shows goes to the Inbox; a person's or a family's own picture is labelled with whose it is, e.g. *ion portrait.png · Ion Hariton*), and an image already there is not added twice. A citation that shows an image has **Open the page** in the editor, which opens that page in Documents. Nothing on the page is read for you: read it as any document you add. Files that are not images, and the images when the evidence layer is off, are counted in what was left out.
- **Pictures of people.** When a `.gdz` has pictures of people who have no portrait here, a window offers them after the import, each as it would look: **Use as portrait** sets it with one click, **Undo** takes it back. Nothing is set by itself. The picture is added to **Sources**, and the round can be moved with **Change portrait…** on their page. Somebody who has a portrait keeps it. To see the ones you left, import the file again. Pictures of a family, TIFF files, and pictures shown only by a citation are not offered.
- **Conclusions.** Your conclusions on facts, parents, marriages and couples come back as conclusions, marked *from a GEDCOM file* with the date. The import adds them to the facts it adds, and to parents and couples that never had one here; a conclusion you wrote, reworded or removed stays as it is. They are known by the words Meridian writes them with (*Conclusion: …* on a fact, *Conclusion on … as mother of …: …* on a family), so they are read also when another program has saved the file since. If names were changed there, a conclusion on a parent or a couple is not read. When two children of a family have the same name, files exported before 25 December 2026 do not say which one a conclusion is on: it is then not read, and is counted in what was left out.
- **Archive references** written by Meridian (fond, inventory, file) come back into their fields.
- **A source already in the project** (the same title and repository) is used again instead of being added twice.
- **What was left out** is said after the import, for example *Left out: 5 tags not read (_UID, NOTE, OBJE…), 1 OBJE record, 1 event without a date, 2 media files (not images Meridian reads, or the evidence layer is off).* Pictures the file names but does not hold (a `.ged` without its GEDZIP) are counted here too.
- A `.zip` that holds a `.ged` but is not a Meridian bundle (Meridian's own 5.5.1 export with images) has to be unzipped first: import the `.ged` inside it.

Importing the same file again does not duplicate anyone: people already in the project are kept as they are, and families that are missing are added. Another file is kept apart even when it numbers its people the same way (most programs use I1, I2, …): its people are added, not taken for those already here. Meridian knows a person again by their number in the file, the program that wrote it, and their name, birth and death dates, so if one of these changed in the other program since, importing the new file adds that person again. People imported before December 2026 are recognised too. If you imported a file before families were read (they all showed "relative"), import it again to add the families. A child who already has parents in Meridian keeps them. Custom tags of other programs (those starting with `_`) are not read; they are counted in the line after the import. Imported facts are always unverified, even from a file that Meridian exported: tick **Verified** again once you have checked them.

## Evidence layer

The evidence layer ties every fact to the exact place in a document where it was read, and keeps what a source says separate from what you conclude.

It is on for every project. Click **Evidence** in the toolbar to open the **Evidence page**; it takes the place of the timeline (the address ends in `#evidence`, so reload and the browser's Back button work), and **← Timeline** or the **Evidence** button brings you back. To hide it for a project, untick **Projects → Evidence layer**; nothing is deleted. Its sections are on the left: **Search**, **Documents**, **To review**, **Matches**, **Archives indexes**, **Places** and **Settings & tools**, with the storage line below them.

The **storage line** says whether the browser has granted persistent storage, how much space is used, and when you last exported a bundle.

**Legacy facts.** For a project from before the evidence layer (made before 17 November 2026, or converted already), **Settings & tools** starts with *Legacy facts* while something is left to do:

1. A **summary** of the facts on your timeline: how many of each kind, how many have a source, how many are verified, and anything unusual (for example a verified fact with no source).
2. **Convert … legacy items to evidence.** Records each fact as *proposed* statements, cited to the fact's own source or to a "Legacy Meridian data" source. A birth or death becomes two statements, one for the date and one for the place. This does not change your timeline, and it confirms and accepts nothing.
3. **Confirm … verified facts.** A separate step that records your earlier *Verified* ticks as confirmations. Facts you did not verify stay proposed.
4. **Accept link**, once per person. Conversion creates a record of each person from their old timeline data and *suggests* that it is that person. You accept each suggestion yourself.

Facts tied to evidence follow your edits. Ticking or unticking **Verified** records that decision. Changing a fact's year, place, label or dates records the new value as replacing the old one; the old value is kept in the history, never deleted.

Export a bundle regularly; it is your backup. **Back up** in the toolbar reminds you. It watches the changes in the project itself; reading or confirming records alone does not bring it up.

### Documents

The **Documents** part of the Evidence panel registers your scans and documents and reads their text. Everything happens in your browser: nothing is uploaded.

**Supported files:** PDF, DOCX, JPG, PNG and TIFF. A TIFF with several images (as the Archives' scans often are) becomes a document of several pages; Meridian draws each page itself (browsers cannot show TIFF), so the first TIFF loads a small reader (about 40 kB). A TIFF that reader cannot open says so; convert it to PNG, JPEG or PDF. Old Word `.doc` files are not read; open them in Word or Google Drive and save as DOCX or PDF.

**Bring documents in**, either way:

- **Link documents folder** (Chrome or Edge). Choose the folder that holds your documents, for example your Google Drive folder on this computer. Meridian only reads it. Then click **Scan folder**. Scan again whenever you add, move or rename files: a file is recognised by its content, so moving or renaming it does not create a duplicate. After restarting the browser you may be asked again for permission to read the folder.
- **Add files…** or drag files onto the section (any browser). These files are stored inside the browser.

A file that has the same name as one you already have but different content (a better scan, another edition) is flagged. Choose **Keep both** or **Replace old**. Replacing keeps the old file on record, because anything read from it still points to it.

**The list** is in file-name order and shows its first 20 documents; **Show more (N)** shows 20 more.

**The Inbox.** A new document has no source until you say which work it belongs to. Type the source title (those you have are suggested) and click **Set source**. **Change…** corrects a wrong choice.

**Sidecar files (optional).** To set the source while scanning, put a small text file next to the document, named like the document plus `.meta.json`. For `botezuri-1843.pdf` that is `botezuri-1843.pdf.meta.json`:

```json
{
  "sourceTitle": "Registrul de botezuri, Sf. Nicolae, 1843",
  "repository": "Arhivele Naționale Prahova",
  "date": "1843",
  "pageLabel": "f. 23v",
  "accessUrl": "https://example.org/register",
  "kind": "parish-register",
  "handwritten": true
}
```

Every field is optional. `kind` is one of `parish-register`, `civil-register`, `census`, `newspaper-title`, `newspaper-issue`, `book`, `archival-document`, `image`, `web`, `other`. `pageLabel` is the printed folio or page number of the first page. Unknown fields are ignored with a warning.

**Read.** **Read** (one document) or **Read N unread** (all) extracts the text of every page:

- a PDF that contains text, or a DOCX, gives its own text straight away;
- a scanned PDF or an image goes through OCR (Romanian). OCR takes a few seconds per page and downloads about 6 MB the first time;
- a document whose source is marked `"handwritten": true` is not OCR'd; its pages wait for handwriting recognition (Transkribus) or **Extract with AI**.

A document already read is not read again unless you click **Read again**. **Cancel** stops after the current page; reading again later continues with the pages still missing.

**Processing runs** lists the recent runs and any page that failed, with the reason. **Re-run page** tries that page again, for example after you are back online.

**Page image cache.** Pages are drawn into images for OCR and kept to save time. **Clear cache** frees the space; the images are made again when needed.

**Review text.** OCR is not perfect, and on handwriting it mostly fails. A document marked **needs review** has pages where the OCR confidence is low or the text does not look like words. Click **Review text** to see the page image next to its text:

- **Transcription (as read)** is exactly what the machine read. It is never changed.
- **Modern reading** is your own text for the page. Click **Start reading from transcription** to begin with a copy of the machine text shown in **Transcription (as read)** (a page without text starts empty); when that text came from Transkribus, the button says **Start my reading from the Transkribus text**. Write uncertain parts in [square brackets]; they are highlighted.
- To correct a fragment, click a [bracketed] part or select any text with the mouse. Type the correct text, and if you know it from another source (an archive index, another record), paste its web link and an optional note. **Save correction**. The corrected text is underlined with a ↗ link to the source, and the **Corrections** list shows what it was before.
- **Edit whole text** lets you type freely (for example a full transcription of a handwritten page); typed changes have no source link.
- Every save is kept as a version; **History** shows them all. Use **+** and **−** to zoom the page image, and **‹ ›** to move between pages.

**Sideways and upside-down pages.** A page scanned on its side reads as nonsense. When OCR reads a page poorly, Meridian tries a small copy of it turned each way; if one reads much better, the document shows **N pages look turned** and the page says *This page looks turned 90°. Read that way: «…»* with what the turned reading starts with:

- **Turn and read again** turns the page and reads it again that way. The new text is added; the earlier one stays in the history.
- **Turn all pages of this document** does the same for every page not turned yet (a register scanned sideways is usually sideways throughout).
- **Not now** puts the suggestion aside for good: the page no longer counts as looking turned, even after you close Meridian. Only a later OCR reading of the page that still reads poorly can suggest a turn again.

You can also turn any page yourself with **⟲**, **⟳** and **180°** above the image, then click **Read again**. Turning only changes how the page is shown and read: boxes you drew, records and citations stay exactly where they are on the page. Meridian gives up looking for a better turn after three pages in a row where none reads better (handwriting, for example), so a handwritten register costs little extra time.

**Doubtful words.** OCR gives each word a confidence. Words it was unsure of (under 60%) are tinted amber in **Transcription (as read)**, more strongly under 30%, and so are the same words in your **Modern reading** until you change them: a word you correct loses its tint. Hover a tinted word to see its confidence and an outline around it on the page image (the image scrolls to it); in the reading, click it to correct it. **Tint doubtful words** switches the tint off (remembered on this device). Text from Transkribus or AI has no word confidence, so it is not tinted. The document list shows **N doubtful words** (the words still unchanged; click it to open the page with the most), and each search result shows how many its page has, so you can check the worst pages first.

A page with a reading counts as **reviewed** in the document list.

### Settings & tools

The **Settings & tools** section holds the AI provider (below), your **Transkribus account**, and a **Julian / Gregorian** date converter.

#### AI settings

AI is a **last resort, used on demand**: it costs money, and handwriting tools such as Transkribus are trained for this work (see Importing text from Transkribus and Read with Transkribus). There is no button that sends a whole document; every AI call is for one page or one box, and you see the estimate before anything is sent.

**Read with AI** and **Extract with AI** use an AI provider: **Anthropic Claude** or **OpenAI**, with your own API key (you pay the provider for what you use). In the Evidence panel, under **AI settings**:

- choose the **Provider** and the **Model** (Claude models are suggested; for OpenAI type the model name);
- paste your **API key** and click **Save key**. It is kept only in this browser on this device: it is never put in a project, a backup or an export, and it is shown masked. **Remove key** deletes it;
- **Pages per batch** limits how many pages one click may send (default 10).

What is sent: the page image, or the box you drew (reduced to at most 1568 pixels on the long side), and the page's text. Clicking an AI button first shows **"About N input tokens and a K kB image will be sent to …"** with **Send** and **Cancel**; nothing leaves the browser before **Send**.

### Reading a page with AI

OCR fails on handwriting. When a page has no text, OCR flagged it **needs review**, or its source is marked handwritten, Review text offers **Read with AI (when OCR fails)** (on other pages it is a small **Read with AI anyway…** link). It asks the AI to transcribe the page image: a diplomatic transcription in the original spelling, with [?] for uncertain words and […] for illegible parts, and a modern Romanian reading.

- The AI transcription is added next to the OCR text; the **Transcription** tab has a list to switch between them.
- The modern reading is only a proposal. The **Modern reading** tab shows **AI proposes a modern reading**; check it against the image and click **Use AI reading**. If you already have a reading, it becomes a new version; your earlier versions and corrections stay in **History**.

### Importing text from Transkribus

[Transkribus](https://www.transkribus.org) reads handwriting with models trained for it, and is usually better (and cheaper) than AI for registers. Read your scans there, then bring the text into Meridian:

1. In Transkribus, export the document with **PAGE XML** (images are not needed). You get a ZIP file.
2. In Meridian, add the same scans under **Documents** and click **Read** (so the pages exist).
3. Click **Import Transkribus export…** and choose the ZIP (or the PAGE `.xml` files).

Pages are matched by the **image file name** (`0001_pag32.jpg` matches `pag32.jpg`). If you uploaded a **PDF** to Transkribus, or the names differ, choose the document under **Match by page order onto**: export page 1 goes to page 1, and so on; a different number of pages is pointed out. A page whose image has a different shape is listed unticked: tick it only if it is the same scan. If Transkribus has the page turned by 90° (you uploaded an upright copy of a sideways scan), first turn the page the same way in Review text (**⟲** / **⟳**), then import: the lines are turned onto the page and the page is ticked. Pages that cannot be matched are listed with the reason; nothing is guessed. **Import N pages** adds the text.

What you get: a new **Transkribus** transcription for each page, next to the OCR (and AI) text, which stays. Each line keeps its position: in Review text, **Transcription (as read)**, tick **Show line boxes on the image** to check them. The modern reading, corrections, records and search work with it as with any transcription. Importing the same export again changes nothing; an export with corrected text adds a newer transcription.

### Records: reading people and facts from a page

Open **Review text** and the **Records** tab.

- **Draw entry box**, then drag a box around one entry on the image. **Draw stamp / margin note** does the same for a stamp or a note in the margin: registers, especially birth registers, often carry later events there (a marriage, an adoption, a death, a divorce), added by another office. Click a box to select it; **Use whole page** goes back to the page.
- **Correct a box.** With a box selected:
  - **Adjust box** shows handles on its corners and edges. Drag a handle to move one edge, or drag the box itself to move it. The saved outline stays dashed until you click **Save box** (or **Cancel**).
  - **Rename…** gives the box a name.
  - **Make it a stamp / margin note** (or **Make it an entry**) changes its kind.
  - **Withdraw box** removes a box drawn by mistake. It only works when nothing was read from the box yet; otherwise the button says why not.

  A box is never changed in place. Each correction is a new version, and the old one is kept, because the values read from it cite it. Records read from the box follow it everywhere: their crop here, search hits, a fact's evidence, and **Open the page** from a person's records. A record card says *box corrected*, and **Earlier boxes (n)** draws the earlier versions dashed on the image.

  The AI writes each record's own box inside the box you drew. If a smaller box would cut through one of them, **Save box** first names the record (**Save box anyway** or **Keep adjusting**). After the box is saved, **Move the record box inside too** carries those record boxes along: a move moves them, a larger box stretches them (or **Leave them**). While you adjust, they are outlined dotted, red where the new edge cuts through one. Once you have moved them, later corrections in the same browser session move them along without asking (**Ask each time** turns that off). A record box can be adjusted the same way; if it would go outside the box around it, **Grow Entry 1 to fit and save** enlarges that box as well.

  When the AI read the old box, correcting it offers **Read the new box with AI** (after the usual cost confirmation), for text the old box cut off, or **Not now**. A person's or a place's record rows, and a fact's evidence, also say *box corrected*, with **See it on the page**.
- **New record…** types a record by hand: kind, date as written (and day, month, year), place, and the people in it with their role, age, occupation and residence. Relations the record states (child of, informant for, …) are suggested from the roles; tick the ones the record really says. Everything you save this way is confirmed, because you stated it.
- **Extract with AI** is for entries that are very hard to read yourself. It reads **only the selected box** (draw one first) and lists the records in it, with every value as written. For a stamp or margin note, the AI is told it records a later event and reads its kind (marriage, adoption, death, divorce), date, place and issuing office. Extracting a box again proposes everything it reads again (a new reading may bring new information); only values you rejected are not proposed again.

Values found by the AI are **proposed**. Each record shows a crop of the image it was read from. For each value choose **Confirm**, **Reject** (it is remembered and not proposed again when the page is extracted again) or **Correct** (type the right value; the correction is confirmed and the proposal is kept in the history). **Confirm all** confirms the rest of a record. The document list shows how many proposed values wait for review; **N to review** opens the first page that has some.

Dates before 1919 are read as Julian-calendar dates (Romania's civil and church calendar until 1919), unless the record says otherwise.

**Stamps and margin notes on their entry.** A record read from a stamp or margin note shows which entry it belongs to:

- Meridian suggests the entry whose box is around the note or nearest to it (*beside this note*), and who of that entry the note is about (the child of a baptism, the deceased, the groom or bride; never the priest or a witness), e.g. *On the entry: baptism · 1850 · Ion Popa · Ioan Popa is Ion Popa (child)*. Choose another entry from the list, **Other entry…** for one on another page of the same document, another person, or *nobody of the entry*; then **Link**. **Not now** hides the suggestion.
- A linked note shows **Note on: …** with **Show entry**, **Change** and **Unlink** (the earlier link is kept in its history); the entry shows **Notes on this entry**.
- If the entry's person is linked to someone in your tree, the note's person is proposed in **Matches** for the same person, marked *note on the entry of …*. You accept it like any match; nothing is linked until you do. A person accepted later is picked up by the next **Find matches**.
- Matching also reads a linked note with its entry: the note's person is compared with the entry's birth date and parents too, so **Find matches** can propose them before the entry's person is in your tree.
- Once a note's person is accepted, **Matches → From stamps and notes** offers its event for the timeline: **Add to timeline** for a new event (e.g. *Marriage (stamp on the baptism of 1850)*, 1876, Ploiești) or a death the timeline does not have yet; **Attach** when the timeline already has it (an event of the same kind within a year, or the death; a death in another year is attached as *contradicting*). If the note's date and place are still proposed, the button reads **Confirm and add** / **Confirm and attach**: the click confirms them too. The date and place become the fact's evidence. **Not this one** hides the offer.

**Withdraw a record.** A record read by mistake (a wrong box, a misreading) or read twice can be withdrawn. It is not deleted: it stays in the history and is no longer shown in lists, search, matches or a person's records.

- **Withdraw record…** on a record first lists what will change: links of its people to people in your tree end (kept in their history), it is detached from the timeline facts it is evidence for (the facts stay), note links end, and its values are kept in the history. **Reason (optional)**: *read twice*, *wrong box*, *misread* or **other…** in your words; it is shown under *Withdrawn (n)*. **Withdraw** does it; **Cancel** changes nothing.
- **Read twice:** when two records on a page have the same kind, date and main person, both say *Looks like a duplicate of the … read earlier/later on this page*; the newer one offers **Withdraw this one…** (the reason is set to *read twice*).
- *Withdrawn (n)* under the page's records lists the withdrawn ones with the day they were withdrawn and the reason; **Restore** brings one back as it was. It also offers back what withdrawing ended (its links, its evidence on timeline facts, its note links), each ticked: untick what should stay ended, then **Restore**. Something changed since (a link you decided again, a fact removed, a note linked to another entry) is not offered; it says how many.
- **To review** offers **Withdraw…** on each card too, with the same question.

### To review: records waiting for you

**To review** in the Evidence sidebar (with a count) lists every record, in all your documents, whose values were proposed (read by the AI or by OCR) and not yet confirmed or rejected. Each card shows the record's kind, date and place, the person it is about, the document and page, a crop of its box and how many values wait.

- Narrow the list by **Document**, **Kind** or **Proposed by** (AI, OCR, …), and choose **Oldest first** or **Newest first**.
- **Open the page** opens the page on that record, to confirm, reject or correct one value at a time.
- **Confirm all N…** asks first (*Confirm all 21 values of the death record of Șfatu Loti?*), because it decides without opening the page; **Confirm all 21** confirms them, **Cancel** leaves them as they are.
- A long list shows its first 20 records; **Show more (N)** shows 20 more.
- **Skip for now** moves a record to the end of the list for this browser session (**Show skipped in order again** brings it back).
- On a page, once the last proposed value of a record is decided, **Next record to review** takes you to the next one, on this page or in another document.

**Conflicts to weigh**, below the records, lists the facts and parents that a confirmed record does not agree with. **Compare on their page** opens the comparison (see [When records disagree](#when-records-disagree)). They count in the number beside **To review**.

In Documents, **See them by record** next to *N proposed values waiting for review* opens this list. On the timeline, the toolbar shows *N to review* beside **Evidence** while records wait; it opens this list.

### Search

**Search** (the first section of the Evidence page) finds words and names in everything read so far: the text of pages (OCR, AI and your modern readings) and the values in records.

- Type a name, a place or any word and press **Search**. Every word must be found.
- Spelling does not need to be exact: **Stefan** finds *Ştefan* and *Ștefan*; a word misread by OCR is still found (**Haritun** finds *Hariton*); names that **sound alike** are found too (Daitch–Mokotoff: **Szvet** finds *Șfatu*).
- **Old and modern spellings** are tried both ways: â / î inside a word (**Vâlcea** finds *Vîlcia*, **Câmpina** finds *Cîmpina*), ea / ia, and oie / oe (**Ploiești** finds *Ploești*). Such hits say **other spelling of …**. The â / î swap needs the letter typed: **Valcea** without the â does not try it.
- **Name variants** you paired (for example Ioan – Iohannes) are used one step only: **Ioan** finds *Iohannes*, but a pair is never chained to another.
- Values found by the AI that you have not confirmed are found and marked **proposed values**; values you **rejected are never found**. Tick **confirmed only** to see only regions with confirmed values.
- Filters: **Years** (records dated in that range; text with no known date is kept, marked **undated**, after the dated results; tick **only dated** to leave it out), **Place** (a place and the places below it, e.g. a county finds its towns), **Source** kind, and **only this project's sources** (by default the whole library on this device is searched).
- Each result shows a crop of the page, the source and page, the text with the matching words marked, the people named, and why it matched. Click it to open the page: records open on the **Records** tab with their box selected.

The search index lives in this browser. Opening Search loads the stored index at once, so you can search straight away, and then adds what changed since (*adding the latest changes…*; a search in those first seconds does not see the newest records yet); **Rebuild index** builds it again from everything. Searching works offline.

#### Search by meaning

Words and names find what is written; **search by meaning** also finds what is *meant*, in other words or another language: **died of cholera** finds *a murit de holeră*, **twins** finds *doi gemeni*, **innkeeper** finds *cârciumar*.

- It is off until you ask. **Search by meaning…** says what it needs: a language model (Snowflake arctic-embed, about 330 MB), downloaded once from huggingface.co and kept in this browser. **Download and turn on** downloads it (with progress), then reads by meaning everything read so far: page text (in passages of about 60 words), one sentence per record (its kind, date, people and values), your library sources, and the notes of your project (on facts, roles, groups, brackets and eras, proof notes, and the project's sources). This is done here, in this browser, and can take a while the first time; search works meanwhile with what is ready. Your documents and searches never leave this browser; only the model is downloaded.
- Results by meaning come **after** the word matches, under **Similar in meaning**, best first, marked *similar in meaning* with a bar for how close they are. A page already found by its words is not repeated. A page opens the page; a record opens its page on **Records** with the record selected; a library source opens its document; a note opens its item on the timeline.
- They are a hint where to look, not a reading: about 3 are shown per search, and on our Romanian test set the passage looked for came first in 15 searches of 22 and among the first three in 18. Check the page.
- The filters apply: years, place, source kind and *only this project's sources* to pages and records; a note is shown only without a place, source or *confirmed only* filter (and within the years, when its year is known).
- Untick **by meaning** next to the search box to search by words only. **Turn off** stops it in this browser (the model stays downloaded, and turning it on again is quick); **Forget the model** also deletes the model and what was read by meaning. It is a setting of this browser, not of the project.
- What was read by meaning is kept in this browser and updated as you go: only new or changed text is read again. In a private window the browser may not keep the model, and it is then downloaded each time.

### Read with Transkribus (your account)

Instead of exporting from Transkribus, Meridian can send a page to Transkribus and bring the text back:

1. In **Settings & tools → Transkribus account**, type your Transkribus user name and the **text recognition model id** (find models on [transkribus.org/models](https://www.transkribus.org/models); for example a model trained on Romanian Cyrillic or Latin handwriting of the period). Tick **use the model's language model** if the model has one.
2. Type your password and **Sign in**. The password is never stored; the sign-in lasts until you close the browser tab.
3. Open a page (Documents → **Review text**) and click **Read with Transkribus**. You see what will be sent (the page image, the model) and confirm; Transkribus counts it against your plan's credits.

A page you turned in Review text (**⟲** / **⟳** / **180°**) is sent turned, as you see it, and its lines are turned back onto the page.

The text arrives as a new **Transkribus** transcription with positioned lines, exactly as with an imported export. Your account must include the Transkribus processing API (Scholar plan or above). Meridian talks to Transkribus directly from your browser; nothing goes through another server.

### Archives indexes: the National Archives' name indexes

**Archives indexes** (Evidence sidebar) searches the name indexes (IDX) that the National Archives of Romania publish for civil and parish registers, through [Stare Civilă IDX Finder](https://www.costinfl.dev/stare-civila-idx-finder/) (about 47,600 registers and 10 million entries; entries of the last 100 years are not published there).

- Type a **Name** (every word must match; spelling variants such as Ioan / Ion or Kovács / Covaci are found too) and/or a **Place**, and narrow by **County**, **Event** and years. Each entry shows the name, place, event, date, act, register page and image exactly as printed, and its register (call number, county, years) linked to its page on the Archives' site. Clicking the image opens it in the Archives' viewer at the right page, when that is known.
- **Save** (or tick several and **Save selected**) keeps an entry as a lead: the register becomes a source (Arhivele Naționale as its repository), and the entry a record whose name, date and place are **proposed** until you confirm them, in **To review** or on the entry. A saved entry says **Saved** with **Open**; saving it again does not make a second copy.
- **Open** shows the entry as printed, **Open on the Archives site**, **Open the image**, and its values to **Confirm**, **Reject** or **Correct**. Its values come from the index, not from the register: confirm them against the image when you can. Dates before 1919 are read as Julian, as in the rest of Meridian: the indexes copy the registers' dates as written.
- From a person: **Find in Archives indexes** under **Records** on their page opens the section with their name and years around their life, and the county of their places (both counties when they were born in one and died in another, shown as *Buzău or Prahova*). **Save and link** also proposes the entry for that person in **Matches** (*from the Archives index*); nothing is linked until you accept it.
- Saved entries are listed under *Saved index entries (n)*; Documents only counts them, as they have no pages to read.
- From **Matches**: **Search the Archives indexes for N people…** searches the index for the people of your tree with a name and a birth or death year (up to 50 at a time; those with nothing from the index yet first). Meridian remembers who was searched: the next run goes on with the others, and a person is searched again only when their name, years or places change (or when you press **Search everyone again**). Someone with entries still listed is searched again next time, until you have saved or passed over them: each name, without initials or a maiden name in brackets, within 5 years of their dates, in the counties of their places. It first says how much it will download (for example *about 1.9 MB, 4 index files*) and searches only when you press **Search**. The entries scored like a record of that person by the same rules as **Find matches** (the name and a close date: a birth row against the birth year, a death row against the death year, a marriage row against a marriage on their timeline in that year or the next) are listed under *From the Archives indexes*: **Save and match** saves the entry and proposes it for the person under *Proposed for people of your tree*, to accept there; **Not this one** hides it until you reload the page. An entry you saved and matched before is not offered again. Marriage rows give no age, sex or spouse, so they are proposed only for people whose timeline has a marriage within a year of the row; check that the row is the right person (a woman's maiden name may differ).
- **The scan of an entry:** when you add the scan of the register page an entry cites (a file named as the image in the index, such as *PH-FD-00006-209-1907-2(PR5)_042.jpg*; or a file of the same register, by its source or its call number in the name, at the image's number), the page's **Records** tab shows *Index entry: …: link it to a record on this page?* with the page's records (the same kind and name first). **Link** says the two are one entry; **Not now** hides it until you reload. The record then shows *In the Archives index: …* (**Unlink**), the saved entry shows *Scan: …* with **Show page**, and Matches reads the two together (the entry's person is compared with what the record says too: its dates, parents and spouse). Withdrawing either record ends the link; **Restore** offers it back.
- **Search around an entry.** On a saved entry, **Search around it** searches its surname (without the given names and titles) in its place and its register's county, from 25 years before to 60 after: brothers and sisters, the parents' deaths, marriages. The entry itself is marked *this entry*; save the others you want as leads. From a person, **Search around them** (next to **Find in Archives indexes** in their Records) does the same for their surname, in the counties of their places, from 30 years before their birth to 10 after their death.
- **Save several at once.** In Matches, **Save and match all N for …** saves a person's entries and proposes them all for that person; **Save and match all listed** does it for the whole list. They are proposals under Waiting, to accept one by one, as with **Save and match**.
- **Check against the index.** IDX Finder's data is rebuilt as the Archives publish or correct their files. Under the saved entries, **Check against the index…** says how many register files it reads, then lists the entries that **changed** (*name Ion Hariton → Ioan Hariton*) or are **no longer in the index**. Your saved entries are never changed unless you choose: **Save the new row** saves the corrected row as a new lead; for an entry no longer in the index, **Withdraw it…** shows what withdrawing ends (its links to people, the facts it is attached to) and withdraws it with the reason *no longer in the Archives index*. A withdrawn entry is still listed by the next check, with **Restore…**. After a check, the section says when the index was updated since.
- **Withdrawn index entries (n)**, under the saved entries, lists every index entry you withdrew (from a check, or from its page or a record), with its kind, date, the reason and the day it was withdrawn; **Restore…** brings it back and offers back what withdrawing ended.
- **On the person.** A record saved from the index shows *from the Archives index* in the person's Records (on their page) with its scan, or *no scan yet*, and in the hover of the records mark. When a birth, death or event rests only on index entries, its hover on the timeline says *Evidence: an Archives index entry only (not the register itself)*: add the scan of the register page to be sure.
- **A man's row is not proposed for a woman.** The index gives no sex, so Matches reads it from the given names it knows (Romanian, Hungarian and German, in either order: *Hariton Gheorghe* is a man), after leaving out ranks and titles such as *Locotenent* or *Preot*. A man's row is then never proposed for a woman of your tree, nor a woman's for a man. When the names are unknown, or of both sexes, the row is compared as before. **Settings & tools → Given names** adds the names the lists lack, as a man's or a woman's name (it says when a name is known already); a name you add there also changes the sex the lists give it. These names are kept on this device.
- **A settlement's other names.** A **Place** search also looks for the settlement's other names in IDX Finder's place list (*Kolozsvár* also finds *Cluj-Napoca*, *Klausenburg*…), but only in registers of that settlement's county, so a name used elsewhere for another place does not bring in its entries. The results say so: *Also searched as: Cluj-Napoca, Claudiopolis… (the settlement's other names, in its county).*
- **Values from the scan.** Once an entry is linked to its scan, the saved entry and the record's *In the Archives index* line say where the two agree: *The scan agrees on the entry's date and name.* **Confirm 2 values** confirms those values of the entry (nothing is confirmed until you click). Where they differ (*The scan says place Mizil; the index, Ploiești.*), **Use the scan's place** (or date, or name) puts the scan's value on the entry, confirmed, citing the scan; the index's value is kept, superseded. Otherwise decide it on the entry yourself.

The data is © Arhivele Naționale ale României (descopera.arhivelenationale.ro), under CC BY-NC-ND 4.0: values are shown exactly as printed, the source is credited wherever entries are shown, and it may be used for non-commercial purposes only. Meridian reads the index from IDX Finder's site in your browser; nothing is sent to the Archives.

### Places: one place list for records, tree and context

**Places** (on the Evidence page; the number beside it counts the place texts not linked yet) links each place as written to a place of your **place list**. A place knows its names over time (Cluj until 1974, then Cluj-Napoca; Kolozsvár, Klausenburg) and what it belonged to at each time (Kolozs County in Austria-Hungary until 1918, then Cluj County in Romania), so a search for a county finds its villages, and Matches knows that "Craiova" and "Craiova, jud. Dolj" are one place.

- **To link** lists every place text of your records (event places, where people lived) and of your tree, grouped by spelling, with where it comes from. Meridian suggests places with that name **at the record's date** (and at other times, lower), and puts first those near places you already linked from the same register. **Link all 4** links them; when they come from several sources you link **the 3 from** one source at a time, and the tree's on their own. **Look up…** searches Wikidata and Hotar (and GeoNames, if you set your user name) and **Import** adds the place with the places above it; it then shows among the suggestions. **Not a place** sets a text aside (**Bring back** undoes it). Opened from the timeline (**Review in Places**), it shows only the texts of that place until you click **Show all**; **← Back to the timeline** returns there once you have linked them.
- Linking a record's place adds your decision beside the text as written (the text is never changed); if the place was only proposed by the AI, linking it also confirms it.
- **Place list** finds a place by any of its names. Open one to see its names (with language and years), what it belongs to (civil and church), its coordinates with a map link, and what is linked to it. **Add name** and **Add above** (with years) correct or complete it; **Remove** takes a wrong parent away; **Refresh from Wikidata** fetches what Wikidata has now. **Add by hand…** adds a place Wikidata and GeoNames lack, for example a parish under its church (hierarchy **church**: church hierarchies are entered by hand only). **Merge** joins two places that are the same: the links, names and places below move to the place you keep.
- **A place named with its kind** (*Județul Dolj*, *com Săhăteni*, *orașul Ploiești*) is also found by its name alone: *Dolj* in Search's **Place** filter or among the suggestions finds *Județul Dolj*. A place named exactly so comes first.
- **Fill history from Hotar…** (on a place opened in the Place list) reads from [Hotar](https://www.costinfl.dev/hotar/) what the village belonged to over time: commune, plasă, county, province and state, each with its dates and its source. It covers the historical Romanian territories; what it has for each period is on Hotar's own page. The panel lists what will be added, and nothing is written until you click **Add**.
  - *Parents you already have* for the same time are listed first, when Hotar says something else: keep one as it is, let it begin later (proposed for a parent without years, such as today's county from Wikidata), let it make room for Hotar's periods (it stays for all the other years), or remove it. Making room is proposed when the parent came from Hotar and Hotar now knows a more exact unit under it, such as the commune of 1931 where your list has only *Regatul României*. What you keep is never overwritten; Hotar's periods for that time are then left out, and the panel says so.
  - *Where Hotar's sources disagree*, the period stays empty until you choose one of them. This includes a county of Transylvania in 1815–1849 when your village was in the Military Frontier but a source finds the county possibly in Transylvania: villages share their county, so choose what is right for the whole county. A period no source speaks of stays empty too.
  - *Possible* lists what a source gives without the year of the change, as Hotar has for many raions of 1950–1968 and counties of 1931–1950 (*within 1952 – 1968: raionul Băbeni-Bistrița*). Nothing of it enters your list by itself, and a parent without years is proposed to begin only after those years. If you know the years, for example from a record, **Add…** takes the period over: the year the source is sure of is filled in, you give the other one, within what the source allows. Periods already in your list, or that Hotar is sure of, are left as they are, and the panel says what will be added. The source kept with it says that you chose the years.
  - Each source is named with its licence before you add anything, and each name and parent added keeps both, with a link to Hotar. They travel with the project in the evidence bundle.
  - **Check Hotar for news** (above the Place list) lists the villages and towns filled from Hotar for which it now has something new, with the first few periods, and those **not filled yet** that it surely knows (by their Wikidata entry). One that Hotar has by its name only is named apart: open it and say which one it is. Nothing you see is changed: **Open** shows the place with its Fill history, where you confirm. Places where your list keeps something else for the same years are named apart, under a line you can unfold. When Hotar has replaced an entry (a village it knew only from an old list, now matched with today's) and says by which one, the check ties your place to the new one and tells you how many it followed; nothing else about them changes. A village that Hotar now counts as part of another one is not followed: the check says *later merged into …*, and you choose whether your place takes that village's history or stays as it is. Where Hotar does not say, the place is named apart: open it and choose. Two places of your list that Hotar now counts as one are named too, for you to merge if you agree.
  - **A village that no longer exists:** many villages later became part of a neighbour, most of them by the law of 1968. When you open such a place, it says which one, for example *Later part of Hangu (…): joined it in 1968. From Hotar: Law 2/1968*, with a link to that village in Hotar. Where Hotar's source does not give the year, it says so. **Look up…** and **Fill history** say it too. The other way round, **Villages that joined it** on a village of today lists the old ones that are part of it now, each with its commune in 1931 (or 1904, or 1956) and, for one you have, *In your list* to open it. All this is only shown: your place keeps its own name and history, and nothing is merged. It needs the network, and a place filled from Hotar.
  - **What Hotar has taken back:** Hotar corrects its data too. When a parent or a name in your list came from Hotar and Hotar no longer has it, the check says *Hotar no longer says …*. **Open** the place: each one is listed under *Hotar no longer says this*, with *take it back* or *keep it, and do not ask again*. Nothing goes before you confirm. The years that become free are filled with what Hotar surely has for them. What you added yourself, and names from Wikidata or GeoNames, are never named here. *Update all* does this for many places only when you tick it.
  - **Update all…** (in the news from Hotar, when two or more places have nothing to choose, only years on which the sources disagree, or only something to take back) fills those together. **Years on which the sources disagree** stay empty, and all the others are filled. The place is then named under *… with years on which the sources disagree*, a line you can unfold: open it to choose, or leave the years empty. It first shows how many places, periods and names, and writes only when you confirm. Longer periods that came from Hotar before make room for more exact ones, and when Hotar now has the same commune for a longer time, that period takes the place of the shorter one. The same happens when Hotar has a more exact beginning (*September 1950* for *1950*); periods and names you added yourself with their years are not changed. A parent of today without years, as Wikidata and GeoNames give it, gets the years that Hotar has for it. Places with something to choose say *to choose: …* and stay in the list: a new main name, something Hotar has taken back, or years for which your list has something else. When Hotar has taken something back, *Update all* also offers **Also take back what Hotar no longer says, at … places**, with a list of what would go. It is off until you tick it. **Stop** ends it after the current place. **Undo the update** takes everything back, until you close the news or leave the Place list, or change one of these places. (A bundle does not help here: importing one adds what is missing and changes no place you have.)
  - **Today's commune and county in recent years:** Hotar's lists of 1968 and 1981 and today's often have the same commune, without saying what was in between. Your undated parent from Wikidata then begins with the first of these lists, so the place keeps its commune and county, and the state of each year is put above the county.
  - A village is called by **today's name**; the names Hotar gives from 1900, 1904, 1931 and 1956 are kept as older names. **Look up…** finds it by any of them and says which (*Stejaru (Porcăreț)*). One that was imported under an older name is offered with *Main name: Stejaru, as today*; a main name you gave yourself is left alone.
  - Hotar gives names without years of use, so the place says **when each was seen**: *in 1931 and 1956*, *in 1898–1902*, *today*, or *no years given*. It is not a period: the name may be older, or have stayed longer. If you know the years, add the name with them. For names you already have, the next Fill history notes when they were seen.
  - **Open in Hotar** shows the place on Hotar's map, at the date of your earliest record there.
  - The *States* lane then follows what you confirmed, and uses Wikidata and Meridian's own table only for the other years.
  - It needs the network (about 4 MB, once per visit); only Hotar's files are fetched, and nothing about your records is sent.
- **GeoNames** has many villages Wikidata lacks. It needs your own free account: sign up at geonames.org, enable "free web services" on your account page, and enter the user name in **Settings & tools → GeoNames account** (kept on this device only; only place names are sent).

### Name variants

**Settings & tools → Name variants** lists the spellings and language forms you paired (Ioan – Iohannes, Hariton – Haritonu): your own, those you added from Matches, and those you took from the suggestions. **Add pair** adds one, **Remove** takes one away, and the filter box finds a name. Search and Matches treat a pair as one name, one step only: Ion – Ioan and Ioan – Iohannes do not make Ion – Iohannes. A pair is about spelling; it never says two people are the same.

- **Grouped by name.** Each name is listed with the names paired with it (*Ion — Ioan · Iohannes*), one step, and its pairs under it.
- **Given names, surnames or both.** Each pair has a **for** choice. Matches uses a pair for given names only on given names and a surname pair only on surnames; *both* (the default, and every older pair) on either. Search uses every pair, since a search word can be either. A pair added from Matches is set from where it came from: the first given name, or the surname.
- **How often, and where.** Each name shows how many record people and people of your tree have it. Click a name to see up to five of them (*Iohannes Hariton, father · baptism 1877 · Open page*); **Open page** opens the record.
- **Suggested pairs.** Meridian proposes pairs of names of one kind that look like one name written two ways: two forms of a common name (*common forms of Ioan*), the same name with another ending (Hariton – Haritonu, Popescu – Popesco), a spelling a letter apart (two from seven letters), or names that sound alike. Each says why, and how many more record people Matches could compare with people of your tree once paired. **Pair** adds it; **Not a pair** hides it for good (it is kept in the project, so it travels with a bundle to your other devices). Names of your tree come first; tick **Show suggestions between record names too** for pairs of names found only in records. Nothing is paired until you press **Pair**.
- **Common forms.** **Common forms (42 groups)** lists the usual forms of Romanian given names (Ioan: Ion, Iohannes, Ioannes, Ivan, Iancu…), with how often each occurs, and **Pair** for two forms you have. It is a starting point to check, not a rule: a group is never applied whole, only the pairs you choose.

### Old Romanian alphabets

Records before about 1860 are written in Romanian Cyrillic, and those of about 1830–1862 in the transitional alphabet (Latin letters mixed with ш, ц, ꙟ, ȣ, ѣ…). Meridian keeps the text exactly as written and reads it as modern Romanian where it compares or shows it:

- **Search and matching find either script.** **Ioan Popescu** finds *Іѡанъ Попескꙋ*, **Ploiești** finds *Плоещи* (read *Ploești*; see old and modern spellings under Search), and Matches compares a Cyrillic persona with a Latin tree person. Name variants and sound-alike names work across scripts too.
- **Latin reading beside the text.** Wherever a name, place or value written in Cyrillic is shown (records, Matches, People, Search, Places, a fact's evidence) the modern reading follows in grey: *Іѡанъ Попескꙋ (Ioan Popescu)*. In **Review text** a **Latin reading** box shows the whole page transliterated; untick it to hide it. This is Meridian's reading, letter by letter; old spellings stay old (*Плоещи* reads *Ploești*), and Search tries the modern spelling for you.
- **Mixed words.** In a word with Latin letters, Cyrillic letters that look like Latin ones are read as those letters, and the period's own letters by sound: *Шtefan* reads *Ștefan*.
- **Letter palette.** The **ꙟ** button (next to the hand-entry form, the search box, name variants, Places and the reading editor) opens the period's letters, with what each one reads as under it. Click in a text box first, then click a letter to type it at the cursor; **Shift+click** types the capital. Hover over a letter for notes (for example ч: *ce, ci; ci before other letters*).

When you first open a library made before this change, Meridian updates its stored name keys once and rebuilds the search index once.

### Julian and Gregorian dates

Romanian civil records used the **Julian** calendar until 31 March 1919; the next day was 14 April 1919 (Gregorian). Church registers changed in October 1924. Meridian keeps each date in the calendar it was written in and shows the other one beside it: **28 Mar 1866 (Julian) = 9 Apr 1866 (Gregorian)**. When you type a record by hand with the calendar on **automatic**, dates before April 1919 are taken as Julian, and the line under the date shows both. **Settings & tools** has a converter for any date.

### Matches: who in the records is who in your tree

**Matches** (on the Evidence page, when the project has people) proposes which person named in a record is which person of your tree, and which people named in several records look like one person who is not in your tree yet. It runs on this device, without AI and at no cost.

- **Find matches** compares what changed since the last time (new or edited records, people you added or edited). **Recheck everything** compares all again. The line next to the buttons says how many pairs were compared and what was proposed.
- Each proposal shows the record side (a crop of the entry, the name as written, the role, the date, the birth years it implies, the relatives named) next to the person of your tree (years, places, parents, spouse), with a score and what it rests on: given name, surname, dates, sex, place, relatives (e.g. *father Dumitru Hariton ↔ Dumitru Hariton*), people around them. **Based on proposed values** means it uses values the AI read that you have not confirmed yet.
- **Accept** links the record person to the tree person (other proposals for the same record person are then rejected: they are one person). **Reject**: it is never proposed again. **Someone else…** links them to the person you choose instead. **Create new person** adds a person to your tree from the record (name, sex, a birth year only when the record states an age or date, a death year from a death record).
- **Godparents, witnesses and informants** are proposed when the names agree and **one detail of their own** agrees too: a stated age, the same place where they lived (not the parish of the record: a godmother often came from another village), or the same work (their occupation against the person's roles). Their relatives are rarely named, so this is what tells them apart.
- **Places.** When the record's place and the person's places are linked in **Places**, they are compared through the place list: *same place* (or one inside the other), *same parish or near* (the same commune or parish, or within 10 km), *same district*, *same county*, *elsewhere*, or *far apart* (more than 40 km, in different counties). A person's places are their birth and death places, the places of their roles and events, and the parishes of the records you accepted for them. Two namesakes who score about the same are told apart by place: the one from elsewhere is lowered (*lowered: a namesake of the record's parish scores about as high*), and a namesake *far apart* is left out altogether when one of the record's parish or nearby scores higher. A record person who says they live far away (in another county, more than 60 km off) is not compared with your people there; the parish of the record alone never rules anyone out, since people married and baptised in other villages.
- **Linked to people of your tree** lists every record person you linked (here, in Legacy facts or by hand), newest first. **Unlink (wrong)** removes a wrong link for good; **Back to waiting** puts it back among the proposals (a link you made by hand comes back at the top, marked *by hand* instead of a score, and shows only under *any score*; a link from Legacy facts goes back to the list there). Proposals that were rejected only because of that link come back. Either way Meridian then rechecks everything at once (on your device, no cost), so the record person is proposed for the right person of your tree without **Recheck everything**; the line next to the buttons says what was proposed.
- **Meaning (when search by meaning is on in this browser).** A proposal says when something the record says about the person agrees in meaning with your notes on the person of your tree: *the record's "profesoru" agrees in meaning with your note "Profesor la gimnaziul din Craiova"*. The record's occupation, title, religion, notes (a cause of death) and relations as written are compared one by one with the person's notes, roles and occupations, brackets and proof notes. It is only a reason shown, never part of the score, and it is said only when they are close (it works best when your notes are in the record's language: *Teacher at the gymnasium* is about as close to *profesoru* as an unrelated note). Many true agreements are not noticed (*cârciumar* and *ran the village inn*), so no such line means nothing.
- **Common names.** When 10 or more record people of that name and age are in your records, the proposal says so (*a common name: 12 namesakes of that age in your records; check with care*): a close date and a name say little then, so look for relatives or the parish before you accept.
- A long list of proposals, or of groups, shows the first 20; **Show more (N)** shows 20 more.
- **Same person in several records**: each group says why it was formed (*Grouped because: the same relatives named (2 pairs) · ages or dates agree*). Records join a group only when every two of them could be one person (no different sex, no impossible dates, no two of one record), so one good pair can no longer chain different people together; a common name (many namesakes of that age in your records) needs more than a date: relatives, people around them or the same parish. **Create new person from these**, **Link all to…** a person of your tree, **Not the same** (never grouped again), or **Not this one** for one of the records.
- When an accepted record spells a name differently from your tree (Iohannes and Ion, Haritonu and Hariton), you are offered **Add name variant**; it is added only if you click it, and then search and matching treat the spellings as one name. A maiden or married name is not offered as a variant. Under it, Meridian also lists up to five suggestions from **Name variants** for that person's names (for example Ion – Ioan, *common forms of Ioan*), with **Pair**, **Not a pair** and ×.
- What makes a proposal: the names must sound alike and start alike (Ion, Ioan and Iohannes do; your name variants count), the birth years must be possible, and names are not enough on their own: there must also be a close date (a stated age or date), relatives that agree (for a parent in a baptism, the baptised child with a matching birth year), or someone they both stood beside. A woman is also looked for under her husband's surname. Someone named in a record after a person's death, or before their birth, is never proposed for them.
- **How good are the proposals?** shows, from your own decisions, how many proposals you accepted in each score band and which signals told right from wrong. After 20 decisions it suggests weights and a score from which to propose; **Use these weights** applies them to later runs (**Back to the standard weights** undoes it).

- **How good are they, roughly?** On made-up test populations of 18,000 to 58,000 record people with namesakes, spelling noise and only 60% of the people in the tree, about 7 to 8 in 10 best proposals are right, and two thirds of the record people who are in your tree are found; 7 to 8 in 10 pairs in a group are one person. Real registers differ: your own decisions (above) are the better guide.

People created here are added to your tree; add them to the timeline with **+ relative**. Nothing is linked unless you decide it.

### Evidence on the timeline

With the evidence layer on, the editor of a birth, death, event, role or group shows an **Evidence** section: the evidence attached to that fact, where it was read, and a crop of the page. In research mode, **Attach evidence…** searches confirmed values by a person's name as written (for example "Loti") and attaches the one that supports the fact, or, with **Attach as contradicting**, one that speaks against it. Each attached value says *supports* or *contradicts*, and **It contradicts** or **It supports** changes that. One that contradicts never offers its date to the fact. Attaching does not change the fact itself. **Detach** takes off evidence you attached (a wrong one): the line *Detached. The fact's own values are unchanged.* has **Undo**, and the fact keeps what it had, also a date taken from the record. Detached evidence is kept under **Detached earlier (n)**, with the day it was detached and **Attach again**. If the fact's day and month came from the record you detached (and no attached record still gives them), the section offers **Go back to the year only** (for a role or group, per end); nothing changes until you click. The fact's own evidence from converting the old timeline is not offered. When an attached record gives a day or month in the fact's year that the fact does not have yet, the section offers it: *The record gives the date 26 March 1866 (Julian) = 7 April 1866 (Gregorian).* **Use the record's date** puts it on the fact (as an edit you made, so the evidence records it); nothing changes until you click. For a role or group the offer names the end it fits, by year: **Use it for the start** or **Use it for the end** (never one that would put the start after the end). **Add to timeline** in Matches (from stamps and notes) also keeps a record's day and month.

**Records on a person's lane.** Every record where someone in it is linked to a person (accepted in **Matches**) shows as a small square just above that person's life line, at the record's year, in any role: their own baptism, but also as father at a child's baptism, witness or godparent. A square is **solid** when the record is evidence for one of their facts (its date, place or name is attached to their birth, an event, a role…), **hollow** while it is not used yet; so you see at a glance which parts of a life rest on records, and which linked records still wait. Hover for each record, the role and what it is evidence for; click to list them, with **Open the page**. The hover of the person's name counts their records (and how many have no date).

In **research mode** two more things show. A record *not used yet* offers **Use for a fact…**: pick the fact (the likely one, such as their birth for the baptism where they are the child, comes first, in bold) and its editor opens with the record's values already searched, ready to **Attach**. When the record gives a fact the person does not have yet (their baptism or birth as the child and no birth; a death or burial and no death; their marriage as groom or bride, or another record of theirs such as a census, and no event of that kind within a year), it also offers **Add Birth from this record** (or *Marriage*, *Census*…): one click puts the fact on their timeline with the record's year, its day and month when known, and its place, and attaches the record's date and place as its evidence. When those values are still proposed the button reads **Confirm and add Birth**: the click confirms them too. **Undo** takes the fact off again (the values stay confirmed). The fact's editor always says where it came from (*Added from the baptism of 1878 (3 Mai 1878).*) with **Open the record**. The same offer appears in **Evidence → Matches** when you accept a record person whose record gives such a fact: *The baptism gives Gheorghe a birth the timeline doesn't have…* with **Add Birth from this record** (or **Confirm and add Birth**), **Not now**, and **Undo** after. A record also offers the **relatives** it names that the timeline doesn't have: *Add Ioan Hariton as father* on the child's row (father and mother from a baptism or birth), *Add Gheorghe as child* on the parent's row, the husband or wife from a marriage, and a godparent from a baptism (shown on their page under **Godparents** / **Godchildren**). When that record person is not linked to anyone yet, the button says *(new person)*: the click makes them from the record (name and sex), links them and sets the relation. **Undo** takes all of it off. When the record states the relation and it is still proposed, the button reads **Confirm and add**. If the timeline already has a different father or mother, the row says so (*The record names Dumitru as father; the timeline has Ion.*) and changes nothing; a record person still waiting in Matches is to be accepted there first. When the person already has a husband or wife and the record's bride or groom is not linked to anyone, the row does not offer a new person: it says *The record names Elena Ionescu as wife; the timeline has Elena Hariton (b. Băltăceanu).* with **Same person as Elena Hariton (b. Băltăceanu)**, which links the record person to her (with **Undo**). Once added, the row reads *relations it shows: father Ioan Hariton* (in research mode). Matches offers the same after **Accept**. And records of people still **waiting in Matches** (suggested, not accepted yet) show as faint dotted squares; their list says *waiting in Matches*, and they offer nothing to attach until you accept them. A record that is *evidence for* a fact offers **Detach from Birth** (or the fact's name), with **Undo**; the row then reads *not used yet* again, with *once evidence for: Birth (detached)*. The person's page (click their name, or **Show all records…** in a mark's list) lists the same records in date order.

On a narrow screen, such as a phone, the menu of the Evidence page is at the top instead of the side.

## Limits you should know about

- **Wikidata knows little about small places.** The Local lane of a village may show only your records from its registers (when their places are linked), what you add yourself, and notable things founded nearby.
- **One browser, one device.** There is no sync. Move data with bundles.
- **Desktop only.** The board needs a mouse or trackpad and a wide window.

## Questions and problems

**My project is gone.** Check that you are on the same address and in the same browser and profile as before (data on `costinfl.github.io` and on `localhost` are separate), and not in a private window. If the browser's site data was cleared, restore from a bundle with **Import**.

**The red dot does not go away.** Saving happens after you stop editing for a moment. If it stays for long, the browser may be refusing to store data (private window, full disk); export a bundle straight away.

**I cannot drag the board.** Research mode is on. Click **research mode** again.

**My facts are missing from the GEDCOM file.** Only verified facts are exported. Tick **Verified** on them, or use the bundle. Facts of living people are left out unless you choose **In full** in the export dialog.

**The text looks plain.** The fonts come from Google Fonts and need a connection the first time.

**An imported source is tagged "File missing".** The media file was not in the bundle. The citation is kept; attach the file again by adding a new source if you have it.
