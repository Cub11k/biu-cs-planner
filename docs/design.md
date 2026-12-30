# Design

Agreed on 2026-09-11 in a design interview, and built since in the order under [Build order](#build-order), which says how far that has got. Terms follow [`GLOSSARY.md`](../GLOSSARY.md); the reasons behind hard-to-reverse decisions are in [`docs/adr/`](adr/); background research is in [`docs/research/`](research/).

**Next step:** build in the order under [Build order](#build-order).

The Timetable screen was settled by a throwaway prototype (`prototypes/timetable.prototype.html`). A grid-first screen won over a course-led list and a full-bleed grid, and Hebrew right-to-left held up in all of them. A second prototype redrew that screen in December 2026, because each notice, badge and explanation had been added on its own and together they left no plain place to start (#472, built in #484): the side pane is a list of Courses that gives way to the Groups of the one opened, and everything else is one row of controls above the week and one line under it. [Grid and Picks](#grid-and-picks) and [Screens](#screens) describe that screen.

## Purpose and audience

- A BIU CS planner for the author and classmates. Other students using it is a bonus, not a goal; it does not need to be polished for strangers.
- The planner is used mostly around registration windows: right before each Semester, or once a year when registering for Spring in advance.
- Two jobs: laying out a degree across Semesters (the Plan), and building the Timetable for an Academic Year. **The Timetable is the main reason the app exists** and works with only a Catalog, without a Plan or Requirements File.
- It works offline. Personal data lives in real files on disk; the browser is only the screen.
- **Several views of the same plan, open at once.** The workflow this replaces was a spreadsheet with four tabs open side by side, compared against each other — the author's own. So two tabs on one State File is a way of working the app supports, not an edge case it tolerates. It is why undo is one stack per document rather than per tab ([ADR 0013](adr/0013-undo-is-snapshots-not-commands.md)), why a save the app made is not hidden from the watcher that saw it, and why the page carries the revision of the file its edit was based on instead of the server remembering the bytes it last served — see [External edits](#storage) and [ADR 0015](adr/0015-a-revision-is-a-content-hash-the-page-carries.md).

## Data

Three kinds of file, each with its own lifecycle, each carrying a `schemaVersion`:

| File | Content | Changes |
|---|---|---|
| Catalog | Offerings of one Academic Year (Groups, Meetings, credits, Exams, Hebrew and English names) | Crawled once a year, re-crawled before registration windows |
| Requirements File | Rules, Pools, Prerequisites, Offering Patterns, Equivalences, policies and Suggested Layout for one Program, across one or more Cohorts (`cohorts` in `core/src/requirements/schema.ts`, PR #319) | Yearly or less often |
| State File | Attempts, Timetables, Pins, the student's Cohort and Programs, ticked Manual Requirements, settings (`stateSchema` in `core/src/state/schema.ts`, PR #330) | Whenever the student edits |

- Zod schemas in `core` are the single source of truth. They generate TypeScript types, validate every file on load and every request, and export JSON Schema so hand-written Requirements Files get editor autocomplete and inline errors.
- Migration functions upgrade older files on load, so old State Files keep opening.
- A State File references Courses by course number, never by Catalog entry, so it survives importing a new year's Catalog.
- No real data ships with the app. The code is data-agnostic on purpose; real Requirements Files come later.

## Sources

### Catalog from Shoham

- Shoham is the only Catalog source; it needs no login but sits behind Radware bot protection. See [`research/biu-sources.md`](research/biu-sources.md).
- The crawler lives in **its own repo** with a README covering how to run it and why it respects the site. It is not part of the app deliverable.
- **Flow:** the student opens Shoham in a browser, runs a query by hand, then pastes the crawler script into the console. The script walks every results page and requests each Course's detail page one at a time with a delay, and can resume if interrupted.
- **Output:** a Raw Crawl file with string fields as Shoham shows them, plus a `meta` block the Catalog keeps as provenance: what was queried, when it was crawled, by which crawler, against which page, and whether the run reached the end of its query. Older crawls carry none of it, and import anyway.
- **Import:** the app's Shoham Importer turns a Raw Crawl into Catalog data, showing a preview with counts and parse Warnings before writing. Importing merges by Academic Year and course number, so crawls of several departments (e.g. for a double major) combine into one Catalog. A Raw Crawl is a **part** of a year and the app merges parts; several can be imported in one action. See [ADR-0010](adr/0010-raw-crawl-is-a-part-the-app-merges.md).
- **Re-import:** before confirming, the importer shows what changed (Groups added, removed, moved). A part speaks for a Course it carries rows for, and within it for the Offerings whose Semesters the part covered; Groups it does not name there are superseded, with a Warning. See [ADR-0011](adr/0011-a-part-speaks-for-the-offerings-it-carries-rows-for.md). Afterwards, every Variant is compared against the new Catalog using its Pick snapshots:
  - a moved Group gets a "changed since picked" badge showing old and new times
  - a removed Group becomes "no longer offered" and its Course returns to unassigned

### Requirements and Prerequisites

- The department publishes degree requirements and the Suggested Layout as PDF or Excel, and Prerequisites as a PDF, each updated yearly or less often.
- A maintainer converts these by hand, possibly with an LLM's help, into a Requirements File. The app understands only JSON.
- Prerequisites live in the Requirements File, grouped by department.

### Data repo

- Published Catalogs and Requirements Files live in a **separate data repo**, not the MIT-licensed code repo.
- The app has a "check for data updates" button that reads a Data Index at a configurable URL. It runs only on explicit click, never in the background. The URL is given with `--data-index` and has **no default**: the button is always there, and without a source it says "No source configured".
- **The Data Index** (#537, `core/src/data-index/`) is an `index.json`: a `schemaVersion` and a list of `files`. An entry has a `kind` (`catalog` or `requirements`), a `name`, a `path` relative to the index, `bytes` and `sha256`; a Catalog's also has its `academicYear` and its `sources` (query and `crawledAt`), and a Requirements File's the `jsonSha256` of its content, because an import stores the file spelled its own way. `npm run data-index -- <folder>` writes it. An entry that cannot be read is left out with a Warning.
- **What is new:** a Catalog is had when, for every one of its sources, the year's stored Catalog names the same query crawled then or later. A Requirements File is had when the stored one of its name holds the same JSON. The name is compared as the file system finds it: where that tells capitals apart, a stored `CS` does not count as having a listed `cs`, because they are two files there and importing `cs` writes a second one beside `CS` (#544). After an older Catalog replaced newer data, the newer entry still reads as had: the stored Catalog names its sources as a whole, and an Offering does not name its own. Ruled by the maintainer on 2026-12-30: that is left as it is (#549). The Warning before the import is what tells the student, and importing the newer Catalog again puts its data back. The page offers that beside every entry that is had, as "Preview again" or "Import again" (#555), through the same preview and the same question as the others, and the entry goes on reading as had.
- **The server performs the fetch** (`server/src/data.api.ts`, #538): HTTPS only and from the index's own origin only, after every redirect too; within a time limit; stopped at a size limit while reading, whatever `Content-Length` says; and a file is used only when its length and SHA-256 are the index's. No credentials, cookie or launch token is sent. The page names a file by what the index calls it, never by a URL.
- **A published Catalog is merged into the stored one of its year, never put in its place** (`core/src/catalog/merge.ts`), after a preview like a Raw Crawl's: an Offering it holds replaces the stored one of the same Course and Semesters, every other stays, and unknown Exams do not replace known ones. An Offering that moved to other Semesters ([ADR-0011](adr/0011-a-part-speaks-for-the-offerings-it-carries-rows-for.md)) is taken out only by a Catalog made from one query, since a Catalog does not say which of its sources covered what. For the same reason a Catalog made partly of an older crawl puts that crawl's Offerings over newer stored ones. A Warning in the preview says so (#544), one for each query the stored Catalog has from a later crawl, with both dates, and the import still goes through when it is confirmed. The newest crawl of a query counts on each side, and one with no query or no readable date is not compared. A Raw Crawl raises the same Warning (#551, `core/src/catalog/older.ts`), compared with the Catalog as it was stored before the import: of several crawls of one query chosen together only the newest is compared, because they are merged oldest first. Where the newest has no rows, an older one's rows still go in, and nothing is said of them.
- The page shows the source and the preview before a Catalog is written, and asks before a Requirements File is replaced.
- Students can always import files they got elsewhere, or crawl their own. A finished Catalog chosen by hand (#550) goes through the same preview and merge as a fetched one, under the Academic Year it states. Which kind a chosen file is, is read from its content and never its name, and a Catalog is imported alone: chosen with any other file, it is refused before anything is sent.

## Domain rules

### Requirement vocabulary (v1)

Requirements form a tree of these building blocks:

- `course(X)`, `allOf[…]`, `nOf(k, […])`, `credits(min, Pool)`
- `credits(min, Pool, surplusOf?)`: takes only the surplus of the `credits` Requirements it names (#457). A Course that one of those also accepts counts here only when that Requirement is satisfied without it, in `completed` and `projected` separately; any other Course of the Pool counts as usual. The rule asks about each Course on its own, so where double counting is allowed between the two, every Course the quota could spare counts in both. A name that matches no Requirement, is not a `credits` one, or leads back to where it stands is a Warning and is ignored.
- `total(min, Pool?)`: at least this many credits from every Course the student counts, or from a Pool's (#328). It takes no Course of its own, so it never competes with its siblings, needs no double-counting permission, is never reduced by a `cap` or an `exclusive`, counts each Course once, and cannot be Pinned to — the "totals count everything" of [Assignment](#assignment). A grand total written as a `credits` Requirement competes for Courses instead. See `core/src/requirements/schema.ts`.
- `cap(max, Pool)`: at most this many credits from a Pool count
- `exclusive[A, B]`: only one of them counts
- Equivalence declarations for renumbered Courses
- Prerequisites: `passed(X, minGrade?)`, concurrent taking allowed, a reference to a named set ("all first-year Courses"), or a Manual Requirement carrying the original text
- Offering Pattern per Course: Fall, Spring or Year-long
- Policies: the passing grade, and which passing Attempt's grade counts — the best or the latest — when a Course was passed more than once. **The policy never decides whether a Course is completed**: any passing Attempt completes it, so a pass followed by a failed retake is still a pass under either policy (#327). It chooses the grade a minimum-grade check reads (ADR-0009). Ruled by the maintainer on 2026-12-30: between Moed A and Moed B of one Semester the latest grade counts, and when the Course is taken again the best does. The app already meets it: taking a Course again is another Attempt, and `gradeAttempt` defaults to `best`; the Moeds of one Semester belong to one Attempt, whose one grade is the latest Moed's. See `policiesSchema` in `core/src/requirements/schema.ts`.
- Non-course requirements (English level, Hebrew expression, Jewish studies): Manual Requirements, or satisfied by exempt or credited Attempts
- Programs: a base rule set plus a Track. A double major is two Programs evaluated against the same Attempts, with overlap rules.

Anything the vocabulary cannot express becomes a Manual Requirement with its text. New building blocks are added only when real data forces them.

**Every Requirement carries a stable id.** A Pin in the State File references a Requirement by that id and the Requirements File it is in, and a ticked Manual Requirement the same way (`GLOSSARY.md`, "Pin", ruled on #287), so an id has to survive a Requirements File being re-edited or reissued for a new Cohort — otherwise every Pin a student has made silently stops resolving. Ids are assigned by the maintainer writing the file, not derived from a Requirement's position in the tree or from its text, both of which move.

### Assignment

- A solver finds the Assignment that satisfies the most Requirements. The student can Pin a Course to a Requirement.
- A Pin to a Requirement with `surplusOf` counts only once the other quota is met without the Course. Until then the Pin is kept, raises a Warning, and its Course counts wherever the solver places it. Honouring such Pins comes before satisfying more Requirements, as with every Pin. In a double major it gives way to a Pin on the same Course in the other Program that waits on no quota.
- By default a Course counts once among sibling Requirements, while totals count everything. A Requirements File can allow double counting explicitly, including whether a Course counts in both Programs of a double major.

### Plan

- The Plan is the student's Attempts. Past Attempts carry results; future ones are `planned`. A retake is another Attempt.
- Statuses: planned, registered, passed, failed, exempt, credited. Grades are numeric or pass/fail, with no GPA for now. Grades exist because some Prerequisites demand a minimum grade.
- Exemptions (English level, preparatory math) are Attempts with the `exempt` status.
- Completion is per Course, not per Group or per assignment, midterm or final.
- The Plan axis is real Semesters (e.g. 2026-27 Fall/Spring/Summer), starting from the Cohort, with Summer collapsed by default. For a Cohort that did not start in the Fall they are grouped by study year, which begins at the Cohort's own Semester: a Spring 2027 start has Spring 2027 and Fall 2028 as Year 1 (#553).
- "New Plan from Suggested Layout" creates planned Attempts once and keeps no link to the layout. The button reads "Fill from the Suggested Layout", since it only adds.
- The Plan is checked against the Requirements File, never the Catalog. Future years have no Catalog; the Offering Pattern stands in for it.
- **Plan checks, all Warnings:**
  - Prerequisite order, allowing concurrent taking where the rule says so
  - Semester against the Offering Pattern, skipped when the pattern is unknown
  - Year-long Course split across years
  - credit load per Semester, against the student's credit load limit (a setting, default 24). Ruled by the maintainer on 2026-12-30: 20 to 24 credits in a Semester is a good load for a student who does not work, so the default stands
  - missing Requirements
  - progression deadlines, when the Requirements File defines them
- **Each Warning names its target**, so a screen can put it on the right card: an Attempt (by its id) for the Prerequisite, Offering Pattern and Year-long checks, a Semester for credit load and a deadline, and a Program (by its Requirements File) for the missing Requirements, which it lists by id. For planning, a planned or registered Attempt counts as passed by the end of its Semester, and **a Warning that relied on one says which** (`reliesOn`, by Attempt id), so the screen can say "assuming you pass 89-110". See `core/src/plan/checks.ts`.

## Timetable

- A Timetable covers one Semester of the current Academic Year and uses that year's Catalog only.
- It holds named Variants (one primary) and Blocked Times. Blocked Times are per Semester and can be copied to another Semester.
- The planner assumes registration succeeds; first-come-first-served group filling is out of scope.

### Visual language

Decided in the prototype, because Pick state has to be readable at a glance across a full week:

- **Pencil** (dashed outline on the surface color) is an option you have not taken: an unpicked Group of the Course that is open.
- **Ink** (solid border, a thick edge and a tint in the Lesson Type's color) is a Pick.
- **Red pen** (red border plus a diagonal wash) is a Clash.
- **Hatching** is time already taken: Blocked Time, or a pencil option that would Clash.
- **Not read yet** (dotted, in the pencil grey rather than a Lesson Type hue) is a Group whose Pick state nobody has read: the Catalog and the State File are asked for in parallel, so the week is drawn before the Picks are known, and drawing that as pencil would be a week affirming that nothing is picked. A click made on it is held and sent once the Picks arrive (#111), or dropped and said to be not saved when the Variant it was for is gone (#454).

  Usually it lasts milliseconds, but it is **not** only transient: it is also how the Groups of an open Course look when the State File could not be read at all, which does not resolve on its own. So it may not be drawn by dimming the tile — that composites its 11px detail line toward the paper and takes it below 3:1, and an opacity is the one colour change a token the dark scheme redefines cannot rescue. Whenever it persists, the reason is said in words where the week would have been drawn, with a link to the Workspace screen.

The states need to differ in more than one property at once. Border style alone was too quiet to read. A previewed Group keeps its Clash styling, so hovering an option never makes it look safe. There is no legend: a Course's list of Groups says in words which one is picked and what each would Clash with.

While a Course is open the others step back by **losing their Lesson Type's color** and nothing else, so their text reads as before; they are not dimmed, for the reason under "Not read yet". A Clash keeps its red pen.

**Numbers are kept whole.** A course number (89-110) and an Academic Year (2026-27) never break at their hyphen. `whole` in `web/src/i18n/whole.tsx` draws a text with them kept on one line, and is used wherever a screen says one (#474).

**Light and dark.** Every color is a CSS token, and the dark scheme redefines the tokens rather than filtering the page: the ground becomes a dark desk, "paper" a raised surface, and each Lesson Type hue is lifted until it reads on a dark tile. It follows the operating system, and an explicit choice overrides it in both directions. Component styles never hold raw color values.

### Grid and Picks

- **Layout:** Sunday–Thursday columns, with Friday shown only if some Group meets on Friday. Hour lines with fainter half-hour lines, and an hour range that fits the Offerings. Blocks sit at their exact minutes.
- **Tile content:** the Course name first, since that is what students scan for, then course number · Lesson Type · Group, plus the times when the block is tall enough and wide enough: they are never broken across lines nor cut, and where there is no room for them they stay in the block's text for a screen reader (#529). A " · " stands only between two parts on one line, never at a line's start or end. Names wrap to two lines, or one in a short block, and a word wider than its block ends in "…" rather than being broken. A block too narrow for its course number, as Groups side by side are on a phone, draws the Course name alone, at the size a phone's other names have, and along the block's height unless the block is wider than it is tall; the rest stays in its text for a screen reader, and pressing it opens the Course. In a block narrower than 28 px, whatever the window's width, the edges are thinner, and the name is 9 px where 11 px does not fit, so that no letter is cut across its line (#529, #546). **More than fit are counted** (#534): a day holds as many side by side as its width has room for at 12 px each, which at 390 px wide is five, or four in a week that shows Friday. Where there are more, the first that fit are drawn and one last block says "+3 more", or is the Group itself where only one is left at that time, and goes to the Course's list of Groups. A Pick and a Group in a Clash are always drawn, so what is counted is always of the Course that is open, whichever Courses overlap there. Picks alone can still be more than fit; one too narrow for its name is then a block without it, which still says it to a screen reader and opens its Course. Nothing in a block is drawn smaller than 9 px.
- **Courses:** the side pane lists the Tray, which the screen calls "Courses", with the credits the Semester comes to when every Course's are known. Each row says the Groups picked and the one thing the Course needs next: a Lesson Type to pick, a Clash to settle, or that it is not in the Catalog. A Year-long Course has a "year-long" tag, and counts half its credits.
- **Showing options:** opening a Course swaps the list for its Groups, by Lesson Type, each with its times, who teaches it and in words what it Clashes with. The same Groups are on the week as faint blocks colored by Lesson Type, and one that would Clash with current Picks is hatched. Opening a Course saves nothing.
- **Picking:** two ways, both live at once: pressing a Group in the open Course's list, or its block on the week. Pressing the one picked takes the Pick back. Pointing at either lights up the other. Pressing a block of another Course opens that Course, so no Pick is lost to a press meant to look at it.
- **Adding:** "Add a course" opens a Catalog search. A row opens the Course to look at, and its "Add" adds it to the Tray. A Course is listed once, however many Offerings it has in the Semester. A Course that is there only because of the Plan has no "Remove course": its panel says why it is there and links to the Plan.
- A Group with several Meetings is picked as a whole; hovering highlights all its Meetings.
- **Complete and incomplete Courses:** a Course needs one Pick per Lesson Type it has, all in the same Semester. Until then its row says which one to pick next.
- **Year-long Courses:** one Pick per year, and the same Group covers both Semesters — confirmed from a real crawl, see [`research/shoham-raw-shape.md`](research/shoham-raw-shape.md).
- **Untimed Groups** sit in a "No fixed time" strip under the grid. They count toward credits and Exams and never Clash.
- **Clashes:** picked blocks that overlap sit side by side with a red border, as a Warning only.
- **Warnings:** one line under the week holds them. Each Clash is named and opens its Course, and an Exam Clash opens the Exam Timeline; when more than one Course needs a Group they are one entry, "5 courses still need a group", so a new Variant keeps it to a row. On a phone, where it stays in sight over the week, several entries are folded to the first and "Show all 10", which opens the rest (#499). One that comes while it is folded and is not the first is said in words in a live region beside the line, once (#522).
- **Notices:** what was refused, not saved, held or read again is said in one strip under the row of controls. A form keeps its own error and what was typed.
- **Tray contents:** the Semester's planned Attempts plus Courses added directly.
- **Plan Diffs:** a short list under the Courses, each with a few words on where the two differ and its one-click apply. One with nothing to apply is said without a button: a Course not in this year's Catalog, one offered in another Semester where the Plan already has it, and one "being scheduled in {Semester}", a `drop` held back as a note while another Semester's primary Variant in the same Academic Year holds the Course (#363).
- **Blocked Times:** listed under the Courses as "Time to keep free". Pressing one edits it, and "Copy to…" stands beside "Add" once there are any.

### Exams

- Exams belong to the Offering and are shared by all Groups.
- Every Moed is checked. A Clash is any two Exams on the same day, whichever Moed each belongs to; students decide what matters.
- Spacing Warning when Exams are fewer than **3 days** apart, adjustable in settings — and the stored setting is what the check is given, never a default standing in for it. The exam period is read per request, from the State File the threshold and the Picks are in plus that year's Catalog, because an Exam belongs to the Offering and no Pick carries one.
- The threshold is a count of calendar days: **whole, and never negative**. `0` is allowed and means *never warn me about spacing* — the check warns on a gap *fewer* than the threshold and two Exams on one day are a Clash, so zero raises nothing. A write of anything else is refused as the shape of the request it is, before the domain sees it; a State File already holding one still opens, with the field at its default and a Warning naming it, because a bound on a value is not a reason to lose a student's file.
- The **Exam Timeline** draws the exam period in the place of the week, chosen by "Week" and "Exams" in the row above (#485). One axis to scale, a line per Course, a card per Exam with its date, time and Moed: the first Moed filled, later ones outlined. The days between Exams run along the top, and a gap the spacing Warning names is red, with a band through every line. Two sittings of one Course too close for their cards take a second row in its line. A card and a line's name open the Course, and the other lines then lose their color.
- **Two Exams on one day:** both cards in red pen, a red line through every lane at that day, and a red 0 in the row of days, under the numbers beside it so that neither hides the other. The line under the week names the day and the Courses, and counts the gaps that are too short; each opens the Exam Timeline.
- **Where there is no room for the axis,** below 52rem of panel, which is a phone and a narrow window, the cards are a list by Course. A clashing card names the other Course and any other crowded one says how many days it is after another. On a phone the Exams come before the Courses.
- **Under the timeline:** a Year-long Course's Exams, which record no Semester (#214), one in an Exam Clash in red; and the picked Courses with no published Exam, by name.
- An exam period that could not be read is said there and in the line under the week, never drawn as empty (#184). Without a Catalog to read it from that is what is said too, with a link to the Workspace screen, and not that every Course has no published Exam. "Nothing clashes" waits for the Exams.

### Plan Diff

- A Variant and the Plan never sync automatically. Divergences show as Plan Diffs, each with a one-click "apply to Plan" (add, move here from another Semester, drop, move to the other Semester), except `not-offered`, a held `move`, and the `drop` held back as "being scheduled in {Semester}" (#363), which have nothing to apply. No apply plans a Course twice in one Academic Year (#355).
- Marking a Variant as registered offers to apply all its Plan Diffs at once, and applies the list the student was shown or nothing.

### Generator (after the manual grid)

- It lists the clash-free Group combinations for the Tray of the Variant shown, best first, five at most (`core/src/generator/generate.ts`, #443). A combination, a **candidate**, is one Group for every Lesson Type of every Tray Course whose Offering is known; a Course with none is named as left out, never silently dropped. A Course with several Offerings in the Semester is tried through each, all its Groups from one of them and never two mixed, starting with the one its Tray entry describes (#335, #450). A combination the Tray would read as an earlier-listed Offering with more Lesson Types, because both number those Groups alike, is not a candidate: a Pick does not record its Offering. The search says when it passed one over, so the dialog never claims that every combination Clashes when one of those may not, and it names the Semesters of the Offering a choice is from when the Course has several (#471). The Variant's own Picks are not kept fixed.
- **The default ranking, in this order:** fewer minutes inside a Blocked Time, more free days (of Sunday to Friday), fewer gap minutes between Meetings on one day, a later earliest start. A Blocked Time is ranked against and never drops a candidate. Exam spacing is not a key: Exams belong to a Course and not to a Group, so every candidate over one Tray has the same spacing.
- **One top priority** (#559): the student can have any one of those four keys compared first, and the other three follow in the order above; the first is the default. The dialog's control over the suggestions asks for it, and it is a parameter of the search (`priority` on the candidates read), because the best five by one key are not the best five by another. It is kept while the Timetable is open and is stored nowhere; if it ever is, ADR-0014 decides where. Ordering all four keys by hand was the other option and was not chosen.
- It runs under hard time and iteration limits (`GENERATOR_LIMITS` in `app/src/generator.ts`). A search a limit stopped says so and still lists the best found up to then, which may not be the best there is.
- The candidates are computed on every read and never stored. "Suggest a week" lists them in a dialog, each with a small drawing of its week, and "Use this week" records one as a new Variant, `<source name> (generated N)`, or `<source name> (מוצעת N)` when the page is in Hebrew, which is an ordinary name from then on (#517), beside the one it was generated for and with its Tray: one undo step, never primary and never registered, refused when the Catalog no longer holds one of its Groups, or as stale when the State File changed since the candidate was worked out. The student then adjusts it by hand (#444, #445).

## Screens

1. **Overview** (#488): first in the navigation, at `/overview`; the app still opens on the Timetable. Four panes at once, to look at: the week and the Exam Timeline of one Semester, the Plan, and Progress, which is each Program's credits and what is still to choose. The Semester chosen sets the first two, which show its primary Variant and name it. It is kept in the URL and saves nothing.
   - A pane is one link to its screen, all of it, and holds no control. It is drawn by that screen's own components, given nothing to press, from the same served data. The week and the exams open the Timetable on the Semester shown, the exams on "Exams", which `view=exams` in the URL asks for until "Week" is chosen.
   - From 1000 px wide the four fill the window. The week's hours shrink to fit. A pane that is still too low shows the start of its content, whole entries only but for a block of the week, which is drawn as far as it goes, and says how many are not shown in full; it never scrolls inside itself. Narrower, it is one column with nothing left out.
   - Each pane reads for itself, and one that is empty or could not be read says so in its own place.
2. **Timetable** (landing): one row of controls above everything: the Semester, whose menu has the other Semesters and Academic Years and which opens on today's when the URL names none; the Variant tabs; one menu for the rest of what can be done to a Variant; "Week" or "Exams", which the panel below shows; and "Suggest a week", which opens the Generator's suggestions. Under it, the side pane on the start side and the week or the Exam Timeline beside it, the Warnings in a line under the week. The side pane lists the Courses, the Blocked Times and the Plan Diffs while there are any, or the one Course that is open. On a phone the pane is above the week (#484), and below the Exam Timeline. Undo and redo serve every Semester from one stack (ADR-0013), so an undo or redo that changed Semesters other than the one shown names them, each through the translation tables (#427, #433), and one that changed no Semester at all — a Pin, the Cohort — names the edit and says no timetable changed (#433).
3. **Plan** (#482): a column per Semester, grouped by year, three years across and one below 1100 px. The year is the Academic Year for a Cohort that started in the Fall, and with none chosen. For any other it is the study year, "Year 1", and each column names its own Academic Year, since one group spans two; Semesters before the Cohort come first, by Academic Year and in no study year, and "Show another year" adds a whole study year (`planYears` in `web/src/plan/columns.ts`, #553). The Overview draws the same groups. Summer is shown on request, and by itself when it holds a Course or a Warning.
   - A card shows the Course, and its grade, its status or its Warning mark when it has one. The mark's accessible name says the Warnings in words. A mark's hue is the status, whose word is left off the card only when it is planned, or passed with a grade.
   - Cards drag between columns. Pressing one opens **the one editor** at the card, over the columns so that none moves, and at the bottom of a phone's screen: the Warnings in words, the six statuses, the grade, "Move to" for moving without a drag, "Take it again" and "Remove from Plan". The grade shows on a passed or failed Attempt and on any that holds one, so the Warning about a grade with no result can be cleared; "Take it again" on a passed or failed one. Escape closes it and gives the focus back to the card.
   - A Warning that assumes more than three Courses are passed names two and counts the rest, and opens to them (#474).
   - A credit load or deadline Warning sits on its Semester, and the missing Requirements above the columns. A Course is added at the foot of the column it goes to.
   - What became of an edit is said in one strip under the heading, until the next action. A grade that is not one is said beside its field. A Plan that cannot be read is said where the columns would be, with a link to the Workspace screen when the fix is there.
4. **Progress** (#483): first the credits passed, planned and still to choose, in one bar per Program, never summed over a double major. The total is `degreeCredits` on a Program's Progress: the `min` of the top-level `total` Requirement that names no Pool; with none, of the one top-level `total` that names a Pool (#489). In that case the bar counts only that Pool's Courses, passed and planned alike, and says so by the Pool's name (`degreePool`): the CS Program's total is of department Courses, out of 129, so its Jewish studies credits are not in the bar. A file with neither, or with several that name a Pool and none that does not, has no bar and its credits are said in words. Then the top-level Requirements in three sections — still to choose, on track if the Plan holds, done — each opening to what is inside it, in the file's order, and last the Courses that count toward no Requirement, each with its status in words, so a failed one is told apart (#490). A Requirement that opens has a mark that follows its state; a met one with nothing inside it, such as a limit, neither opens nor has the mark. A Course has its Pin where it is listed, with "Decided for you" to take the Pin away, where there is something to decide: another Requirement or the other Program could take it, it counts toward none, or it is pinned. A ticked Manual Requirement can name the Courses it rests on, of those the student has Attempts of (#458): they are said on its row and count nothing. The Programs, their Tracks and the Cohort open in place under one "Change". "What if I switched?" is a mode of it: the result is drawn below, marked as a what-if all the way down, compared as if the Plan holds, and nothing is saved until it is made the student's choice. With no Program chosen the screen asks for one. The forms fit a phone however long a Program's name is (#498).
5. **Courses:** Catalog search (department, Semester, day and time, Lesson Type). A Course page shows Groups, Exams, Prerequisites and the Requirements it can count toward.
6. **Workspace:** named "Files and backups", at `/workspace`. It opens from the menu at the end of the top bar and is not in the navigation (#483); the menu also holds the language and the color scheme, and undo and redo stand beside it. In a folder that is not a Workspace yet the other screens say so and link here: with none of the Workspace Layout there that is all they show, and with part of it a line above the screen, so saved work stays in view.
   - imported Catalogs and Requirements Files
   - State Files, with a picker when there are several
   - import and "check for data updates"
   - backups and restore
   - settings: language, Exam spacing, credit load limit (#291, default 24)

   **First cut (#238):** whether the folder is a Workspace, with "create the workspace folders" when it is not (`POST /api/workspace`, whose refusal is worded without claiming nothing changed), and backups and restore: the snapshots newest first, grouped by day and named by their time, with a Restore on each (`GET /api/backups`, `POST /api/backups/restore`). A restore is based on the State File revision the listing serves beside the snapshots; it is an ordinary undoable edit, and every refusal it can answer with — `backup-refused` among them — has a sentence about a restore, not one borrowed from another screen — except the two generic save sentences, `workspaceNotReady` and `saveUnconfirmed`, which are true of any save. Over a State File that cannot be read (#412) the listing still serves that file's revision and a restore replaces it, its bytes kept in `.backups/` first; that one restore is not undoable ([ADR 0013](adr/0013-undo-is-snapshots-not-commands.md)). The State File's own Warnings are one line above the backups (#172). The Catalogs and Requirements Files the Workspace holds are listed, by Academic Year (`GET /api/catalogs`) and by Program name. One or several crawls of one year are imported together, after a preview of what the Catalog would hold and what would change in it (#460, #478), and a finished Catalog is chosen in the same place and imported alone (#550); a Requirements File is imported one at a press, and replacing one asks first (#461). "Check for data updates" (#539) lists what the data source has and hands a chosen file to those same imports. "Settings" (#542) holds Exam spacing and the credit load limit, each a whole number of 0 or more: it is sent once Enter or leaving the field confirms it, one that is not such a number is said beside its field and not sent, and while the saved numbers are not known the fields are off and show none (#184). A number confirmed during another save waits for its answer, and is given up if that save fails, so that what is said of it stays. The language stays in the menu. The State File picker comes later.

## Architecture

```
core/     pure domain: Requirement engine, Assignment solver, Plan checks, Clashes, Exams, generator.
          No I/O, no DOM, no fetch.
app/      use cases (importCrawl, addAttempt, createVariant, diffVariantAgainstPlan, …)
          plus a Workspace port: status, create, list, read, write and watch files.
server/   Hono HTTP API exposing app/, filesystem Workspace adapter, static UI, CLI entry point.
web/      thin React UI; talks only to the HTTP API through Hono's typed client.
```

- `web` never imports `core` or `app`. It knows only the API contract, which is typed from the shared schemas without code generation.
- That one edge, `web → server`, is narrowed twice over: to types, and to the **erasable** spelling of a type import. `import type { ApiType } from "@biu-cs-planner/server"` is what `web/src/api.ts` writes and the only form allowed. Under `verbatimModuleSyntax` (set in `tsconfig.base.json`) TypeScript emits imports as written: `import type { X } from "m"` disappears, while the inline `import { type X } from "m"` emits `import {} from "m"` — a specifier a bundler still has to resolve, which would pull `server/src/index.ts` → `workspace.fs.ts` → `node:fs/promises` into the browser bundle. The re-export forms split the same way (`export type { X } from` erases, `export { type X } from` does not) and are judged by the same rule.
- The allowed edges are data in `tools/pr-review/layering.ts`, which is what the graph check on every pull request enforces. A narrowed entry there **always** means erasable: there is no weaker narrowing to choose, because the only reason to narrow an edge is that code must not travel along it.
- One repo with npm workspaces, published as **one** npm package, `biu-cs-planner`. It contains the bundled server (zero runtime dependencies), the built UI and a `bin` entry. The name was unclaimed on npm on 2026-09-11.

## Storage

- A Workspace is a folder: the current directory, or `--workspace <path>`.
  ```
  my-degree/
    catalogs/2027.json
    requirements/cs-single-2027.json
    alice.state.json          (one or more State Files)
    .backups/
  ```
- On first run the app offers to create this **Workspace Layout** — the folders above, which is what the code and both Workspace adapters mean by "the layout", and not the department's Suggested Layout. Nothing is written without asking.
  - **Creating it is not transactional, and does not need to be** (#166). The adapter makes the folders one at a time and does not roll back, so a create refused part way — a `requirements` it cannot make after `catalogs` was made — leaves the earlier folders standing. What a refused create guarantees is that nothing already there was replaced, not that the folder is untouched. `status()` is how to see what it left: it reports which parts of the Workspace Layout are missing, and accepting the Workspace Layout again makes the rest once whatever refused it is fixed. A name the Workspace Layout needs that a plain file holds is not missing: `status()` reports it apart, under `notAFolder`, and the Workspace is not ready (`statusOf` in `app/src/workspace.ts`, #243, PR #316); `create` cannot make it, and the next create or write refuses it by name. A half-made Workspace Layout is a state the app can describe and recover from, of empty folders that cost nothing; a half-written State File is neither, which is why the write path is atomic and this one is not. So whatever the Workspace screen (#238) says after a refused create, it must not say that nothing was changed.
- **Autosave:** every edit saves the State File after a short delay, using atomic writes.
- **Undo/redo:** an edit is a pure function in `core`; `app` keeps the previous State File value on a
  stack with the label the use case supplied, and undo writes an earlier value back through the same
  guarded save. One stack per open State File, settings excluded, the last 100 edits or 8 MB, held in
  memory and gone on restart. There is no command concept ([ADR 0013](adr/0013-undo-is-snapshots-not-commands.md)).
- **Backups:** rotating snapshots in `.backups/` (last 20 saves plus one per day for 30 days), restorable from the Workspace screen. Built in #67, and these are the decisions it made:
  - **A snapshot is a copy of what a save replaced**, taken out of the bytes the save read for the external-edit guard and written before the rename. So a first save leaves no snapshot — it replaced nothing — and every save after it does. That reading is what makes "restoring first backs up what it replaced" fall out of the save path rather than being arranged: a restore is an ordinary save, so it snapshots like one.
  - **Both halves of the retention rule keep, and what is left over is deleted**, never the other way round. The two disagree in the interesting cases: 200 saves in one afternoon keeps the last 20 *and* that day's newest once those age out; the app opened once a month keeps saves from months ago because they are among the last 20, so age alone deletes nothing; a day with nothing saved is a day with nothing to keep and no reason to hold on to something older. The rule is one pure function in the Workspace port (`backupsToPrune`), shared by both adapters so neither can prune differently, and the day a snapshot belongs to is a **UTC** day — a local one would re-bucket a student's snapshots when they changed timezone, and pruning is the part that destroys data.
  - **A snapshot that cannot be written refuses the save.** `.backups/` is part of the Workspace Layout and a save already refuses when a part of it is missing, so an unwritable one refuses the save too — under a reason of its own, `backup-refused` (`BackupRefusedError` in the port, #229), and not `workspace-refused`, because the State File it was saving read perfectly well and the student must not be told otherwise. Saving anyway and quietly keeping no backup is invisible until the day it matters. **Pruning is the other way round**: it runs after the save, it only deletes, and a snapshot it could not remove is one too many rather than one too few, so it never costs a student their save.
  - **A backup is not a `WorkspaceRef`.** Nothing above the port ever asks for one to be written, so there is no write for a ref to name; a third kind in that union would hand `write` a third target and would weaken `requireCatalogRef`, whose last line refuses on `ref.name`. `app` reaches snapshots through `listBackups` and `readBackup` and through nothing else, which costs it the ability to enumerate the folder itself and buys that the only thing writing into `.backups/` is the save.
  - **A snapshot is read through the same reader a State File is**, `parseStateFile`, with the same migration table behind it — because opening a file an older build wrote is what a backup is *for*. It is forgiving in the same way too: a snapshot with one unreadable entry restores the rest and says what it dropped, and only one that is not a State File at all is refused.
  - **The current `settings` survive a restore.** [ADR 0013](adr/0013-undo-is-snapshots-not-commands.md) keeps `settings` off a snapshot's type, so a restore cannot put a preference back — a restore is an undo of many edits at once, and undoing a Pick may not flip the UI language. The file in `.backups/` does hold the settings of its moment; the restore leaves them there.
  - **The newest thing in `.backups/` is the state *before* the last save**, and never the last-saved content itself. A snapshot is of what a save replaced, and a save over a file somebody else wrote is refused by the external-edit guard before it reaches the snapshot — so when Dropbox, git or a second tab overwrites a State File, no copy of the student's last-saved content is taken. That is the right trade: the other writer's bytes are still on disk unoverwritten, which is the thing worth keeping, and the refusal is what keeps them. Written down so nobody reads `.backups/` as holding every revision of the file.
  - **The Workspace screen calls the routes** (#238). `GET /api/backups` lists the moments and `POST /api/backups/restore` names one. A snapshot is named by **when it was taken** and never by a path, as every other route names a year, a Semester or a course number.
  - **What a student is told when `.backups/` is the problem is that no backup could be made, so nothing was saved** (#229, PR #266). A `.backups` that is a plain file, or one the app may not write into, refuses the *save*; the adapter raises `BackupRefusedError` for anything that goes wrong in the snapshot step, `app/src/edit.ts` answers it as `backup-refused`, and each screen's map — exhaustive over `EditRefusal`, so the arm forced a string on every one — words it for what the student did: `picksBackupRefused` on the Timetable, `progressBackupRefused` on Progress, `settingsBackupRefused` for a preference, `planBackupRefused` on the Plan screen and `historyBackupRefused` for an undo or redo. None of them says the saved work could not be read, which before #229 the Timetable said about Picks that had read perfectly and were on screen.
  - **Sentences the Workspace screen must not inherit when it is built.** `catalogRefusedByWorkspace` in `web/src/i18n/timetable.ts` is about a *Catalog* read — "The workspace would not read the catalog file", said for the Catalog query's refused arm (#149) — and the Timetable's `workspace-refused` → `picksRefused` mapping (once `picksUnreadable`, until #262 stopped it claiming a read for what may have been a failed write) is about Picks, and the five `…BackupRefused` sentences above are each about a change the student made on its own screen. None of them is true of a Workspace screen, and the reason word is shared across routes deliberately while the sentence must not be: a screen that reused one would tell a student their Picks are unreadable, or their click unsaved, when what happened is that a folder could not be created. The row that route wants was written out and measured on PR #150, and the Workspace screen (#238) is its caller: `workspaceCreateRefused` in `web/src/i18n/workspace.ts`.
- **External edits:** each save carries the revision of the file it was based on. If the file changed on disk meanwhile (Dropbox, git, an editor, another tab), the server refuses the overwrite, and the page says so and re-reads the file as it now is.
  - **A revision is a SHA-256 of the file's bytes as read, taken in the Workspace adapter, and the page holds it and hands it back.** Not an mtime, not the parsed document, and not the server remembering the bytes it last served: [ADR 0015](adr/0015-a-revision-is-a-content-hash-the-page-carries.md) records why each of those loses, and `GLOSSARY.md` glosses **Revision** against the other things this repo calls a version. The type is still spelled `StateFileVersion` and the field `version`.
  - A save based on **no** revision is the claim that the file does not exist, and is refused when it does. So a client that forgets to send one can create a State File and can never overwrite one: forgetting fails closed.
  - This is a refusal and not a Warning, and it is not the only one: every refusal in the app is about the folder or the file rather than about what the student chose. A folder that is not a Workspace yet is not silently made into one. A State File or a stored Catalog this build cannot read back is not overwritten, because it may be hand-edited and replacing it would lose whatever it holds — except by a restore of a backup (#412), which keeps the replaced bytes in `.backups/` first. And a target the Workspace will not touch at all — a name that is a path, a file resolving outside the folder, a file that is there and cannot be read — is refused as a `WorkspaceRefusedError` and not by this guard's `StateFileChangedError`, because nothing changed and there is no revision it could honestly report as found; reporting an unreadable file as absence instead would let a save based on there being no file overwrite one that was there all along. Every domain check, by contrast, is a Warning and the edit goes through, because a Warning costs the student nothing and leaves them the decision; here going through means destroying work nobody can see any more, and the Warning would be a note attached to the loss. **A read can be refused too, and that is not a Warning either** (#149): a Warning is a problem found in something that was read, and a Catalog query the Workspace would not let read has nothing to find one in. So `listOfferings` and `getOffering` answer a refusal with an arm of their own (`CatalogRefused` in `app/src/queries.ts`: #249's reason code and `app`'s sentence), a 409 on the Catalog routes and `catalogRefused` inside the exam period's 200, and their Warnings hold only what is wrong with a Catalog that was looked for.
  - **A refusal says what the edit would do to the file as it now is** (#104): `still-possible`, `already-done` or `conflicts-now`, worked out by running the refused edit again on the newly-read State, which is tractable because an edit is a pure `state -> state` function (ADR-0013). Nothing is re-applied on the student's behalf. For a Pick that is `still-possible` the Timetable offers one button that sends the click again (#409), through the same guarded save, and the offer goes with the student's next click. No other edit is offered again yet.
  - **A Timetable click made while a re-read is on its way is held, and sent on the revision the re-read brings** (#334, #440), after a refusal, after an answer that did not show the week, or from the press of an undo or redo until its re-read lands (#455). It is dropped, and said to be not saved, when the re-read brings no revision, when a click held before it was not saved, when the student leaves the week, or when what the click was about has changed: another Variant shown, a Group another writer picked for the same Lesson Type, another Blocked Time at the index.
- **Encoding:** a leading UTF-8 BOM is not content, and is dropped on read. Several Windows editors add one, and a Catalog dropped into `catalogs/` by hand or a State File somebody edited is exactly the file that arrives carrying one, so a file whose bytes begin with a BOM is read as the JSON it holds rather than coming back as text nothing can parse. The **revision is still of the bytes as read, BOM included**: two files differing only by a BOM are two files on disk, so one State File stored with a BOM and without it has two revisions — and a guard that called them one revision would be blind to whichever tool added or removed it.
- The server watches the Workspace folder, not individual files, and the UI reloads on external changes. Watching the folder is what sees a Catalog *appear* — dropped into `catalogs/` by hand, arriving with a git clone, landing over Dropbox — which watching a file cannot. One `fs.watch` per watched folder — the Workspace root, `catalogs/` and `requirements/` — non-recursive, so that a `.git` inside the Workspace does not turn every git operation into a reload. `.backups/` is not watched: a rotating snapshot is written only by the app and nothing in it is shown, so once autosave lands its snapshots would otherwise be a reload each.
  - **The app's own writes move the count, on purpose.** Autosave, a Catalog import, an undo and a restore from a backup all land in a watched folder, and every one of them is reported: the folder really did change, and a counter that said otherwise would be lying. **Nothing suppresses anything** — the page is what stops being harmed. It re-fetches and reconciles rather than resetting, keeping what is on screen until the new answer arrives, so a reload a page triggered itself costs one loopback request and nothing visible. The fix lives in `web`, where the harm was, and not in the watcher (#88).
    - Suppression in the Workspace adapter was rejected because **the count is global**: one number serves every poller and there is no per-connection state anywhere on that path, so an adapter that swallowed the event its own write caused would swallow it for *every* page. **Two tabs on one document**, which this app supports: tab A's save **is** tab B's external change, and both tabs hear it, including the tab that made it. The saving tab re-reads its own bytes — a wasted request, never a wrong screen — and tab B reloads, which is the behaviour the bullet above promises and the one a global suppression would quietly take away.
    - Suppressing only the temporary file is insufficient: the rename onto the real name is the event that matters and is indistinguishable from an editor saving that file. Having the page tolerate exactly the next bump after its own save was rejected too, because a genuine external edit landing inside the same settle window is swallowed with it. And a save cannot simply *return* the count it caused: the count moves once the folder has gone quiet, which is long after the save's response went back.
    - **Telling the app's own write from someone else's is the save guard's job, not the watcher's.** The guard answers it from content — the revision a save was based on — which is why it is exact where a filesystem event cannot be. The undo stacks answer the same question the same way, and it is why a State File changed on disk empties them ([ADR 0013](adr/0013-undo-is-snapshots-not-commands.md)).
    - **So `.backups/` stays a special case on its own merits, not as an instance of a general rule.** Nothing in it is ever shown, so watching it could only ever cause work. That is the whole reason, and it does not reach the root or `catalogs/`, where what is written *is* shown and an external edit to it is exactly what the watcher exists for.
    - This binds the three tickets that save: the first save from the UI (#80), backups (#67) and undo (#73). None may add suppression, and each must leave the page able to tolerate its own write.
- **How the page hears about it:** each settled burst of filesystem events moves a count, and `GET /api/workspace/changes` serves it; the page remembers the last count it saw and reloads what it is showing when the number differs. A count and not a revision: it restarts at 0 with the server, and nothing compares a file against it. A number the page **asks for**, not news the server pushes: `web` reaches the domain only through the HTTP API and may gain no second source of truth, an `EventSource` cannot send the launch token in an `Authorization` header (which would put it in a query string, the arrangement [ADR-0004](adr/0004-localhost-auth-bearer-token.md) turned down), and a websocket upgrade needs a different adapter on each of Node, Bun and Deno — a Node-only API in a server that avoids them. Pushing can be added behind the same count later without `web` learning anything new.
- Bursts are debounced rather than throttled: an editor writing one file emits several events and a clone emits many, and each should be one reload, after the folder is quiet.

## Security

### Authentication

| Threat | Defense |
|---|---|
| Malicious website in the same browser (CSRF, DNS rebinding) | Host and Origin checks, JSON-only writes, required `Authorization` header |
| Other OS users on the same machine | Launch token |
| Network access beyond loopback | Password required |
| Another process running as the same user | Out of scope: it can read the Workspace directly |

- The server binds loopback only: `127.0.0.1` by default, and `--host` also accepts `localhost` and `::1` (bracketed as `[::1]` too), (`LOOPBACK_ADDRESSES` in `server/src/cli.ts`), the same three names the `Host` check accepts (`LOOPBACK_NAMES` in `server/src/guard.ts`). It rejects a non-localhost `Host`, cross-site `Origin` on writes, and non-`application/json` write bodies.
- **Launch token:** the CLI opens `http://localhost:<port>/#t=<token>`. The page stores the token in `localStorage`, removes it from the URL, and sends `Authorization: Bearer <token>` on every request.
- **Token storage:** the token lives in the user config directory, never the Workspace (which may be synced or committed). It is stable across restarts, so bookmarks keep working.
- **Rotation:** `biu-cs-planner rotate-token` replaces it, and replacing the file is the whole of the revocation — the token has no expiry and nothing keeps a list of retired ones. This is the other half of the bullet above rather than a separate feature: stability is what makes a leak permanent, and the launcher prints the token inside a URL, which is what ends up in a pasted bug report or a screenshot. Written to a temporary name in the same directory and renamed over the token file, `0600` inside a `0700` directory, so an interrupted rotation leaves the old token whole rather than a truncated one the next launch would still match against `TOKEN_PATTERN` and trust for good. It prints the path and no URL: nothing is listening yet, so a port would be a guess, and reprinting a fresh secret into the scrollback that leaked the last one would undo the rotation being reported. **A command and not a button in the page:** a page holding a leaked token would otherwise be authorising its own replacement, and could lock the student out of their own planner — reaching the terminal proves more than holding the token does. **It finishes at the restart, not at the command:** a running server read the token once at startup and holds it in memory, so the retired token keeps opening that process until it exits. That is ruled, not merely current behaviour (#128): re-reading the file per request would put a filesystem touch and a new failure mode on the authentication path — a token file missing or unreadable mid-run would have to mean something other than "let everyone in" — and watching it would be a second watcher for one file, while the server is bound to loopback anyway. The reasoning is kept at the top of `server/src/token.ts`. So the cost is paid in words: `rotate-token`'s output and `--help` both say plainly that a server already running keeps the old token until it is restarted, and the output says to stop it with Ctrl-C, because a notice claiming the old token was refused already would tell a student they were safe with the leak still open. From the next start every bookmark and every open tab is refused, which is the point of it. An open tab keeps its retired token in `localStorage` and goes on sending it, so every read and write comes back 401 — and since #126 **it finds out on its own**: the change poll reports a refusal once on entering it and once on leaving it, the screens re-read, and the page says its launch token was refused (`tokenRetired`, distinct from `tokenMissing` for a page that never had one) — the Picks still leave the week, because they cannot be read, but the page says why instead of looking healthy.
- **Pairing code:** a browser without a token is asked for a 6-digit code printed in the terminal. The code is single-use, expires after 5 minutes, and allows 5 attempts. Later, `biu-cs-planner url` prints the token URL.
- **Password:** binding beyond loopback (`--host`) is refused unless a password is set. It is stored as a scrypt hash in the user config directory, with rate-limited login.

The rejected options (cookies, TLS, sockets) are in [ADR 0004](adr/0004-localhost-auth-bearer-token.md).

### API and data rules

1. The API exposes domain operations, never file paths. File access is confined to known Workspace subfolders after resolving symlinks, `.json` only, with atomic writes and request size caps.
2. Every request body and every file read goes through Zod. Unknown keys are stripped, `__proto__` and `constructor` keys are rejected, and raw input is never merged into existing objects.
3. Requirements and Catalog data are interpreted, never executed: no `eval`, no `new Function`, no regular expressions from data. Pools match by prefix or range.
4. The solver and generator run under hard time and iteration limits.
5. **UI hardening:**
   - no `dangerouslySetInnerHTML`
   - links from data allowed only with `https:`
   - strict CSP, built in `server/src/ui.ts` (#170): `default-src 'self'`; the one inline script in the entry document, the scheme stamp, allowed by its hash — see `web/index.html`; `style-src 'self'` without `'unsafe-inline'`, since the Timetable grid's `style={{…}}` goes through the CSSOM, which CSP does not govern
   - `frame-ancestors 'none'`
   - `X-Content-Type-Options: nosniff`
6. The "check for data updates" fetch happens on the server, as described under [Data repo](#data-repo).
7. **Where a State File Warning reaches the student (#172).** Two kinds, two surfaces, and a route that answers with the file's Warnings follows this rather than inventing a third. A Warning attached to the *file* (`entry-dropped`, `pick-not-unique`, `timetable-not-unique` and the rest) is true until the file changes, so it is one persistent line on the Workspace screen, drawn from the latest served read. A Warning attached to a *click* — the same Warnings on the answer to an undo or redo (its 200 and its 409) or to a Timetable edit — is said once in the open screen's `role="status"` region and retired by the next act, pointing at that line (and not said while the file's latest read was refused, since the line is then not drawn). `settings-unreadable` stays where #115 put it, on every screen; the kinds raised only for a file that could not be opened at all arrive with a refusal, which each screen says instead. The accounting of every kind is `web/src/workspace/fileWarnings.ts`, exhaustive at compile time. None of them refuses anything.
8. **No affirmative statement from an answer that carries none (#184).** A screen never says something about a student's data — no Pick, no Clash, no Warning, "nothing picked yet" — on the strength of an answer that did not carry it: loading, refused, unreadable, unreachable. Data the page had read is kept and labelled stale — which #218 is still carrying to every screen — and data it never read is never drawn as known. The Course list says once above itself that the Picks are unread (#119), and the Timetable's `clashes` falls back to `[]` only under the invariant written beside it and tested in `web/src/timetable/unread.browser.test.tsx` (#120). `picksNotice` in `web/src/timetable/TimetableNotices.tsx` carries the first case of it.
9. **Supply chain:**
   - bundled server with zero runtime dependencies
   - committed lockfile
   - no install scripts: none in the published package, and none run by CI — every workflow installs with `--ignore-scripts`
   - published from GitHub Actions with npm provenance and trusted publishing

## CLI and distribution

- **Run:** `npx biu-cs-planner`, or install with `npm i -g biu-cs-planner` and remove with `npm rm -g biu-cs-planner`.
- **Runtimes:** Node ≥22, raised when Node 22 reaches end of life (April 2027). The server avoids native modules and Node-only APIs where possible, so `bunx` and `deno run npm:` work too.
- **Port:** a fixed default port, **8900** (echoing BIU's 89- Computer Science prefix), so the URL is bookmarkable. If it is taken, the server uses the next free port and says so.
- **Single instance:** a lock file in the Workspace. Launching again while one is running opens the browser to the running instance.
- **Browser:** opens by default; `--no-open` skips it. The URL is always printed. The server runs in the foreground of the terminal.
- **Logging:** none by default (#165). `--debug` writes every error the Workspace port throws to stderr, the external-edit guard's `StateFileChangedError` aside: a `WorkspaceRefusedError` — a refusal the app answers with a named reason — with its reason code (`refusalLine`), and any other error in its own words (`failureLine`, #357), each with its errno and `cause` chain and the launch token scrubbed out; the absolute Workspace path may appear, because the flag is opt-in and the terminal is the student's own. **The launch token never appears in it, in any mode**, and the page's answer is the same with or without the flag. Never a file: one in the Workspace would be data the app writes into the student's folder (ADR-0003). The rule is kept in `server/src/debug.ts` and on `WorkspaceRefusedError`'s `cause`.
- **App updates:** `npx biu-cs-planner@latest`, or an in-app "check for app update" button (explicit click) that shows the command.
- **Releases:** pushing a git tag triggers CI to test, build and publish.

## Language and direction

- English and Hebrew UI with a switch. Hebrew translations can come after v1.
- **Right-to-left support is mandatory from the first component:**
  - every string goes through translation files
  - direction-neutral CSS only (Tailwind `ms-`, `me-`, `start-`, `end-`)
  - `dir` set on the root
- Course names come from Shoham in both languages. In English mode, a Course with no English name shows its Hebrew name.

## Development

- Stack: Node 24 LTS, TypeScript, npm workspaces, Vite for `web` (dev server proxies to the API), esbuild bundles `server`, Vitest, React and Tailwind.
- Node and npm come from the machine; see [`CLAUDE.md`](../CLAUDE.md).
- `@types/node` tracks the supported **floor** (Node 22), not the development runtime, so reaching for a
  Node-24-only API is a typecheck error here rather than a CI failure on the Node 22 job.
- **Tests:**
  - `core` is test-driven with small invented fixture Catalogs and Requirements Files, independent of real data. It covers the engine, solver, Clashes, Exam spacing, generator and migrations.
  - The Shoham Importer is tested against real Raw Crawls kept as fixtures. The crawler repo tests its parsing against saved Shoham HTML pages, including a Year-long Course.
  - The Workspace adapter gets integration tests against a temporary folder.
  - The Timetable's layout is asserted in a real Chromium (Vitest browser mode, Playwright provider): that the week reads right to left in Hebrew, that a time range survives a Hebrew line, that tiles stay in their columns, that the dark tokens resolve, and that the runner can draw Hebrew at all. Geometry, not appearance — screenshot baselines wait for the Timetable design to stabilize.
  - UI end-to-end tests (`e2e/`) drive the built page in Playwright's Chromium, served by the real server on a temporary Workspace (#465). One is a student's whole first use, from an empty folder to a registered Timetable and over a restart, in both languages (#466). It leaves a picture of every screen in both languages and both color schemes, which CI keeps for a week with each pull request's run, for a person to look at and compared with nothing.
- CI runs the node tests on Node 22 and 24 and the browser and end-to-end tests in Chromium, plus a start-up smoke test on Node,
  Bun and Deno. The browser job installs a Hebrew font deliberately: a runner that draws tofu boxes still passes every
  layout assertion, so a suite that is green on one is worse than no suite.

## Build order

1. Schemas and migrations
2. Shoham Importer and Catalog import (crawler built alongside, in its own repo)
3. Timetable: manual grid, Variants, Clashes, Exams, Blocked Times; then the State File and Workspace storage
   - Built, the Tray included: Variants, Blocked Times and the Tray landed in PR #317. Exams are checked (`app/src/exams.ts`, served at `/api/timetable/:year/:semester/exams`) and drawn as the Exam Timeline (#485), and every Semester of every Academic Year is reachable from the Semester menu (PR #423, #484).
4. Requirement engine, Assignment solver, Progress
   - The engine and the solver exist in `core` (`core/src/requirements/`, PR #319): the Requirements File, Progress evaluation and the Assignment solver. The app reaches them and the Progress screen shows them since PR #330 (`app/src/progress.ts`, `web/src/progress/`).
5. Plan screen and Plan checks
6. Plan Diffs
   - Built: computed and applied in `core/src/plan/diffs.ts` (PR #353, #355), served with every Timetable answer, shown as a list under the Timetable's Courses (#484), and "mark registered" with "apply all" (`core/src/plan/registration.ts`).
7. Generator
   - Built, its first slice (#442): the search and the ranking in `core`, served at `/api/timetable/:year/:semester/candidates`, and the "Suggest a week" dialog that makes a Variant of a candidate; and one top priority the student chooses (#559). Generating across several Semesters and picking into an existing Variant are not.
8. Data repo index and "check for data updates"
   - Built (#540), with no source configured by default.
9. Hebrew translations

## Deferred

- Real Requirements Files and double-major overlap rules, until the data lands
- Desktop shortcuts and a background server without a terminal. Research recorded in [`research/distribution.md`](research/distribution.md).
- Docker image and platform installers
- A form-based Requirement editor
- Manual English name edits (an overrides file in the Workspace)
- Full exam calendar view, beyond the Exam Timeline
- Refining the dark palette: the current lesson-type hues read as too neon
- Tuning the Generator further than one top priority (#559): ordering all its keys, weights, new keys such as a latest end, and storing the choice

## Open facts

- **What does the department's plan for a Spring Cohort say?** A Spring Cohort is expected to have a Requirements File of its own, for 89103, with its own Suggested Layout, as 89101 is for a Fall one ([`research/biu-sources.md`](research/biu-sources.md), "Start tracks"; the maintainer, 2026-12-30). What 89103's plan says has not been read yet. Such a file needs no change to the app (#293): a study year begins at the Cohort's own Semester and every Semester keeps the one the layout gives, so a Spring 2027 Cohort's year-1 Spring is 2027 Spring, the student's first Semester, and its year-1 Fall is 2028 Fall, the next one (`studyPointAt` in `core/src/state/semester-order.ts`). It keeps every Offering Pattern and never puts two study points in one Semester, and progression deadlines are placed by the same rule. Year-1 Fall Courses landing after year-1 Spring ones is a cost only where a layout written for a Fall Cohort is used for a Spring one.
- **What are the dates during the Semester that some Courses list as Exams?** In the crawl of 2026-12-23 some Courses list dates during the Semester under the same Moed labels as their finals: 89-1200 in Fall 2027 has 2026-11-26, 2026-12-17 and 2027-01-07. What they are is not known. Ruled by the maintainer on 2026-12-30: for now they are treated as Exams like any other, which is what the app does (#531).

Answered on 2026-09-13 from a real crawl, in [`research/shoham-raw-shape.md`](research/shoham-raw-shape.md):

- **How Shoham shows Year-long Courses:** the Semester cell lists Fall and Spring on two lines, with no `שנתי` marker.
- **Does a Year-long Course keep the same Group in both Semesters:** yes — one row, one Group number, weekly hours repeated per Semester.
