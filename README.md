# BIU CS Planner

A local course planner for Bar-Ilan University Computer Science students: lay a degree out across
Semesters, and build the weekly Timetable for an Academic Year.

> **Status: early, and honest about it.** You can go from an empty folder to a Timetable
> marked as the one you registered with, all in the page. `0.4.0` adds a screen to search the
> Courses, an Exam Calendar, a "Suggest a week" that follows your own order of what matters and can
> look at Fall and Spring together, and a word on every Group you picked that has since moved or is
> no longer offered.
> The app does not register you at the university, and it ships no course data. Real Requirements
> Files for BIU's Programs are not published yet.
> See [the open issues](https://github.com/Cub11k/biu-cs-planner/issues) for what is next.

## What it is for

- **The Timetable** is the main reason the app exists: pick a Group per Lesson Type and see
  Clashes as you build the week. It needs only a Catalog, with no Plan and no Requirements
  File. Each Semester holds named Variants in tabs, Blocked Times and a Tray, and an Exam
  Timeline and an Exam Calendar that show the exam period with Exam Clashes and dates that are
  too close together.
  "Suggest a week" lists the combinations of Groups for the Courses in the Tray in which no two
  Meetings overlap, best first, and makes a new Variant of the one you choose. One that meets in
  a Blocked Time is ranked lower, not left out. You arrange what matters most, and it can also
  keep the Groups you picked and fill in the rest, or suggest Fall and Spring together.
  After you import a newer Catalog, a Group you picked that meets at other times or is no longer
  offered is marked, and your week stays as you picked it until you use the new times.
- **The Plan** lays Attempts out across Semesters, with Warnings on the cards. **Progress**
  evaluates them against a Program's Requirements, with Pinning. The Timetable shows where a
  Variant and the Plan disagree.
- **The Overview** shows a Semester's week and Exam Timeline, the Plan and Progress on one
  screen, to look at and not to edit.
- **Courses** searches a Semester of a Catalog by name, number, department, Lesson Type, day and
  time. A Course's page has its Groups and Exams, and what your Programs' Requirements Files say
  of it: its Prerequisites and the Requirements it can count toward.
- **Files and backups**, in the menu, creates the folders it needs, imports a crawl of Shoham,
  a finished Catalog or a Requirements File, and lists backups to restore from. "Check for data updates" gets new
  ones from a data source, if you start the app with one. Edits can be undone and redone.
  Under "Settings" there you choose how far apart exams should be and how many credits a semester
  may hold, which undo leaves alone.
- It runs **locally and offline**. Personal data lives in real files in a folder you own; the
  browser is only the screen. It goes to the network only when you press "Check for data updates"
  or choose a file it listed. The planner is used mostly around registration windows.
- **Hebrew and English**, right-to-left supported from the first component.

The vocabulary above is precise, and [`GLOSSARY.md`](GLOSSARY.md) defines every term in it.

## Running it

One command starts it:

```sh
npx biu-cs-planner            # in the folder you keep your planning files in
```

It serves `http://localhost:8900`, prints that URL with your launch token in the fragment,
and opens a browser.

| Option | Does |
| --- | --- |
| `--workspace <path>` | the Workspace folder to use (default: the current directory) |
| `--no-open` | print the URL but open no browser |
| `--host <address>` | the address to bind; loopback only, because serving further out needs a password and there is none yet ([ADR-0004](docs/adr/0004-localhost-auth-bearer-token.md)) |
| `--data-index <url>` | where "Check for data updates" looks: the `https:` address of a data source's `index.json`. There is no default, and nothing is fetched until you press that button |
| `--debug` | for finding a problem: print to the terminal why the Workspace could not read or write something, file paths included; never the launch token |
| `--help` | the same list, and the `rotate-token` command below |

If port 8900 is taken it uses the next free one and says so. Stop it with Ctrl-C.

## If somebody else has seen your launch token

The launch token is what stops anything else on your machine from reading your plan, and the
URL printed above carries it — so it is in your terminal scrollback, in your browser history,
and in any screenshot or pasted bug report that included either. If that has happened:

```sh
biu-cs-planner rotate-token
```

That writes a new token and prints where it went. **A server already running keeps the old
token until it is restarted** — it read the token once when it started and goes on accepting it
until it exits — so stop the app with Ctrl-C if it is still running: the rotation only takes
effect when you restart. That is deliberate rather than an oversight; the reasoning is at the
top of [`server/src/token.ts`](server/src/token.ts).

After that the old token is refused, and so is everything holding it: every bookmark you
saved, and every tab still open on the planner. A tab that was already loaded notices within a
couple of seconds, without being touched: it tells you its launch token was refused and to
start the app from a terminal, and your picks leave the week, because the page cannot read them
any more. They are safe on disk; the page simply cannot see them, and it says so rather than
showing an empty week.

Start the app again and open the address it prints. If it lands on port 8900 again, the tab you
left open starts working on its own and its screen catches up by itself, because both tabs
share the one stored token. If port 8900 was taken and the app moved, the old tab is on a
different address, will only ever say the app is unreachable, and is worth closing.

The token is one file, in your user config directory and never in your Workspace, because a
Workspace gets synced and committed:

| Where | Path |
| --- | --- |
| Linux, and anywhere `XDG_CONFIG_HOME` is set and `%APPDATA%` is not | `$XDG_CONFIG_HOME/biu-cs-planner/token`, or `~/.config/biu-cs-planner/token` |
| macOS | `~/.config/biu-cs-planner/token` |
| Windows | `%APPDATA%\biu-cs-planner\token` — `%APPDATA%` comes first here and is all but always set; on the rare Windows without it, the first row applies |

Deleting that file does the same thing as the command, restart and all: the next launch finds
no token and writes a fresh one, and a server already running keeps the old one until then. The
command is only the way to do it without going near a dotfile.

Rotating is a terminal command and not a button in the page on purpose. A page that had your
leaked token could otherwise use it to replace itself, and lock you out of your own planner.

## Your files, and removing it

Everything it keeps for *you* is in the folder you started it in, in plain JSON — the launch
token above is the app's own and lives elsewhere:

| Path | Holds |
| --- | --- |
| `catalogs/<year>.json` | a Catalog you imported, one file per Academic Year |
| `requirements/` | the Requirements Files you imported |
| `me.state.json` | your work: your Plan, Timetables, Pins and settings. One State File, and `me` is the only name it uses so far |
| `.backups/` | a copy of your State File as it stood before each save: the last 20, plus one a day for 30 days |

Every save but the first copies the file it is replacing into `.backups/` before overwriting
it, so there is always something to go back to, and the oldest copies are cleared out on the
rule in that table. "Files and backups", in the menu, lists them with a Restore button on each,
and Undo takes a restore back, unless the file it replaced could not be read. They are ordinary
JSON files named after the moment they were taken, so you can open one in any editor too.

Those files are the whole of your data, and they are yours: removing the app never touches
them, and deleting them never breaks the app.

To remove the app itself, there is nothing to uninstall if you ran it with `npx` — it leaves
only npm's download cache, which `npm cache clean --force` clears. If you installed it with
`npm install -g biu-cs-planner`, then `npm uninstall -g biu-cs-planner`.

## Development

Node **22 or newer** (developed on Node 24; `@types/node` tracks the 22 floor on purpose).

```sh
npm install
npm run install:browsers  # Chromium for the browser tests; `playwright` downloads no browser on install, so this is how you get one
npm test            # Vitest: core + app + server + web, the Timetable's layout in Chromium, and the built app end to end
npm run test:node   # the same without the browser and end-to-end projects, if you skipped the line above
npm run typecheck
npm run dev:server  # API on http://127.0.0.1:8900
npm run dev:web     # Vite dev server, proxying /api to the above
npm run build
```

Four npm workspaces, and the boundary between them is the point:

| Workspace | Holds |
| --- | --- |
| `core` | pure domain: Requirement engine, Assignment solver, Clashes, Exams. No I/O. |
| `app` | use cases, plus the Workspace port for reading and writing files |
| `server` | Hono HTTP API over `app`, filesystem Workspace adapter, CLI entry point |
| `web` | thin React UI, reaching the API only through its typed client |

`web` never imports `core` or `app`; it knows the API contract and nothing else. The API exposes
domain operations, never file paths.

`npm run build` bundles the server into `dist/cli.js` with esbuild, builds the UI with Vite
and copies it next to the bundle as `dist/ui/`. Those two are the whole published package:
it declares no runtime dependencies, so an install pulls one package and nothing else.

A release is a tag on `master`, which is what triggers CI to test, build, check the packed
tarball and publish it to npm with provenance. Nothing is published from a laptop.

## No course data here

This repo ships no BIU data and never will. Crawling the Shoham catalog lives in a separate
crawler repo, and published Catalogs and Requirements Files live in a separate data repo — see
[ADR-0005](docs/adr/0005-crawler-separate-repo-near-raw-output.md) and
[ADR-0006](docs/adr/0006-data-repo-separate-from-code.md). You import your own files, or crawl
your own.

Whoever publishes such files makes their index with `npm run data-index -- <folder>`. It reads the
folder's `catalogs/*.json` and `requirements/*.json` as the app would, and writes `index.json`
beside them, or says which file the app could not import and writes nothing. Served over `https:`,
that index is what `--data-index` takes.

## Documentation

- [`GLOSSARY.md`](GLOSSARY.md) — the domain glossary; the words the code uses
- [`docs/design.md`](docs/design.md) — the agreed design, build order, deferred items, open facts
- [`docs/adr/`](docs/adr/) — why the hard-to-reverse decisions went the way they did
- [`docs/research/`](docs/research/) — findings on BIU's data sources and on distribution
- [`prototypes/`](prototypes/) — throwaway code that settled the Timetable screen

## License

[MIT](LICENSE).
