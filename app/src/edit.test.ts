import { recordPick, type GroupPick, type State } from "@biu-cs-planner/core";
import { describe, expect, it } from "vitest";
import {
  editAndAnswer,
  editStateFile,
  readStateFile,
  restoring,
  type Landed,
  type StateEdit,
  type StateEditing,
} from "./edit.ts";
import type { ViewReads } from "./reads.ts";
import { choosing } from "./settings.ts";
import { memoryWorkspace, type MemoryWorkspace } from "./workspace.memory.ts";
import { WorkspaceRefusedError, type Workspace } from "./workspace.ts";

/**
 * The external-edit guard where a use case meets it (#90).
 *
 * `docs/design.md`, "External edits" (and ADR-0015) has each save carry the revision of the
 * file it was based on, and the server refuse the overwrite when the file changed on disk
 * meanwhile. Two halves make that
 * true and they answer different questions, so both are tested: this one asks whether the
 * *student's view* is still current, before their edit is applied to a State they never saw;
 * the adapter's asks whether the *file* is still what was read, at the moment of the write
 * (`server/src/workspace.fs.test.ts`).
 *
 * Fixture data is invented. 89-110 is a real BIU course number, the Meetings are not, and
 * no crawled data is committed to this repo (ADR-0006).
 */
const ALICE = "alice";
const REF = { kind: "state", name: ALICE } as const;
const FALL_2027_A = { academicYear: 2027, semester: "fall", variant: "A" } as const;

const LECTURE: GroupPick = {
  courseNumber: "89-110",
  lessonType: "הרצאה",
  groupNumber: "01",
  meetings: [{ semester: "fall", day: "tuesday", start: "15:00", end: "18:00" }],
};

/**
 * One ordinary edit: a pure `state -> state` function from `core`, plus a label — and, as the real
 * Pick does, the opt-in to #104's report, here never a conflict.
 */
const picking = (pick: GroupPick): StateEditing => ({
  label: "pick-group",
  apply: (state) => recordPick(state, FALL_2027_A, pick),
  conflictsWith: () => false,
});

const ready = (): MemoryWorkspace => memoryWorkspace({ created: true });

const versionOf = async (workspace: MemoryWorkspace): Promise<string | undefined> =>
  (await workspace.readStateFile(REF))?.version;

/** What the file holds now, read the way the app reads it. */
async function read(workspace: MemoryWorkspace): Promise<State> {
  const loaded = await readStateFile(workspace, ALICE);
  if ("refused" in loaded) throw new Error(`the file came back refused: ${loaded.refused}`);
  return loaded.state;
}

/**
 * The one kind of edit ADR-0013 keeps off the undo stack: setting a preference.
 *
 * The real one, from `./settings.ts`, now that #115 has built it. It used to be written out
 * here with a note that there was no settings use case to import — which left the wrapper's
 * rule proved against a stand-in of this test's own shaping, and so proved nothing about the
 * thing that would eventually write a preference. `./settings.test.ts` asserts the same rule
 * from the use case's side; this asserts it of the wrapper, which is where the rule lives.
 */
const speaking = (language: "en" | "he"): StateEditing => choosing({ language });

it("reads a State File that is not there as an empty one, based on no revision", async () => {
  const loaded = await readStateFile(ready(), ALICE);

  expect(loaded).toMatchObject({ warnings: [] });
  if ("refused" in loaded) throw new Error("an absent State File is an empty week, not a refusal");
  // `undefined` is the honest answer and the one a first save has to carry: there is no
  // revision of a file that does not exist
  expect(loaded.version).toBeUndefined();
  expect(loaded.state.timetables).toEqual([]);
});

it("hands back the revision it read, so a save can be based on it", async () => {
  const workspace = ready();
  await editStateFile(workspace, ALICE, picking(LECTURE), { basedOn: undefined });

  const loaded = await readStateFile(workspace, ALICE);

  if ("refused" in loaded) throw new Error("the file it just wrote came back refused");
  expect(loaded.version).toBe(await versionOf(workspace));
  expect(loaded.version).toEqual(expect.any(String));
});

