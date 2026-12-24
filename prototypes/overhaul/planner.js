// Throwaway: the invented data and the planning rules both overhaul prototypes share, so they differ only in design.
const P = (() => {
  const LECT = { "Dr. Arbel": "ד״ר ארבל", "Prof. Shaked": "פרופ׳ שקד", "Dr. Nir": "ד״ר ניר", "Prof. Oren": "פרופ׳ אורן", "Y. Tal": "י׳ טל", "M. Gefen": "מ׳ גפן", "R. Barak": "ר׳ ברק", "Dr. Eshel": "ד״ר אשל" };
  // number | English | Hebrew | credits | exams (Moed A, Moed B) | groups
  const RAW = {
    "2027b": `
89-2511|Machine Learning|למידת מכונה|5|2027-07-04,2027-08-08|L01 Dr. Arbel Mon 16-19;L02 Prof. Shaked Thu 9-12;T01 Y. Tal Mon 12-14;T02 M. Gefen Tue 10-12;T03 R. Barak Thu 14-16
89-3312|Parallel Programming|תכנות מקבילי|5|2027-07-07,2027-08-11|L01 Dr. Nir Mon 9-12;L02 Prof. Oren Wed 9-12;T01 Y. Tal Mon 12-14;T02 M. Gefen Wed 12-14;T03 R. Barak Tue 14-16
89-4410|Computer Vision|ראייה ממוחשבת|4|2027-07-15,2027-08-19|L01 Prof. Shaked Tue 9-12;L02 Dr. Eshel Thu 9-12;T01 Y. Tal Tue 12-13;T02 M. Gefen Thu 12-13
89-3850|Project Lab|מעבדת פרויקט|4||B01 Dr. Nir Tue 16-18;B02 Dr. Eshel Wed 16-18
89-3620|Information Security|אבטחת מידע|4|2027-07-19,2027-08-22|L01 Dr. Eshel Sun 10-13;L02 Dr. Nir Tue 13-16;T01 R. Barak Sun 14-15;T02 Y. Tal Wed 10-11
89-5580|Natural Language Processing|עיבוד שפה טבעית|5|2027-07-25,2027-08-26|L01 Dr. Arbel Wed 10-13;T01 M. Gefen Wed 13-15;T02 R. Barak Sun 16-18
89-4230|Compilers|קומפילציה|5|2027-07-11,2027-08-15|L01 Prof. Oren Sun 9-12;T01 Y. Tal Sun 12-14;T02 M. Gefen Thu 16-18
89-3060|Functional Programming|תכנות פונקציונלי|3|2027-07-21,2027-08-24|L01 Prof. Oren Thu 13-16
89-6120|Computational Geometry|גיאומטריה חישובית|4|2027-07-28,2027-08-29|L01 Prof. Shaked Mon 13-16;T01 R. Barak Mon 16-17
89-7700|Seminar: Distributed Systems|סמינריון: מערכות מבוזרות|2||S01 Dr. Nir Sun 16-18
89-7810|Seminar: Learning Theory|סמינריון: תורת הלמידה|2||S01 Dr. Arbel Thu 16-18
89-3930|Ethics in Computing (online)|אתיקה במחשוב (מקוון)|2|2027-07-13,2027-08-17|L01 Dr. Eshel
27-4100|History of Science|תולדות המדע|2|2027-07-22,2027-08-25|L01 Prof. Oren Tue 18-20`,
    "2027a": `
89-2322|Advanced Algorithms|אלגוריתמים מתקדמים|4|2027-02-07,2027-03-10|L01 Prof. Shaked Sun 10-13;T01 Y. Tal Sun 13-14
89-5656|Applied Cryptography|קריפטוגרפיה שימושית|5|2027-02-14,2027-03-16|L01 Dr. Eshel Tue 10-13;T01 M. Gefen Tue 14-16;T02 R. Barak Thu 10-12
89-5570|Artificial Intelligence|בינה מלאכותית|5|2027-02-22,2027-03-22|L01 Dr. Arbel Mon 9-12;T01 R. Barak Mon 14-16
27-3300|Logic and Argument|לוגיקה וטיעון|2|2027-02-28,2027-03-25|L01 Prof. Oren Wed 16-18`,
    "2027c": "",
    // earlier years: the Plan and Progress need only the name and the credits
    past: `
89-1100|Intro to Computer Science|מבוא למדעי המחשב|5
89-1120|Linear Algebra I|אלגברה לינארית 1|5
89-1320|Calculus I|חשבון אינפיניטסימלי 1|6
89-1950|Discrete Mathematics|מתמטיקה בדידה|5
89-1111|Object-Oriented Programming|תכנות מונחה עצמים|5
89-1130|Linear Algebra II|אלגברה לינארית 2|5
89-1330|Calculus II|חשבון אינפיניטסימלי 2|6
89-1200|Data Structures|מבני נתונים|5
89-2300|Computer Architecture|ארכיטקטורת מחשבים|5
89-2310|Operating Systems|מערכות הפעלה|5
89-2200|Algorithms I|אלגוריתמים 1|5
89-2620|Probability|הסתברות|5
89-2226|Computability and Complexity|חישוביות וסיבוכיות|5
89-2630|Statistical Methods|שיטות סטטיסטיות|3
89-3210|Systems Programming|תכנות מערכות|5
89-2810|Databases|בסיסי נתונים|4
27-1010|Academic English|אנגלית אקדמית|2`,
  };
  const DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri"], courses = {}, offered = {};
  for (const [sem, text] of Object.entries(RAW)) {
    offered[sem] = [];
    for (const line of text.trim().split("\n").filter(Boolean)) {
      const [n, en, he, cr, exams = "", groups = ""] = line.split("|");
      courses[n] = {
        n, en, he, cr: +cr, sem, exams: exams ? exams.split(",") : [],
        groups: groups.split(";").filter(Boolean).map((g) => {
          const [, type, no, who, day, from, to] = g.match(/^(\w)(\d+) (.+?)(?: (\w{3}) (\d+)-(\d+))?$/);
          return { type, no, who, at: day ? { day: DAY.indexOf(day), from: from * 60, to: to * 60 } : null };
        }).sort((a, b) => "LTBS".indexOf(a.type) - "LTBS".indexOf(b.type) || (a.at?.day ?? 9) - (b.at?.day ?? 9) || (a.at?.from ?? 0) - (b.at?.from ?? 0)),
      };
      offered[sem].push(n);
    }
  }

  const A = (sem, list) => list.trim().split(/\s+/).map((x, i) => {
    const [n, r] = x.split(":");
    return { id: sem + i, n, sem, status: { P: "planned", R: "registered", X: "exempt", F: "failed" }[r] ?? "passed", grade: /^\d/.test(r) ? +r : null };
  });
  let doc = {
    attempts: [
      ...A("2025a", "89-1100:97 89-1120:88 89-1320:91 89-1950:84"), ...A("2025b", "89-1111:93 89-1130:90 89-1330:79 89-1200:95"),
      ...A("2026a", "89-2300:X 89-2310:86 89-2200:92 89-2620:81"), ...A("2026b", "89-2226:89 89-2630:94 89-3210:96 89-2810:87 27-1010:X"),
      ...A("2027a", "89-2322:R 89-5656:R 89-5570:R"), ...A("2027b", "89-2511:P 89-3312:P 89-3850:P 89-7700:P"),
    ],
    pins: {}, ticks: {}, program: { cohort: "2025a", track: "" },
    tt: {
      "2027a": { cur: 0, blocked: [], variants: [{ name: "A", primary: true, registered: true, courses: ["89-2322", "89-5656", "89-5570"], picks: { "89-2322": { L: "01", T: "01" }, "89-5656": { L: "01", T: "02" }, "89-5570": { L: "01", T: "01" } } }] },
      "2027b": {
        cur: 0, blocked: [{ label: { en: "Work", he: "עבודה" }, day: 3, from: 14 * 60, to: 20 * 60 }],
        variants: [
          { name: "A", primary: true, courses: ["89-2511", "89-3312", "89-4410", "89-3850"], picks: { "89-2511": { L: "01", T: "02" }, "89-3312": { L: "01" }, "89-4410": { L: "01", T: "01" }, "89-3850": { B: "01" } } },
          { name: "B", courses: ["89-2511", "89-3312", "89-3850"], picks: { "89-2511": { L: "02", T: "03" }, "89-3312": { L: "01", T: "01" }, "89-3850": { B: "01" } } },
        ],
      },
      "2027c": { cur: 0, blocked: [], variants: [{ name: "A", primary: true, courses: [], picks: {} }] },
    },
  };

  const ui = { lang: "en", theme: "", screen: "timetable", sem: "2027b", menu: "", q: "" };
  const undo = [], redo = [];
  const t = (en, he) => (ui.lang === "he" ? he : en);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const name = (n) => (courses[n] ? courses[n][ui.lang] : n);
  const who = (w) => (ui.lang === "he" ? LECT[w] ?? w : w);
  const label = (b) => (typeof b.label === "string" ? b.label : b.label[ui.lang]) || t("Blocked", "חסום");
  const clock = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  // digits read left to right, so a range is isolated inside Hebrew text
  const range = (a) => `<bdi dir="ltr">${clock(a.from)}–${clock(a.to)}</bdi>`;
  const day = (d) => t(["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday"], ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי"])[d];
  const dayShort = (d) => t(DAY[d], ["א׳", "ב׳", "ג׳", "ד׳", "ה׳", "ו׳"][d]);
  const when = (a) => (a ? `${dayShort(a.day)} ${range(a)}` : t("No fixed time", "ללא שעה קבועה"));
  const type = (k) => ({ L: t("Lecture", "הרצאה"), T: t("Tirgul", "תרגיל"), B: t("Lab", "מעבדה"), S: t("Seminar", "סמינריון") })[k];
  const year = (y) => t(`${y - 1}–${String(y).slice(2)}`, { 2025: "תשפ״ה", 2026: "תשפ״ו", 2027: "תשפ״ז", 2028: "תשפ״ח" }[y]);
  const semOnly = (s) => ({ a: t("Semester A", "סמסטר א"), b: t("Semester B", "סמסטר ב"), c: t("Summer", "קיץ") })[s[4]];
  const semName = (s) => `${semOnly(s)}, ${year(+s.slice(0, 4))}`;
  const date = (iso) => new Date(iso + "T12:00").toLocaleDateString(t("en-GB", "he-IL"), { weekday: "short", day: "numeric", month: "short" });
  const status = (s) => ({ planned: t("Planned", "מתוכנן"), registered: t("Registered", "רשום"), passed: t("Passed", "עבר"), failed: t("Failed", "נכשל"), exempt: t("Exempt", "פטור"), credited: t("Credited", "זיכוי") })[s];

  const tt = () => doc.tt[ui.sem], v = () => tt().variants[tt().cur];
  const types = (n) => [...new Set(courses[n].groups.map((g) => g.type))];
  const missing = (n, vv = v()) => types(n).filter((k) => !vv.picks[n]?.[k]);
  const group = (n, k, no) => courses[n].groups.find((g) => g.type === k && g.no === no);
  const overlap = (a, b) => a && b && a.day === b.day && a.from < b.to && b.from < a.to;
  const picked = (vv = v()) => vv.courses.flatMap((n) => Object.entries(vv.picks[n] ?? {}).map(([k, no]) => ({ n, type: k, no, who: group(n, k, no).who, at: group(n, k, no).at })));
  /** What a Group would Clash with, leaving out the Pick it would replace. */
  const hits = (n, k, at, vv = v()) => [
    ...picked(vv).filter((p) => !(p.n === n && p.type === k) && overlap(p.at, at)).map((p) => ({ n: p.n, type: p.type, said: `${name(p.n)}, ${type(p.type)}` })),
    ...tt().blocked.filter((b) => overlap(b, at)).map((b) => ({ said: label(b), blocked: true })),
  ];
  const clashes = (vv = v()) => {
    const seen = new Set(), out = [];
    for (const p of picked(vv)) for (const h of hits(p.n, p.type, p.at, vv)) {
      const key = [p.n + p.type, h.blocked ? h.said : h.n + h.type].sort().join();
      if (!seen.has(key)) { seen.add(key); out.push({ n: p.n, type: p.type, with: h.said, other: h.n }); }
    }
    return out;
  };
  const credits = (list) => list.reduce((s, n) => s + (courses[n]?.cr ?? 0), 0);
  const TIGHT = 4;
  const exams = (vv = v()) => {
    const list = vv.courses.flatMap((n) => courses[n].exams.map((d, i) => ({ n, date: d, moed: i }))).sort((a, b) => a.date.localeCompare(b.date));
    return list.map((e, i) => {
      const gap = i ? Math.round((new Date(e.date) - new Date(list[i - 1].date)) / 864e5) : null;
      return { ...e, gap, tight: gap !== null && gap < TIGHT };
    });
  };
  const moed = (i) => t(["Moed A", "Moed B"], ["מועד א", "מועד ב"])[i];

  /** Clash-free combinations of the Variant's Courses, ranked as GLOSSARY.md, "Generator" says. */
  const suggest = () => {
    const slots = v().courses.flatMap((n) => types(n).map((k) => courses[n].groups.filter((g) => g.type === k).map((g) => ({ ...g, n }))));
    let combos = slots.length ? [[]] : [];
    for (const s of slots) combos = combos.flatMap((c) => s.filter((g) => !c.some((x) => overlap(x.at, g.at))).map((g) => [...c, g]));
    return combos.map((c) => {
      const timed = c.filter((g) => g.at), days = [0, 1, 2, 3, 4, 5].map((d) => timed.filter((g) => g.at.day === d).sort((a, b) => a.at.from - b.at.from));
      return {
        groups: c, free: days.filter((d) => !d.length).length,
        blocked: timed.reduce((s, g) => s + tt().blocked.filter((b) => overlap(b, g.at)).reduce((x, b) => x + Math.min(b.to, g.at.to) - Math.max(b.from, g.at.from), 0), 0),
        gaps: days.reduce((s, d) => s + d.slice(1).reduce((x, g, i) => x + g.at.from - d[i].at.to, 0), 0),
        start: Math.min(...timed.map((g) => g.at.from)),
      };
    }).sort((a, b) => a.blocked - b.blocked || b.free - a.free || a.gaps - b.gaps || b.start - a.start).slice(0, 5);
  };

  const diffs = () => {
    const planned = doc.attempts.filter((a) => a.sem === ui.sem && a.status === "planned").map((a) => a.n);
    const inPlan = new Set(doc.attempts.filter((a) => a.sem === ui.sem).map((a) => a.n));
    return [
      ...v().courses.filter((n) => !inPlan.has(n)).map((n) => ({ kind: "add", n })),
      ...planned.filter((n) => !v().courses.includes(n)).map((n) => ({ kind: "drop", n })),
    ];
  };
  const applyDiff = (d, { kind, n }) => {
    if (kind === "add") d.attempts.push({ id: ui.sem + n + Date.now(), n, sem: ui.sem, status: "planned", grade: null });
    else d.attempts = d.attempts.filter((a) => !(a.n === n && a.sem === ui.sem && a.status === "planned"));
  };

  const REQS = [
    { id: "y1", en: "Compulsory, year 1", he: "חובה, שנה א", unit: "courses", need: 8, pool: ["89-1100", "89-1120", "89-1320", "89-1950", "89-1111", "89-1130", "89-1330", "89-1200"] },
    { id: "y2", en: "Compulsory, year 2", he: "חובה, שנה ב", unit: "courses", need: 8, pool: ["89-2300", "89-2310", "89-2200", "89-2620", "89-2226", "89-2630", "89-3210", "89-2810"] },
    { id: "sys", en: "Systems cluster", he: "אשכול מערכות", unit: "credits", need: 12, pool: ["89-3312", "89-3620", "89-4230", "89-3060", "89-5656"] },
    { id: "ai", en: "Learning and algorithms cluster", he: "אשכול למידה ואלגוריתמים", unit: "credits", need: 14, pool: ["89-2511", "89-4410", "89-5580", "89-5570", "89-2322", "89-6120", "89-5656"] },
    { id: "proj", en: "Project", he: "פרויקט", unit: "courses", need: 1, pool: ["89-3850"] },
    { id: "sem", en: "Two seminars", he: "שני סמינריונים", unit: "courses", need: 2, pool: ["89-7700", "89-7810"] },
    { id: "gen", en: "General studies", he: "לימודים כלליים", unit: "credits", need: 6, pool: ["27-4100", "27-3300", "27-1010", "89-3930"] },
    { id: "heb", en: "Hebrew expression exemption", he: "פטור מהבעה עברית", unit: "tick", need: 1, pool: [] },
  ];
  const TOTAL = 119;
  const isDone = (a) => ["passed", "exempt", "credited"].includes(a.status);
  /** Each counted Course goes to its Pin, or else to the first Requirement that still has room. */
  const progress = () => {
    const rows = REQS.map((r) => ({ ...r, name: r[ui.lang], done: 0, planned: 0, courses: [] }));
    const counted = doc.attempts.filter((a) => a.status !== "failed" && a.status !== "removed").sort((a, b) => isDone(b) - isDone(a) || !!doc.pins[b.n] - !!doc.pins[a.n]);
    for (const a of counted) {
      const open = rows.filter((r) => r.pool.includes(a.n));
      const row = open.find((r) => r.id === doc.pins[a.n]) ?? open.find((r) => r.done + r.planned < r.need) ?? open[0];
      if (!row) continue;
      row[isDone(a) ? "done" : "planned"] += row.unit === "credits" ? courses[a.n].cr : 1;
      row.courses.push({ ...a, elsewhere: open.filter((r) => r !== row).map((r) => ({ id: r.id, name: r.name })), pinned: doc.pins[a.n] === row.id });
    }
    for (const r of rows) {
      if (r.unit === "tick") r.done = doc.ticks[r.id] ? 1 : 0;
      r.left = Math.max(0, r.need - r.done - r.planned);
      r.state = r.done >= r.need ? "done" : r.left ? "missing" : "planned";
      r.could = r.pool.filter((n) => !counted.some((a) => a.n === n));
    }
    const sum = (f) => credits(counted.filter(f).map((a) => a.n));
    return { rows, total: TOTAL, done: sum(isDone), planned: sum((a) => !isDone(a)) };
  };
  const planWarnings = () => doc.attempts.flatMap((a) => (a.status === "planned" && a.n === "89-3850" ? [{ id: a.id, said: t("Needs a supervisor's approval before you register.", "דורש אישור מנחה לפני הרישום.") }] : []));

  const edit = (said, fn) => {
    undo.push({ said, doc: structuredClone(doc) }); redo.length = 0; fn(doc); ui.toast = said; draw();
  };
  const step = (from, to, verb) => { const s = from.pop(); if (!s) return; to.push({ said: s.said, doc: doc }); doc = s.doc; ui.toast = `${verb}: ${s.said}`; draw(); };
  const letter = () => "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("").find((l) => !tt().variants.some((x) => x.name === l)) ?? "Z2";

  /** What a click does, shared by both prototypes; each page adds its own. The argument is data-arg split on "|". */
  const actions = {
    screen: (s) => { ui.screen = s; ui.menu = ""; ui.course = ""; draw(); },
    menu: (m) => { ui.menu = ui.menu === m ? "" : m; ui.q = ""; draw(); },
    close: () => { ui.menu = ""; draw(); },
    lang: (l) => { ui.lang = l; draw(); },
    theme: (x) => { ui.theme = x; draw(); },
    sem: (s) => { ui.sem = s; ui.menu = ""; ui.course = ""; draw(); },
    course: (n) => { ui.course = ui.course === n ? "" : n; ui.menu = ""; draw(); },
    undo: () => step(undo, redo, t("Undid", "בוטל")),
    redo: () => step(redo, undo, t("Redid", "בוצע מחדש")),
    pick: (n, k, no) => edit(v().picks[n]?.[k] === no ? t("Removed a pick", "הוסרה בחירה") : t(`Picked ${type(k)} ${no}`, `נבחרה קבוצה ${no}`), () => {
      const p = (v().picks[n] ??= {});
      if (p[k] === no) delete p[k]; else p[k] = no;
    }),
    add: (n) => { ui.course = n; ui.menu = ""; edit(t(`Added ${courses[n].en}`, `נוסף: ${courses[n].he}`), () => {
      if (v().courses.includes(n)) return;
      v().courses.push(n);
      // a Lesson Type with one Group is no choice, so it is picked
      v().picks[n] = Object.fromEntries(types(n).filter((k) => courses[n].groups.filter((g) => g.type === k).length === 1).map((k) => [k, courses[n].groups.find((g) => g.type === k).no]));
    }); },
    drop: (n) => { ui.course = ""; edit(t(`Removed ${courses[n].en}`, `הוסר: ${courses[n].he}`), () => { v().courses = v().courses.filter((x) => x !== n); delete v().picks[n]; }); },
    variant: (i) => { tt().cur = +i; ui.menu = ""; ui.course = ""; draw(); },
    newVariant: () => { ui.menu = ""; edit(t("New variant", "חלופה חדשה"), () => { tt().cur = tt().variants.push({ name: letter(), courses: [...v().courses], picks: {} }) - 1; }); },
    copyVariant: () => { ui.menu = ""; edit(t("Duplicated the variant", "החלופה שוכפלה"), () => { tt().cur = tt().variants.push({ ...structuredClone(v()), name: letter(), primary: false, registered: false }) - 1; }); },
    primary: () => { ui.menu = ""; edit(t("Made primary", "נקבעה כראשית"), () => tt().variants.forEach((x) => (x.primary = x === v()))); },
    register: () => { ui.menu = ""; edit(t("Marked registered and updated your Plan", "סומנה כרשומה והתוכנית עודכנה"), (d) => {
      diffs().forEach((x) => applyDiff(d, x));
      tt().variants.forEach((x) => (x.primary = x.registered = x === v()));
      d.attempts.forEach((a) => { if (a.sem === ui.sem && a.status === "planned" && v().courses.includes(a.n)) a.status = "registered"; });
    }); },
    unregister: () => { ui.menu = ""; edit(t("Unmarked registered", "בוטל סימון הרישום"), () => { v().registered = false; }); },
    deleteVariant: () => { ui.menu = ""; if (tt().variants.length > 1) edit(t("Deleted the variant", "החלופה נמחקה"), () => { const [gone] = tt().variants.splice(tt().cur, 1); tt().cur = 0; if (gone.primary) v().primary = true; }); },
    use: (i) => { const s = suggest()[+i]; ui.menu = ""; ui.course = ""; edit(t("Made a variant from the suggestion", "נוצרה חלופה מההצעה"), () => {
      const picks = {}; for (const g of s.groups) (picks[g.n] ??= {})[g.type] = g.no;
      tt().cur = tt().variants.push({ name: letter(), courses: [...v().courses], picks }) - 1;
    }); },
    diff: (kind, n) => edit(t("Updated your Plan", "התוכנית עודכנה"), (d) => applyDiff(d, { kind, n })),
    unblock: (i) => edit(t("Removed a blocked time", "הוסר זמן חסום"), () => tt().blocked.splice(+i, 1)),
    attempt: (id) => { ui.attempt = ui.attempt === id ? "" : id; ui.menu = ""; draw(); },
    status: (id, s) => edit(t("Changed a status", "שונה סטטוס"), (d) => { const a = d.attempts.find((x) => x.id === id); a.status = s; if (!["passed", "failed"].includes(s)) a.grade = null; }),
    retake: (id) => edit(t("Added a retake", "נוספה חזרה על קורס"), (d) => { const a = d.attempts.find((x) => x.id === id), next = `r${Date.now()}`; d.attempts.push({ ...a, id: next, sem: "2027b", status: "planned", grade: null }); ui.attempt = next; }),
    unplan: (id) => { ui.attempt = ""; edit(t("Removed from your Plan", "הוסר מהתוכנית"), (d) => { d.attempts = d.attempts.filter((a) => a.id !== id); }); },
    planAdd: (n, sem) => { ui.menu = ""; edit(t(`Planned ${courses[n].en}`, `תוכנן: ${courses[n].he}`), (d) => d.attempts.push({ id: n + Date.now(), n, sem, status: "planned", grade: null })); },
    tick: (id) => edit(t("Ticked a requirement", "סומנה דרישה"), (d) => { d.ticks[id] = !d.ticks[id]; }),
    pin: (n, id) => edit(id ? t("Pinned a course", "קורס נעוץ") : t("Unpinned a course", "בוטלה נעיצה"), (d) => { if (id) d.pins[n] = id; else delete d.pins[n]; }),
    later: () => { ui.toast = t("Not wired up in this prototype", "לא פעיל באב־הטיפוס"); ui.menu = ""; draw(); },
  };
  const moveAttempt = (id, sem) => { if (doc.attempts.find((a) => a.id === id)?.sem !== sem) edit(t(`Moved to ${semName(sem)}`, `הועבר ל${semName(sem)}`), (d) => { d.attempts.find((a) => a.id === id).sem = sem; }); };
  const setGrade = (id, text) => edit(t("Set a grade", "נקבע ציון"), (d) => {
    const a = d.attempts.find((x) => x.id === id), g = text.trim() === "" ? null : Math.min(100, Math.max(0, parseInt(text, 10)));
    a.grade = Number.isNaN(g) ? a.grade : g; if (a.grade !== null) a.status = a.grade >= 60 ? "passed" : "failed";
  });
  const addBlocked = (f) => { ui.menu = ""; edit(t("Added a blocked time", "נוסף זמן חסום"), () => {
    const m = (s) => { const [h, x] = s.split(":"); return h * 60 + +x; };
    if (m(f.to) > m(f.from)) tt().blocked.push({ label: f.label.trim(), day: +f.day, from: m(f.from), to: m(f.to) });
  }); };

  let render = () => "", timer;
  /** Redraws the page and puts the focus and the caret back where they were. */
  const draw = () => {
    const root = document.getElementById("app"), was = document.activeElement?.dataset?.key, caret = document.activeElement?.selectionStart;
    const scrolls = [...root.querySelectorAll("[data-scroll]")].map((e) => [e.dataset.scroll, e.scrollTop, e.scrollLeft]);
    document.documentElement.lang = ui.lang; document.documentElement.dir = t("ltr", "rtl");
    if (ui.theme) document.documentElement.dataset.theme = ui.theme; else delete document.documentElement.dataset.theme;
    root.innerHTML = render();
    for (const [k, y, x] of scrolls) root.querySelector(`[data-scroll="${k}"]`)?.scrollTo(x, y);
    const next = root.querySelector("[data-autofocus]") ?? (was && (root.querySelector(`[data-key="${CSS.escape(was)}"]`) ?? root.querySelector("[data-fallback]")));
    if (next) { next.focus({ preventScroll: true }); if (caret != null && next.setSelectionRange && next.type !== "number") next.setSelectionRange(next.value.length, next.value.length); }
    clearTimeout(timer);
    if (ui.toast) { timer = setTimeout(() => { ui.toast = ""; draw(); }, 4000); }
  };
  const start = (fn, more = {}) => {
    render = fn; Object.assign(actions, more);
    document.addEventListener("click", (e) => {
      const b = e.target.closest("[data-do]");
      if (b) actions[b.dataset.do](...(b.dataset.arg ?? "").split("|"));
      else if (ui.menu && !e.target.closest("[data-menu]")) actions.close();
    });
    document.addEventListener("input", (e) => { if (e.target.dataset.q !== undefined) { ui.q = e.target.value; draw(); } });
    document.addEventListener("change", (e) => {
      const { move, grade, pinof, rename } = e.target.dataset;
      if (move) moveAttempt(move, e.target.value);
      if (grade) setGrade(grade, e.target.value);
      if (pinof) actions.pin(pinof, e.target.value);
      if (rename !== undefined && e.target.value.trim()) { const to = e.target.value.trim(); ui.menu = ""; edit(t("Renamed", "השם שונה"), () => { v().name = to; }); }
    });
    document.addEventListener("submit", (e) => { e.preventDefault(); if (e.target.dataset.form === "block") addBlocked(Object.fromEntries(new FormData(e.target))); });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { if (ui.menu) actions.close(); else if (ui.course || ui.attempt) { ui.course = ui.attempt = ""; draw(); } }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !e.target.matches("input")) { e.preventDefault(); actions[e.shiftKey ? "redo" : "undo"](); }
    });
    document.addEventListener("dragstart", (e) => { const id = e.target.dataset?.drag; if (id) e.dataTransfer.setData("text/plain", id); });
    document.addEventListener("dragover", (e) => { const c = e.target.closest?.("[data-drop]"); document.querySelectorAll(".over").forEach((x) => x !== c && x.classList.remove("over")); if (c) { e.preventDefault(); c.classList.add("over"); } });
    document.addEventListener("drop", (e) => { const c = e.target.closest?.("[data-drop]"); if (c) { e.preventDefault(); moveAttempt(e.dataTransfer.getData("text/plain"), c.dataset.drop); } });
    draw();
  };
  const find = (list) => { const q = ui.q.trim().toLowerCase(); return list.filter((n) => !q || `${n} ${courses[n].en} ${courses[n].he}`.toLowerCase().includes(q)); };
  /** Side-by-side lanes for blocks that overlap in one Day: adds lane and lanes to each. */
  const lanes = (blocks) => {
    const out = blocks.map((b) => ({ ...b })).sort((a, b) => a.at.from - b.at.from);
    for (const b of out) { const near = out.filter((x) => x.lane !== undefined && overlap(x.at, b.at)).map((x) => x.lane); b.lane = 0; while (near.includes(b.lane)) b.lane++; }
    for (const b of out) b.lanes = 1 + Math.max(...out.filter((x) => overlap(x.at, b.at)).map((x) => x.lane));
    return out;
  };
  const backups = () => [
    [t("Today", "היום"), [["17:20", t("before you picked Tirgul 02", "לפני בחירת תרגיל 02")], ["17:16", t("before you added Computer Vision", "לפני הוספת ראייה ממוחשבת")], ["16:58", t("before you made variant B", "לפני יצירת חלופה B")]]],
    [t("Yesterday", "אתמול"), [["21:04", t("before you set a grade", "לפני קביעת ציון")]]],
    [date("2026-12-14"), [["10:31", t("last save of that day", "השמירה האחרונה באותו יום")]]],
  ];
  return { REQS, TOTAL, edit, load: (d) => { doc = d; undo.length = redo.length = 0; }, ui, t, esc, name, who, label, clock, range, day, dayShort, when, type, year, semOnly, semName, date, status, courses, offered, tt, v, types, missing, group, overlap, picked, hits, clashes, credits, exams, moed, suggest, diffs, progress, planWarnings, start, draw, find, lanes, backups, actions, isDone, get doc() { return doc; }, get canUndo() { return undo.length > 0; }, get canRedo() { return redo.length > 0; } };
})();
