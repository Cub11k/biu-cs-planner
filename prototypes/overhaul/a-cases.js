// Prototype A only: the cases the first version left out (#472's rulings), on top of planner.js, which B shares.
const C = (() => {
  const { ui, t, courses, edit } = P;
  const add = (n, en, he, cr, groups, sems, more) => { courses[n] = { n, en, he, cr, exams: [], groups, ...more }; sems.forEach((s) => P.offered[s].push(n)); };
  // each half carries half the credits (GLOSSARY.md, "Year-long Course")
  add("89-4990", "Final Project", "פרויקט גמר", 3, [
    { type: "B", no: "01", who: "Dr. Nir", at: { day: 4, from: 14 * 60, to: 16 * 60 } }, { type: "B", no: "02", who: "Dr. Eshel", at: { day: 0, from: 14 * 60, to: 16 * 60 } }],
  ["2027a", "2027b"], { yearLong: true, loose: ["2027-02-18", "2027-07-18"] });
  add("27-2050", "Introduction to Music", "מבוא למוזיקה", 2, [], [], {});
  courses["89-4230"].exams[0] = "2027-07-15"; // the same day as Computer Vision
  courses["89-3620"].exams.push("2027-08-27"); // a Moed C five days after its Moed B

  const programs = {
    cs: { id: "cs", en: "Computer Science, single major", he: "מדעי המחשב, חד־חוגי", file: "cs-2025.json", tracks: true, total: P.TOTAL, reqs: P.REQS },
    math: { id: "math", en: "Mathematics, double major", he: "מתמטיקה, דו־חוגי", file: "math-2025.json", total: 124, reqs: [
      { id: "mcore", en: "Mathematics core", he: "ליבת מתמטיקה", unit: "courses", need: 5, pool: ["89-1120", "89-1130", "89-1320", "89-1330", "89-1950"] },
      { id: "mprob", en: "Probability and statistics", he: "הסתברות וסטטיסטיקה", unit: "courses", need: 2, pool: ["89-2620", "89-2630"] },
      { id: "mel", en: "Mathematics electives", he: "בחירה במתמטיקה", unit: "credits", need: 10, pool: ["89-2322", "89-5656", "89-6120"] }] },
  };
  const AI = { id: "aitrack", en: "AI track", he: "מסלול בינה מלאכותית", unit: "credits", need: 15, pool: ["89-5570", "89-2511", "89-5580"] };

  P.doc.programs = [{ id: "cs", track: "" }];
  P.doc.attempts.push({ id: "music", n: "27-2050", sem: "2026b", status: "passed", grade: 90 });
  const fresh = structuredClone(P.doc);

  /** Every Course the Variant shows: its own, then the ones only the Plan puts in this Semester. */
  const tray = () => [...new Set([...P.v().courses, ...P.doc.attempts.filter((a) => a.sem === ui.sem && a.status === "planned").map((a) => a.n)])];
  const suggest = () => { const v = P.v(), own = v.courses; v.courses = tray(); try { return P.suggest(); } finally { v.courses = own; } };
  /** Each day with two Exams or more, and the Courses that sit on it. */
  const sameDay = () => { const by = {}; for (const e of P.exams()) (by[e.date] ??= []).push(e.n); return Object.entries(by).filter(([, l]) => l.length > 1); };
  const moed = (i) => t(["Moed A", "Moed B", "Moed C"], ["מועד א", "מועד ב", "מועד ג"])[i];

  /** One Program against the Attempts; planner.js has the same rule for one Program and no Track. */
  const progress = ({ id, track }) => {
    const program = programs[id];
    const rows = [...program.reqs, ...(track ? [AI] : [])].map((r) => ({ ...r, name: r[ui.lang], done: 0, planned: 0, courses: [] })), none = [];
    const pin = (n) => P.doc.pins[`${id}:${n}`];
    const counted = P.doc.attempts.filter((a) => a.status !== "failed").sort((a, b) => P.isDone(b) - P.isDone(a) || !!pin(b.n) - !!pin(a.n));
    for (const a of counted) {
      const open = rows.filter((r) => r.pool.includes(a.n));
      const row = open.find((r) => r.id === pin(a.n)) ?? open.find((r) => r.done + r.planned < r.need) ?? open[0];
      if (!row) { none.push(a); continue; }
      row[P.isDone(a) ? "done" : "planned"] += row.unit === "credits" ? courses[a.n].cr : 1;
      row.courses.push({ ...a, elsewhere: open.filter((r) => r !== row).map((r) => ({ id: r.id, name: r.name })), pinned: pin(a.n) === row.id });
    }
    for (const r of rows) {
      if (r.unit === "tick") r.done = P.doc.ticks[r.id] ? 1 : 0;
      r.left = Math.max(0, r.need - r.done - r.planned);
      r.state = r.done >= r.need ? "done" : r.left ? "missing" : "planned";
      r.could = r.pool.filter((n) => !counted.some((a) => a.n === n));
    }
    const sum = (f) => P.credits(counted.filter(f).map((a) => a.n));
    return { rows, none, total: ui.noTotal ? null : program.total, done: sum(P.isDone), planned: sum((a) => !P.isDone(a)) };
  };
  /** What a what-if would change, in words, for each Program tried that is also a real one. */
  const changes = (mine, tried) => tried.map((c) => {
    const real = mine.find((m) => m.id === c.id), title = tried.length > 1 ? `${programs[c.id][ui.lang]}: ` : "";
    if (!real) return `<p class="soft">${title}${t("not one of your programs now, so there is nothing to compare it with.", "אינה אחת התוכניות שלך כעת, ולכן אין למה להשוות.")}</p>`;
    const now = progress(real).rows, then = progress(c).rows, met = (r) => r && r.state !== "missing";
    const say = (label, rows) => (rows.length ? `<p><b style="font-weight:600">${label}</b> ${rows.map((r) => r.name).join("; ")}</p>` : "");
    return say(title + t("Would become satisfied:", "יושלמו:"), then.filter((r) => met(r) && now.some((x) => x.id === r.id && !met(x))))
      + say(title + t("Would not be met:", "לא יושלמו:"), then.filter((r) => !met(r) && (!now.some((x) => x.id === r.id) || met(now.find((x) => x.id === r.id)))))
      + say(title + t("Would no longer be required:", "לא יידרשו עוד:"), now.filter((r) => !then.some((x) => x.id === r.id)))
      || `<p class="soft">${title}${t("No requirement would change.", "אף דרישה לא תשתנה.")}</p>`;
  }).join("");

  const years = () => [2025, 2026, 2027, ...(ui.nextYear || P.doc.attempts.some((a) => a.sem.startsWith("2028")) ? [2028] : [])];
  const planWarnings = () => [
    ...P.planWarnings(),
    ...P.doc.attempts.flatMap((a) => {
      if (a.grade !== null && !["passed", "failed"].includes(a.status)) return [{ id: a.id, said: t("A grade on a course that has no result yet. Clear it, or change the status.", "ציון לקורס שעדיין אין לו תוצאה. מחקו אותו או שנו את הסטטוס.") }];
      if (a.n !== "89-7700" || a.status !== "planned") return [];
      const all = ["89-2322", "89-5656", "89-5570", "89-2511", "89-3312"].map(P.name);
      return [{ id: a.id, said: `${t("This assumes you pass", "בהנחה שתעברו את")} ${all.slice(0, 2).join(", ")}<details style="display:inline"><summary style="display:inline;padding:0;text-decoration:underline">${t(` and ${all.length - 2} more`, ` ועוד ${all.length - 2}`)}</summary>: ${all.slice(2).join(", ")}</details>.` }];
    }),
  ];
  const backups = () => [[t("Today", "היום"), ["17:20:41", "17:16:08", "16:58:30"]], [t("Yesterday", "אתמול"), ["21:04:12"]], [P.date("2026-12-14"), ["10:31:55"]]];

  const stale = () => t("The file changed since this page read it, so your click was not saved. It would still work on the file as it is now.", "הקובץ השתנה מאז שהדף קרא אותו, ולכן הלחיצה לא נשמרה. היא עדיין אפשרית בקובץ כפי שהוא עכשיו.");
  const cases = {
    normal: { en: "Everyday use", he: "שימוש רגיל" },
    exams: { en: "Seven courses, two exams on one day", he: "שבעה קורסים, שתי בחינות ביום אחד", run: () => { P.v().courses = ["89-2511", "89-3312", "89-4410", "89-4230", "89-3620", "89-3060", "89-5580", "89-3850"]; ui.view = "exams"; } },
    yearlong: { en: "A year-long course", he: "קורס שנתי", run: () => {
      for (const s of ["2027a", "2027b"]) { P.doc.tt[s].variants[0].courses.push("89-4990"); P.doc.tt[s].variants[0].picks["89-4990"] = { B: "01" }; P.doc.attempts.push({ id: "yl" + s, n: "89-4990", sem: s, status: "planned", grade: null }); }
    } },
    refused: { en: "A click that was not saved", he: "לחיצה שלא נשמרה", run: () => { ui.note = { said: stale, act: "again", label: () => t("Do it again", "לבצע שוב") }; ui.refuseForm = true; } },
    unread: { en: "Saved work cannot be read", he: "העבודה השמורה אינה קריאה", run: () => { ui.unread = true; } },
    nocatalog: { en: "No catalog for the year", he: "אין קטלוג לשנה", run: () => { ui.noCatalog = true; } },
    first: { en: "First run, an empty folder", he: "הפעלה ראשונה, תיקייה ריקה", run: () => {
      ui.setup = { ready: false, cat: false, req: false };
      Object.assign(P.doc, { attempts: [], programs: [], program: { cohort: "", track: "" } });
      for (const x of Object.values(P.doc.tt)) Object.assign(x, { cur: 0, blocked: [], variants: [{ name: "A", primary: true, courses: [], picks: {} }] });
    } },
    two: { en: "Two programs", he: "שתי תוכניות", run: () => { P.doc.programs.push({ id: "math", track: "" }); ui.screen = "progress"; } },
    nototal: { en: "A program with no credits total", he: "תוכנית ללא סך נ״ז", run: () => { ui.noTotal = true; ui.screen = "progress"; } },
    grade: { en: "A grade on a planned course", he: "ציון לקורס מתוכנן", run: () => { const a = P.doc.attempts.find((x) => x.n === "89-2511"); a.grade = 85; ui.attempt = a.id; ui.screen = "plan"; } },
  };
  const show = (k) => {
    P.load(structuredClone(fresh));
    Object.assign(ui, { case: k, screen: "timetable", sem: "2027b", view: "week", menu: "", course: "", attempt: "", toast: "", req: "", note: null, refuseForm: false, unread: false, noCatalog: false, setup: null, noTotal: false, whatIf: null, change: false, summer: {}, nextYear: false });
    cases[k].run?.();
    history.replaceState(null, "", "#" + k);
  };

  const setPrograms = (list) => { if (ui.whatIf) { ui.whatIf = list; P.draw(); } else edit(t("Changed your programs", "התוכניות שונו"), (d) => { d.programs = list; }); };
  const held = () => structuredClone(ui.whatIf ?? P.doc.programs);
  const actions = {
    // a Pick on a Course that is only being looked at brings the Course with it
    pick: (n, k, no) => { const had = P.v().picks[n]?.[k] === no; edit(had ? t("Removed a pick", "הוסרה בחירה") : t(`Picked ${P.type(k)} ${no}`, `נבחרה קבוצה ${no}`), () => {
      const p = (P.v().picks[n] ??= {});
      if (had) delete p[k]; else { p[k] = no; if (!P.v().courses.includes(n)) P.v().courses.push(n); }
    }); },
    use: (i) => { const s = suggest()[+i], own = tray(); ui.menu = ui.course = ""; edit(t("Made a variant from the suggestion", "נוצרה חלופה מההצעה"), () => {
      const picks = {}; for (const g of s.groups) (picks[g.n] ??= {})[g.type] = g.no;
      const all = P.tt().variants, name = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"].find((l) => !all.some((x) => x.name === l));
      P.tt().cur = all.push({ name, courses: own, picks }) - 1;
    }); },
    // the grade stays when the status changes, as in the app, and a Warning says so
    status: (id, s) => edit(t("Changed a status", "שונה סטטוס"), (d) => { d.attempts.find((x) => x.id === id).status = s; }),
    again: () => actions.pick("89-3312", "T", "03"),
    block: (i) => { ui.block = i === "" ? -1 : +i; ui.menu = "block"; P.draw(); },
    copyBlocked: (to) => { ui.menu = ""; edit(t(`Copied to ${P.semName(to)}`, `הועתק ל${P.semName(to)}`), (d) => { d.tt[to].blocked.push(...structuredClone(P.tt().blocked)); }); },
    summer: (y) => { ui.summer[y] = !ui.summer[y]; P.draw(); },
    nextYear: () => { ui.nextYear = true; P.draw(); },
    change: () => { ui.change = !ui.change; ui.whatIf = null; P.draw(); },
    whatIf: () => { ui.whatIf = ui.whatIf ? null : structuredClone(P.doc.programs); P.draw(); },
    adopt: () => { const list = ui.whatIf; ui.whatIf = null; setPrograms(list); },
    addProgram: () => { const l = held(); l.push({ id: Object.keys(programs).find((k) => !l.some((x) => x.id === k)), track: "" }); setPrograms(l); },
    removeProgram: (i) => { const l = held(); l.splice(+i, 1); setPrograms(l); },
    import: (what) => {
      if (ui.setup) ui.setup[what] = true; else if (what === "cat") ui.noCatalog = false;
      ui.note = { said: () => ({ ready: t("The workspace folders were created.", "תיקיות סביבת העבודה נוצרו."), cat: t("Imported. The catalog for 2026–27 now holds 22 offerings.", "יובא. בקטלוג של תשפ״ז יש עכשיו 22 היצעים."), req: t("Imported Computer Science. You can now choose it on Progress.", "יובא קובץ מדעי המחשב. אפשר לבחור אותו במסך ההתקדמות.") })[what] };
      P.draw();
    },
  };

  // what the last click said is retired by the next one, never by a timer
  document.addEventListener("click", (e) => { if (e.target.closest("[data-do]")) { ui.note = null; ui.toast = ""; } }, true);
  document.addEventListener("change", (e) => {
    const d = e.target.dataset, v = e.target.value;
    if (d.case !== undefined) { show(v); P.draw(); }
    if (d.prog) { const [i, k] = d.prog.split("|"), l = held(); l[+i] = k === "id" ? { id: v, track: "" } : { ...l[+i], track: v }; setPrograms(l); }
    if (d.cohort) edit(t("Set your start", "נקבעה ההתחלה"), (doc) => { const was = doc.program.cohort; doc.program.cohort = d.cohort === "y" ? v && v + (was[4] ?? "a") : was.slice(0, 4) + v; });
  });
  document.addEventListener("submit", (e) => {
    if (e.target.dataset.form !== "blocked") return;
    e.preventDefault();
    if (ui.refuseForm) {
      ui.refuseForm = false; // refused once, so saving again shows it land
      e.target.querySelector(".err").textContent = t("Not saved. What you typed is still here. The file changed since this page read it; save again if you still want it.", "לא נשמר. מה שהקלדת עדיין כאן. הקובץ השתנה מאז שהדף קרא אותו; שמרו שוב אם עדיין רוצים.");
      return;
    }
    const f = Object.fromEntries(new FormData(e.target)), m = (s) => { const [h, x] = s.split(":"); return h * 60 + +x; }, from = m(f.from), to = m(f.to) || 1440, label = f.label.trim(), day = +f.day;
    // past midnight is two rows; Friday night's second one falls on Saturday, which has no column here
    const rows = to > from ? [{ label, day, from, to }] : [{ label, day, from, to: 1440 }, ...(day < 5 ? [{ label, day: day + 1, from: 0, to }] : [])];
    ui.menu = "";
    edit(ui.block < 0 ? t("Added a blocked time", "נוסף זמן חסום") : t("Changed a blocked time", "שונה זמן חסום"), () => P.tt().blocked.splice(ui.block < 0 ? P.tt().blocked.length : ui.block, ui.block < 0 ? 0 : 1, ...rows));
  });
  const open = () => { const k = location.hash.slice(1); show(Object.hasOwn(cases, k) ? k : "normal"); };
  addEventListener("hashchange", () => { open(); P.draw(); });
  open();
  return { tray, suggest, sameDay, moed, programs, progress, changes, years, planWarnings, backups, cases, actions };
})();