it("saves when the edit is based on the revision the file holds, and says which it wrote", async () => {
  const workspace = ready();
  const first = await editStateFile(workspace, ALICE, picking(LECTURE), { basedOn: undefined });

  expect(first.kind).toBe("saved");
  if (first.kind !== "saved") throw new Error("the first save was refused");
  // the revision it wrote, so a page saving twice in a row needs no re-read between them
  expect(first.version).toBe(await versionOf(workspace));

  const second = await editStateFile(
    workspace,
    ALICE,
    picking({ ...LECTURE, groupNumber: "02" }),
    { basedOn: first.version },
  );

  expect(second.kind).toBe("saved");
  expect(workspace.written()).toEqual([REF, REF]);
});

/**
 * The lost update this whole ticket exists for, in the shape the maintainer works in: two
 * views of one plan open side by side. Tab A saves; tab B, still showing what it read
 * before, saves on top and the edit tab A made is gone. It is refused instead.
 */
it("refuses a save based on a revision another writer has already replaced", async () => {
  const workspace = ready();
  await editStateFile(workspace, ALICE, picking(LECTURE), { basedOn: undefined });
  const seenByBothTabs = await versionOf(workspace);
  // tab A saves
  await editStateFile(workspace, ALICE, picking({ ...LECTURE, groupNumber: "02" }), {
    basedOn: seenByBothTabs,
  });

  // tab B, whose screen still shows what it read before tab A saved
  const outcome = await editStateFile(
    workspace,
    ALICE,
    picking({ ...LECTURE, groupNumber: "03" }),
    { basedOn: seenByBothTabs },
  );

  // and re-running it on what tab A left would still do something (#104): nothing re-ran it
  expect(outcome).toMatchObject({ kind: "refused", reason: "state-file-changed", reapply: "still-possible" });
  // tab A's Pick is still the one in the file
  const held = await readStateFile(workspace, ALICE);
  if ("refused" in held) throw new Error("the file became unreadable");
  expect(held.state.timetables[0]?.variants[0]?.picks).toEqual([
    { ...LECTURE, groupNumber: "02" },
  ]);
  expect(workspace.written()).toEqual([REF, REF]);
});

/**
 * `basedOn: undefined` is a claim about the file and not a way past the guard: it says the
 * save is based on there being no file. #80 shipped passing it always, because nothing could
 * produce anything else; now it is guarded like any other revision.
 */
it("refuses a save based on no file when the file is already there", async () => {
  const workspace = ready();
  workspace.seed(REF, { schemaVersion: 1 });

  const outcome = await editStateFile(workspace, ALICE, picking(LECTURE), {
    basedOn: undefined,
  });

  expect(outcome).toMatchObject({ kind: "refused", reason: "state-file-changed" });
  expect(workspace.written()).toEqual([]);
});

/** A refusal costs the student nothing they could have kept: the edit was never applied. */
it("pushes nothing onto the undo history when a save is refused", async () => {
  const workspace = ready();
  const history: StateEdit[] = [];
  // `wrote` is not what this test is about, but it is not optional: a stack that cannot hear
  // what a save did cannot tell its own writes from anyone else's
  const into = { push: (edit: StateEdit) => void history.push(edit), wrote: () => {} };
  await editStateFile(workspace, ALICE, picking(LECTURE), { basedOn: undefined });

  await editStateFile(workspace, ALICE, picking({ ...LECTURE, groupNumber: "02" }), {
    basedOn: "a revision this file never held",
    history: into,
  });

  expect(history).toEqual([]);
});

/**
 * An edit over a file this build cannot read (#412) has no State the file held to put back, so it
 * pushes nothing even when it moves a field. A restore moves none, so only an edit that does pins
 * this (#426).
 */
it("pushes nothing onto the undo history for an edit over an unreadable State File", async () => {
  const workspace = ready();
  workspace.seed(REF, "{ an editor left this half-written");
  const history: StateEdit[] = [];
  const into = { push: (edit: StateEdit) => void history.push(edit), wrote: () => {} };

  const saved = await editStateFile(workspace, ALICE, picking(LECTURE), {
    basedOn: await versionOf(workspace),
    history: into,
    overUnreadable: await read(ready()),
  });

  expect(saved).toMatchObject({ kind: "saved", replacedUnreadable: true });
  expect(history).toEqual([]);
});

