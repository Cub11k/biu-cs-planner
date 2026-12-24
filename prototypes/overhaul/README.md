# UI overhaul: two prototypes

**Question:** what makes the app usable? Today every action is on screen at once: the Timetable has four rows of controls above the week and the whole Catalog beside it, each Plan card is an open form, and Progress starts with setup and finished Requirements.

**Run:** open `a-default.html` or `b-skill.html` in a browser. No server; the Catalog and the student are invented. Both have Hebrew and dark under Settings.
**Cases:** the dark strip on top of A switches between cases that clicking does not reach, such as a refused save or a first run. Each has its own address, like `a-default.html#exams`. They live in `a-cases.js`; the strip is not part of the design.
**Check:** `node planner.checks.js` checks the shared rules in `planner.js`.

- **A, a work list.** Your Courses beside the week, each saying what it still needs. Opening one swaps the list for its Groups. Rare actions sit in menus.
- **B, one question at a time.** A board on top asks the next open question and the answers are buttons; every other task is asked there too, so there are no dialogs or side panes. Made with the `frontend-design` skill. Rubik is bundled under the OFL.

## Verdict

**A won.** B was rejected and stays only as the record. A's first Exams view was a short list lost in an empty pane; a calendar grid was tried and was worse. It is now one time axis with a line per Course: the days between exams run along the top, and a tight gap is a red band through every line. Its Plan drawer squeezed the columns and sat far from the course; the editor now opens at the course and nothing moves.

## Where today's controls went

| Today | A | B |
| --- | --- | --- |
| Catalog list in the sidebar | "Add a course", a search dialog | "Add a course", searched on the board |
| New, duplicate, rename, primary, registered, delete | one "…" menu by the Variant tabs | "Variant options" |
| Legend and hint line | gone; Groups say in words what they clash with | gone; the question says it |
| Clash strip | line under the week, and a tag on the Course | a question offering the Groups that fit |
| Plan Diffs pane | short list under the Courses | questions, after Clashes |
| Exam Rail | "Exams" view, a timeline of the exam period, with tight gaps counted under the week and two exams on one day in red pen | line under the week |
| Status, grade, move on every Plan card | small editor at the course clicked, plus drag | on the board for the one opened, plus drag |
| Completed / If my Plan holds switch | one bar showing both | finished is neutral, planned has a colour |
| Cohort, Programs, what-if | "Change" on Progress, opened in place; what-if is a mode of it | Settings, "What I study" |
| Workspace screen | "Files and backups" in the menu: folders, imports, and backups by day | backups under Settings |

## Rulings on #472's open questions, in A

Accepted by the author on 2026-12-24, with the Workspace screen moved out of the top navigation into the menu.

- **Two Exams on one day:** both cards in red pen, a red line through every lane, and a 0 in the row of days. On a phone each card names the other Course.
- **Refusals and re-read notices:** one strip under the controls that stays until the next click. A form keeps its error and what was typed. What cannot be read is said where it would have been.
- **Year-long Courses:** a tag on the Timetable, two cards on the Plan, and their Exams listed under the timeline.
- **Two Programs:** a credits bar each, never summed. With no total in the Requirements File there is no bar.
- **Looking is not adding:** a search row opens the Course, and its "Add" adds it. A Course only the Plan put there cannot be removed here.
- **Other Courses, while one is open,** lose their colour instead of fading, so their text stays readable.
- **Backups** are named by time only. Naming them by the edit is left out.

## Not wired up

Suggested Layout, restoring a backup, other Academic Years, and real imports. A refusal is staged by its case, not caused by an edit.