/**
 * ADR-0013: "the save path is the undo path", so the guard "applies equally to an undo". An
 * undo is an ordinary edit whose `apply` puts an earlier snapshot back — `restoring` is that
 * edit — and this is it meeting the guard. It is refused on a stale revision exactly as a
 * first-hand edit is, which is why a file changed on disk invalidates the stack
 * (`server/src/history.ts`) rather than being silently overwritten by it.
 */
it("guards an undo exactly as it guards the edit it undoes", async () => {
  const workspace = ready();
  const before = await editStateFile(workspace, ALICE, picking(LECTURE), {
    basedOn: undefined,
  });
  if (before.kind !== "saved") throw new Error("the edit to be undone was not saved");
  const undoing = restoring("pick-group", before.edit.previous);
  // somebody else writes the file after the edit and before the undo
  workspace.seed(REF, { schemaVersion: 1, pins: [{ courseNumber: "89-110" }] });

  const refused = await editStateFile(workspace, ALICE, undoing, { basedOn: before.version });

  expect(refused).toMatchObject({ kind: "refused", reason: "state-file-changed" });
  // and the same undo, based on what the file now holds, goes through: the guard is about
  // the revision and not about undo
  const current = await versionOf(workspace);
  const done = await editStateFile(workspace, ALICE, undoing, { basedOn: current });
  expect(done).toMatchObject({ kind: "saved", edit: { label: "pick-group" } });
  expect((await read(workspace)).timetables).toEqual([]);
});

/**
 * ADR-0013: "One stack covers the document, minus settings … folding them in would let
 * undoing a Pick flip the UI language." The exclusion is structural — an entry has no
 * `settings` to put back — and this is the consequence a student would notice: the language
 * they set after picking is still set after the undo.
 */
it("leaves the settings a student changed alone when an earlier snapshot goes back", async () => {
  const workspace = ready();
  const picked = await editStateFile(workspace, ALICE, picking(LECTURE), {
    basedOn: undefined,
  });
  if (picked.kind !== "saved") throw new Error("the edit to be undone was not saved");
  // and then they switch the UI to Hebrew, which is not an edit undo may touch
  const hebrew = await editStateFile(workspace, ALICE, speaking("he"), {
    basedOn: picked.version,
  });
  if (hebrew.kind !== "saved") throw new Error("the settings edit was not saved");

  const undone = await editStateFile(
    workspace,
    ALICE,
    restoring("pick-group", picked.edit.previous),
    { basedOn: hebrew.version },
  );

  expect(undone.kind).toBe("saved");
  const held = await read(workspace);
  // the Pick is gone, which is what was undone
  expect(held.timetables).toEqual([]);
  // and the language is not, which is what was not
  expect(held.settings.language).toBe("he");
  // the entry itself never carried one, so there was nothing to put back
  expect(picked.edit.previous).not.toHaveProperty("settings");
});

/**
 * The other half of keeping `settings` off the stack: an edit that only sets a preference
 * pushes nothing, so undo skips straight past it to the last edit that moved the document.
 * It still tells the history the revision the file now holds — a stack that had not heard
 * would read the file, see a revision it did not write, and throw itself away as though
 * Dropbox had been in.
 */
it("keeps a settings edit off the stack while still reporting the revision it wrote", async () => {
  const workspace = ready();
  const pushed: StateEdit[] = [];
  const wrote: { basedOn: string | undefined; version: string }[] = [];
  const into = {
    push: (edit: StateEdit) => void pushed.push(edit),
    wrote: (save: { basedOn: string | undefined; version: string }) => void wrote.push(save),
  };
  const picked = await editStateFile(workspace, ALICE, picking(LECTURE), {
    basedOn: undefined,
    history: into,
  });
  if (picked.kind !== "saved") throw new Error("the Pick was not saved");

  const settings = await editStateFile(workspace, ALICE, speaking("he"), {
    basedOn: picked.version,
    history: into,
  });

  expect(settings.kind).toBe("saved");
  // one entry, for the Pick, and none for the language
  expect(pushed.map((edit) => edit.label)).toEqual(["pick-group"]);
  // but both saves, each carrying the revision it found and the revision it wrote — which is
  // what lets a stack tell its own writes from a change made behind its back
  expect(wrote).toEqual([
    { basedOn: undefined, version: picked.version },
    { basedOn: picked.version, version: await versionOf(workspace) },
  ]);
});

/** An entry says when, for a UI that wants to name what it is about to undo. */
it("stamps each entry with when the edit happened", async () => {
  const workspace = ready();
  const before = Date.now();

  const saved = await editStateFile(workspace, ALICE, picking(LECTURE), { basedOn: undefined });

  if (saved.kind !== "saved") throw new Error("the edit was not saved");
  expect(saved.edit.at).toBeGreaterThanOrEqual(before);
  expect(saved.edit.at).toBeLessThanOrEqual(Date.now());
});

/**
 * An edit that changes nothing writes nothing, and so cannot be refused for a revision it
 * was not going to overwrite — but it is still told what the file is, because the caller's
 * next save has to be based on something.
 */
it("serves the current revision with an edit that changed nothing", async () => {
  const workspace = ready();
  const first = await editStateFile(workspace, ALICE, picking(LECTURE), { basedOn: undefined });
  if (first.kind !== "saved") throw new Error("the first save was refused");

  const again = await editStateFile(workspace, ALICE, picking(LECTURE), {
    basedOn: first.version,
  });

  expect(again).toMatchObject({ kind: "unchanged", version: first.version });
  expect(workspace.written()).toEqual([REF]);
});

/**
 * The two halves are not the same check. This one has the view still current — so the use
 * case applies the edit and calls the port — and the file changing underneath between that
 * read and the write, which only the adapter can see. The edit itself writes the file from
 * outside, which is the one way a test can land inside that window on purpose.
 */
it("reports the adapter's refusal when the file changes between the read and the write", async () => {
  const workspace = ready();
  await editStateFile(workspace, ALICE, picking(LECTURE), { basedOn: undefined });
  const current = await versionOf(workspace);

  // the view is current, so nothing this use case can see is stale
  const outcome = await editStateFile(
    workspace,
    ALICE,
    {
      label: "pick-group",
      apply: (state: State): State => {
        workspace.seed(REF, { schemaVersion: 1, pins: [] });
        return recordPick(state, FALL_2027_A, { ...LECTURE, groupNumber: "02" });
      },
      conflictsWith: () => false,
    },
    { basedOn: current },
  );

  // what the edit would meet is what was written in between, read again for the report (#104)
  expect(outcome).toMatchObject({ kind: "refused", reason: "state-file-changed", reapply: "still-possible" });
});

/**
 * #104: a refused save says what clicking again would do, from the refused edit re-run on the State
 * the file now holds. Reported only: the file is written by nobody but the other writer.
 */
describe("what a refused edit would do now", () => {
  async function refusedAfter(otherWriter: StateEditing, mine: StateEditing) {
    const workspace = ready();
    await editStateFile(workspace, ALICE, picking(LECTURE), { basedOn: undefined });
    const seen = await versionOf(workspace);
    await editStateFile(workspace, ALICE, otherWriter, { basedOn: seen });
    const between = await versionOf(workspace);
    const outcome = await editStateFile(workspace, ALICE, mine, { basedOn: seen });
    // nothing was re-applied on the student's behalf
    expect(await versionOf(workspace)).toBe(between);
    return outcome;
  }

  it("is already done when the other writer made the same change", async () => {
    const second = { ...LECTURE, groupNumber: "02" };
    expect(await refusedAfter(picking(second), picking(second))).toMatchObject({ reapply: "already-done" });
  });

  it("conflicts now when the edit says the State it would meet is one it would overwrite", async () => {
    const mine = { ...picking({ ...LECTURE, groupNumber: "03" }), conflictsWith: (state: State) => state.timetables.length > 0 };
    expect(await refusedAfter(picking({ ...LECTURE, groupNumber: "02" }), mine)).toMatchObject({
      reapply: "conflicts-now",
    });
  });

  // A rename of a Variant that is gone hands the State back unchanged too, and is not "already done".
  it("says nothing of it for an edit that does not opt in", async () => {
    const second = { ...LECTURE, groupNumber: "02" };
    const { label, apply } = picking(second);
    const outcome = await refusedAfter(picking(second), { label, apply });
    expect(outcome).toEqual({ kind: "refused", reason: "state-file-changed", warnings: [] });
  });

  it("says nothing of it when re-running the edit throws, and is still the refusal", async () => {
    const throwing: StateEditing = {
      label: "pick-group",
      apply: () => {
        throw new Error("a bug in an edit");
      },
      conflictsWith: () => false,
    };
    const outcome = await refusedAfter(picking({ ...LECTURE, groupNumber: "02" }), throwing);
    expect(outcome).toEqual({ kind: "refused", reason: "state-file-changed", warnings: [] });
  });
});

/**
 * #109 where it reaches a use case. A State File that is there and cannot be read — a mode bit,
 * a directory in its place, failing hardware — is the port's refusal and not absence, and this
 * function must not answer it with a new empty State: it would then save over the file with
 * `basedOn: undefined`, which is what destroyed a Pin on `dev`.
 *
 * The refusal is injected rather than produced, because the double has no unreadable files and
 * should not grow a knob for one: what is under test here is the mapping, and the adapter that
 * raises it for real is tested against a real folder (`server/src/workspace.fs.test.ts`).
 */
const cannotBeRead = (workspace: MemoryWorkspace): Workspace => ({
  ...workspace,
  readStateFile: () =>
    Promise.reject(
      new WorkspaceRefusedError(
        { reason: "unreadable", subject: { kind: "state", name: "alice" } },
        'refusing the State File "alice": it is there and cannot be read (EACCES)',
      ),
    ),
});

it("refuses an edit to a State File the port cannot read, rather than starting an empty one", async () => {
  const workspace = ready();
  await editStateFile(workspace, ALICE, picking(LECTURE), { basedOn: undefined });
  const before = workspace.written().length;

  const loaded = await readStateFile(cannotBeRead(workspace), ALICE);
  const outcome = await editStateFile(cannotBeRead(workspace), ALICE, picking(LECTURE), {
    basedOn: undefined,
  });

  expect(loaded).toEqual({ refused: "workspace-refused", warnings: [] });
  expect(outcome).toMatchObject({ kind: "refused", reason: "workspace-refused" });
  // and nothing was written over it
  expect(workspace.written().length).toBe(before);
});

/**
 * #311 where it reaches the use cases: a revision the port hands back is held to the port's format
 * (`isStateFileRevision`), on the read that every route serving a revision goes through and on the
 * save that hands back the next one. A double that answers honestly but for the revision, which is
 * the one adapter-produced string that travels to the page: it is the file's content here, which
 * is exactly what this repository's own memory double used to hand back.
 */
const misreporting = (
  workspace: MemoryWorkspace,
  which: "read" | "save",
  revision: unknown,
): Workspace =>
  // A Proxy over every method, telling the two answers it rewrites apart by their shape — a State
  // File read is the one carrying a `version`, a save the one that is a string — so it names no
  // method of the port and is a decorator, never a writer: the save under test still reaches the
  // double through `editStateFile` (`server/src/api.test.ts`'s hostile test does the same).
  new Proxy(workspace, {
    get(target, property, receiver) {
      const method: unknown = Reflect.get(target, property, receiver);
      if (typeof method !== "function") return method;
      return async (...args: unknown[]): Promise<unknown> => {
        const answer: unknown = await (method as (...args: unknown[]) => unknown).apply(
          target,
          args,
        );
        if (which === "read" && typeof answer === "object" && answer !== null) {
          if ("version" in answer) return { ...answer, version: revision };
        }
        if (which === "save" && typeof answer === "string") return revision;
        return answer;
      };
    },
  });

it("refuses a State File read whose revision is not a well-formed hash, rather than passing it on", async () => {
  const workspace = ready();
  await editStateFile(workspace, ALICE, picking(LECTURE), { basedOn: undefined });
  const content = JSON.stringify((await workspace.readStateFile(REF))?.data);
  const before = workspace.written().length;

  for (const revision of [content, "/home/student/alice.state.json", 7]) {
    const hostile = misreporting(workspace, "read", revision);
    expect(await readStateFile(hostile, ALICE)).toEqual({
      refused: "workspace-refused",
      warnings: [],
    });
    expect(
      await editStateFile(hostile, ALICE, picking(LECTURE), { basedOn: revision as string }),
    ).toEqual({ kind: "refused", reason: "workspace-refused", warnings: [] });
  }
  // and nothing was written on the strength of one
  expect(workspace.written().length).toBe(before);
});

it("refuses to hand on a revision a save answers with that is not a well-formed hash", async () => {
  const workspace = ready();
  await editStateFile(workspace, ALICE, picking(LECTURE), { basedOn: undefined });
  const basedOn = await versionOf(workspace);
  const heard: unknown[] = [];
  const history = {
    push: (edit: StateEdit) => heard.push(edit),
    wrote: (save: unknown) => heard.push(save),
  };

  const outcome = await editStateFile(
    misreporting(workspace, "save", "the file's content, or a path"),
    ALICE,
    picking({ ...LECTURE, groupNumber: "02" }),
    { basedOn, history },
  );

  // its own reason and not `workspace-refused`, which the page words as an edit that changed
  // nothing — and this one did (#326)
  expect(outcome).toEqual({ kind: "refused", reason: "save-revision-unreadable", warnings: [] });
  expect(JSON.stringify(outcome)).not.toContain("the file's content");
  // the write did land, which is why the reason may not claim otherwise
  const after = await readStateFile(workspace, ALICE);
  expect("state" in after && after.state.timetables[0]?.variants[0]?.picks[0]?.groupNumber).toBe("02");
  // the stack believes nothing the adapter said about this save
  expect(heard).toEqual([]);
});

/**
 * `editAndAnswer` (#375): once the save has landed, the answer is built from reads that cannot
 * throw, so a Catalog and a `requirements/` that fail from then on still serve the new revision.
 */
describe("editAndAnswer", () => {
  const failingCatalogAndRequirements = (base: MemoryWorkspace): Workspace => ({
    ...base,
    read: async (ref) => {
      if (ref.kind === "catalog" || ref.kind === "requirements") throw new Error("the disk is failing");
      return base.read(ref);
    },
    list: async () => {
      throw new Error("the disk is failing");
    },
  });

  const answering = async (landed: Landed, reads: ViewReads) => ({
    kind: "served" as const,
    version: landed.version,
    listing: await reads.requirementsFiles(),
    offerings: await reads.yearOfferings(2027),
  });

  it("serves the revision a saved edit wrote when the Catalog and requirements/ then throw", async () => {
    const base = ready();

    const answer = await editAndAnswer(
      failingCatalogAndRequirements(base),
      ALICE,
      picking(LECTURE),
      { basedOn: undefined },
      answering,
    );

    const written = await versionOf(base);
    expect(written).toBeDefined();
    expect(answer).toEqual({
      kind: "served",
      version: written,
      listing: { kind: "refused", reason: "workspace-refused" },
      offerings: undefined,
    });
  });

  it("serves the revision the file still holds for an unchanged edit when the reads throw", async () => {
    const base = ready();
    await editStateFile(base, ALICE, picking(LECTURE), { basedOn: undefined });
    const held = await versionOf(base);

    const answer = await editAndAnswer(
      failingCatalogAndRequirements(base),
      ALICE,
      { label: "nothing", apply: (state) => state },
      { basedOn: held },
      answering,
    );

    expect(answer).toMatchObject({ kind: "served", version: held });
    expect(await versionOf(base)).toBe(held);
  });

  it("passes a refusal on as the use case's result, and answers nothing", async () => {
    const base = ready();
    await editStateFile(base, ALICE, picking(LECTURE), { basedOn: undefined });
    let answered = false;

    const answer = await editAndAnswer(base, ALICE, picking(LECTURE), { basedOn: undefined }, async () => {
      answered = true;
      return { kind: "served" as const };
    });

    // the file already holds this very Pick, so clicking again would change nothing (#104)
    expect(answer).toEqual({ kind: "refused", reason: "state-file-changed", warnings: [], reapply: "already-done" });
    expect(answered).toBe(false);
  });

  it("answers the landed revision without a view when the view itself throws (#395)", async () => {
    const base = ready();

    const answer = await editAndAnswer(base, ALICE, picking(LECTURE), { basedOn: undefined }, async () => {
      throw new Error("the solver failed");
    });

    const written = await versionOf(base);
    expect(written).toBeDefined();
    expect(answer).toEqual({ kind: "no-view", version: written, warnings: [] });
    expect((await read(base)).timetables[0]?.variants[0]?.picks).toEqual([LECTURE]);
  });
});
