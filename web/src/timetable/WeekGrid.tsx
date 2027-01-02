import { useLayoutEffect, useRef, useState } from "react";
import { t, type Language, type StringKey } from "../i18n/strings.ts";
import { whole } from "../i18n/whole.tsx";
import { Pressable } from "../Pressable.tsx";
import { isUntimedIn, type Semester } from "./catalog.ts";
import { focusWhenLost } from "./focus.ts";
import { lessonSlot, lessonTypeName } from "./lessonType.ts";
import type { BlockedTime } from "./picks.ts";
import {
  blockedTiles,
  daysShown,
  foldTiles,
  formatClock,
  groupKey,
  offeringGroupKey,
  hourLines,
  hourRange,
  tileBox,
  tileText,
  tilesFor,
  type BlockedTile,
  type HourRange,
  type MoreTile,
  type Tile,
  type WeekGroup,
} from "./week.ts";

/** Tall enough that a two-hour Meeting has room for its name and its times. */
export const HOUR_PX = 66;

/**
 * What a block needs for a name of 9 px along it, which is the least a letter is drawn at: the letters
 * and its edges. `index.css` draws a narrower one with thinner edges, or without its name.
 */
export const LEAST_LANE_PX = 12;

/**
 * Narrower than this, a block has the thin edges of `data-crowded` in `index.css`. A Pick's own edges take
 * 21 px, and from there to 25 px they still cut the letters of a name of 11 px (#546).
 */
const CROWDED_LANE_PX = 28;

/** What the mark of a changed Pick takes of a block's height, over its name. */
const MARK_PX = 18;

export type WeekGridProps = {
  language: Language;
  semester: Semester;
  /**
   * Every Group on the week: the Variant's Picks, and the Groups of the Course the student
   * is looking at as options. `week.ts` builds the list; this draws it.
   */
  groups: readonly WeekGroup[];
  /** The Course that is open: pressing one of its Groups Picks it, and the other Courses step back. */
  open?: string | undefined;
  /** The Groups a Clash touches, by `groupKey`. Red pen, and nothing refused. */
  clashing?: ReadonlySet<string>;
  /** The Group pointed at, by `offeringGroupKey`, here or in the side pane. */
  highlighted?: string | undefined;
  onHighlight?: (offeringGroupKey: string | undefined) => void;
  /**
   * Picking a Group — or, on one already picked, removing that Pick. A Group whose pick
   * state is not known yet is neither: what the screen does with that click is its own
   * decision (#111), and this component only reports it.
   */
  onPick?: (group: WeekGroup) => void;
  /** Opening the Course of a Pick that is not the open one's. Without it the Groups are drawn and are no controls. */
  onOpen?: (courseNumber: string) => void;
  /** The Semester's Blocked Times, drawn as hatched time behind the Groups (#282). */
  blockedTimes?: readonly BlockedTime[];
  /** How tall an hour is, where the week has less room than its screen gives it. */
  hourPx?: number;
};

/**
 * One Semester's week.
 *
 * Pressing a Group of the open Course Picks it or removes its Pick, and pressing any other Pick opens
 * its Course (#484), so no Pick goes by a press meant to look at it. While a Course is open the others
 * lose their Lesson Type's colour, which keeps their text as readable as it was.
 *
 * Three of the states docs/design.md, "Visual language" names are drawn here: **pencil**, a
 * dashed outline for an option nobody has taken; **ink**, a solid border with a thick start
 * edge and a tint of the Lesson Type's colour, for a Pick; and **red pen** for a Pick that
 * Clashes. **Hatching** is time already taken: a Blocked Time, drawn behind the Groups with its
 * label, and a pencil option that would Clash if picked (#282). A Pick that has **moved** or is
 * **gone** (#586) has a band across its top that says so, whatever else it is.
 *
 * The component decides nothing: `week.ts` says which Groups the week shows, which days and
 * hours the grid has, where each block goes and which Groups a Clash touches, and this turns
 * those answers into elements.
 */
export function WeekGrid({
  language,
  semester,
  groups,
  open,
  clashing,
  highlighted,
  onHighlight,
  onPick,
  onOpen,
  blockedTimes = [],
  hourPx = HOUR_PX,
}: WeekGridProps): React.JSX.Element {
  /** What pressing a Group does, and the state a toggle has: `mixed` while the Picks are unread (#111). */
  const press = (group: WeekGroup): Press =>
    group.courseNumber === open
      ? { onClick: onPick && (() => onPick(group)), "aria-pressed": group.picked ?? "mixed", "aria-busy": group.picked === undefined }
      : { onClick: onOpen && (() => onOpen(group.courseNumber)) };

  const week = useRef<HTMLDivElement>(null);
  /** How wide a day is inside its line, in pixels; there is room for everything until it is measured. */
  const [room, setRoom] = useState(Infinity);
  const fits = Math.max(2, Math.floor(room / LEAST_LANE_PX));
  useLayoutEffect(() => {
    // Sunday's, which every week has; the days are of one width
    const column = week.current!.querySelector<HTMLElement>(".day-column")!;
    // not `clientLeft`, which in Hebrew is the side without the line
    const measure = (): void => setRoom(column.getBoundingClientRect().width - (column.offsetWidth - column.clientWidth));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(column);
    return () => observer.disconnect();
  }, []);

  const tiles = tilesFor(groups, semester);
  // a Pick is never behind the count, so what is there is of the open Course, whichever Courses overlap (#534)
  const { drawn, more } = foldTiles(
    tiles,
    fits,
    ({ group }) => group.courseNumber !== open || group.picked === true,
  );

  /** The tile that has the focus. */
  const focused = useRef<Tile>(undefined);
  // a Pick taken back by its own tile may go behind the count, and its focus with it
  useLayoutEffect(() => {
    const lost = focused.current;
    if (lost === undefined || drawn.some(({ key }) => key === lost.key)) return;
    focused.current = undefined;
    onHighlight?.(undefined);
    // the count at its time, and not one of another day
    const count = more.find((block) => block.day === lost.day && block.startMinutes <= lost.startMinutes && lost.startMinutes < block.endMinutes);
    focusWhenLost(week.current!.querySelector<HTMLElement>(`[data-more-at="${count?.key}"]`));
  });

  const blocked = blockedTiles(blockedTimes, semester);
  // a Blocked Time takes room on the week as a Meeting does: its Day is shown, its hours fit
  const days = daysShown([...tiles, ...blocked]);
  const range = hourRange([...tiles, ...blocked]);
  const columnHeight = (range.endHour - range.startHour) * hourPx;
  const untimed = groups.filter((group) => isUntimedIn(group, semester));

  const grid = {
    "--days": days.length,
    "--hour": `${hourPx}px`,
  } as React.CSSProperties;

  return (
    <>
      <div ref={week} className="week" style={grid}>
        <div className="week-corner" />
        {days.map((day) => (
          <div key={day} className="week-head">
            {t(language, day satisfies StringKey)}
          </div>
        ))}

        <div className="hour-gutter" style={{ height: columnHeight }}>
          {hourLines(range).map((hour) => (
            <span
              key={hour}
              // the first label would be translated up into the sticky corner cell, which
              // paints over it; it sits under its line instead of astride it
              className={hour === range.startHour ? "hour-label hour-label-first" : "hour-label"}
              style={{ top: (hour - range.startHour) * hourPx }}
            >
              {formatClock(hour * 60)}
            </span>
          ))}
        </div>

        {days.map((day) => (
          <div key={day} className="day-column" style={{ height: columnHeight }}>
            {blocked
              .filter((block) => block.day === day)
              .map((block) => (
                <BlockedBlock key={block.key} block={block} range={range} hourPx={hourPx} language={language} />
              ))}
            {drawn
              .filter((tile) => tile.day === day)
              .map((tile) => (
                <GroupTile
                  key={tile.key}
                  tile={tile}
                  lanePx={room / tile.lanes}
                  range={range}
                  hourPx={hourPx}
                  language={language}
                  clashes={clashing?.has(tile.groupKey) ?? false}
                  highlighted={offeringGroupKey(tile.group) === highlighted}
                  other={open !== undefined && tile.group.courseNumber !== open}
                  onHighlight={onHighlight}
                  onFocused={(has) => (focused.current = has ? tile : undefined)}
                  press={press(tile.group)}
                />
              ))}
            {more
              .filter((block) => block.day === day)
              .map((block) => (
                <MoreBlock key={block.key} block={block} range={range} hourPx={hourPx} language={language} onOpen={onOpen} />
              ))}
          </div>
        ))}
      </div>

      {untimed.length > 0 && (
        <div className="untimed flex flex-wrap items-center gap-2 border-t border-rule bg-paper px-3 py-2">
          <span className="text-xs text-ink-soft">{t(language, "noFixedTime")}</span>
          {untimed.map((group, index) => (
            <Pressable
              // counted among its likes as a tile is (`tilesFor`), so a Group keeps its button, and the
              // focus on it, when picking moves it up the strip
              key={`${offeringGroupKey(group)}|${untimed.slice(0, index).filter((other) => offeringGroupKey(other) === offeringGroupKey(group)).length}`}
              className={tileClass(
                group,
                clashing?.has(groupKey(group)) ?? false,
                offeringGroupKey(group) === highlighted,
                open !== undefined && group.courseNumber !== open,
              )}
              data-lesson-slot={lessonSlot(group.lessonType)}
              {...press(group)}
            >
              <ChangeMark language={language} group={group} />
              <span
                className="tile-name"
                dir="auto"
                style={{ "--name-lines": 1 } as React.CSSProperties}
              >
                {whole(group.courseName)}
              </span>
              <TileDetail parts={[group.courseNumber, lessonTypeName(group.lessonType, language), group.number]} />
            </Pressable>
          ))}
        </div>
      )}
    </>
  );
}

/** The line under the name: a " · " belongs to the part after it, and is not drawn where that part starts a line (#526). */
function TileDetail({ parts, times, timesFit }: { parts: readonly string[]; times?: string; timesFit?: boolean }): React.JSX.Element {
  return (
    <span className="tile-detail">
      {parts.map((part, index) => (
        <span key={index}>
          {index > 0 && <span className="tile-separator"> · </span>}
          {whole(part)}
        </span>
      ))}
      {times !== undefined && (
        <span className={timesFit ? "tile-times" : "tile-times is-unseen"}>
          <span className="tile-separator"> · </span>
          {/* isolated and left-to-right: the dash between two clock times is bidi-neutral,
              so in Hebrew "15:00–18:00" would otherwise be reordered into "18:00–15:00" */}
          <bdi dir="ltr">{times}</bdi>
        </span>
      )}
    </span>
  );
}

/** The band across a Pick that has moved or is gone (#586), in words where there is room and for a screen reader always. */
function ChangeMark({ language, group: { change } }: { language: Language; group: WeekGroup }): React.JSX.Element | null {
  if (change === undefined) return null;
  return (
    <span className="tile-mark" data-pick-change={change.kind}>
      <span>{t(language, change.kind === "moved" ? "pickMovedShort" : "pickGoneShort")}</span>
    </span>
  );
}

/** What a press does, and the state of the toggle when it is one. */
type Press = { onClick: (() => void) | undefined; "aria-pressed"?: boolean | "mixed"; "aria-busy"?: boolean };

/**
 * Pencil, ink and red pen, as classes rather than as styles: the colours are tokens in
 * index.css and a component holds no raw colour value (docs/design.md, "Light and dark").
 *
 * `picked` has three readings and not two, so the test is `=== true` and `=== undefined`
 * rather than truthiness: a Group whose pick state the page has not read yet gets neither
 * ink nor pencil, because either would be an answer nobody has (#111).
 */
function tileClass(group: WeekGroup, clashes: boolean, highlighted: boolean, other: boolean): string {
  return [
    "tile",
    group.picked === true ? "is-picked" : undefined,
    group.picked === undefined ? "is-unread" : undefined,
    group.picked === false && (group.clashesWith?.length ?? 0) > 0 ? "is-hatched" : undefined,
    // a Clash names no Offering, and only a Pick is in one
    clashes && group.picked === true ? "is-clashing" : undefined,
    group.change?.kind === "gone" ? "is-gone" : undefined,
    highlighted ? "is-highlighted" : undefined,
    other ? "is-other" : undefined,
  ]
    .filter((part) => part !== undefined)
    .join(" ");
}

/**
 * One Blocked Time on the week: hatched, full width, behind the Groups — time already taken, so
 * the Groups that land on it are seen landing on it. Not a control: it is edited in the Blocked
 * Times editor, and clicking through it reaches nothing.
 */
function BlockedBlock({
  block,
  range,
  hourPx,
  language,
}: {
  block: BlockedTile;
  range: HourRange;
  hourPx: number;
  language: Language;
}): React.JSX.Element {
  const box = tileBox({ ...block, lane: 0, lanes: 1 }, range, hourPx);
  return (
    <div
      className="blocked-block"
      data-blocked-index={block.index}
      style={{ top: box.topPx, height: box.heightPx }}
    >
      {/* the word of the editor and of the line under the week for no label, so the three agree */}
      <span className="blocked-label">{block.label || t(language, "blockedUnlabelled")}</span>{" "}
      <bdi dir="ltr" className="blocked-times">
        {formatClock(block.startMinutes)}–{formatClock(block.endMinutes)}
      </bdi>
    </div>
  );
}

/** The Groups there is no room to draw, counted: pressing it goes to their Course's list of Groups (#534). */
function MoreBlock({
  block,
  range,
  hourPx,
  language,
  onOpen,
}: {
  block: MoreTile;
  range: HourRange;
  hourPx: number;
  language: Language;
  onOpen: ((courseNumber: string) => void) | undefined;
}): React.JSX.Element {
  const box = tileBox(block, range, hourPx);
  const { courseNumber, courseName } = block.groups[0]!;
  const count = block.groups.length;
  return (
    <Pressable
      className="tile is-more"
      data-more-groups={count}
      data-more-at={block.key}
      aria-label={t(language, "weekMoreGroupsLabel", { count, course: courseName })}
      onClick={onOpen && (() => onOpen(courseNumber))}
      style={{ top: box.topPx, height: box.heightPx, insetInlineStart: `${box.startPercent}%`, width: `${box.widthPercent}%` }}
    >
      <span className="tile-name">{t(language, "weekMoreGroups", { count })}</span>
    </Pressable>
  );
}

function GroupTile({
  tile,
  lanePx,
  range,
  hourPx,
  language,
  clashes,
  highlighted,
  other,
  onHighlight,
  onFocused,
  press,
}: {
  tile: Tile;
  /** How wide its lane is, in pixels. */
  lanePx: number;
  range: HourRange;
  hourPx: number;
  language: Language;
  clashes: boolean;
  highlighted: boolean;
  /** A Course is open, and this is not one of its Groups. */
  other: boolean;
  onHighlight: ((offeringGroupKey: string | undefined) => void) | undefined;
  onFocused: (has: boolean) => void;
  press: Press;
}): React.JSX.Element {
  const box = tileBox(tile, range, hourPx);
  const text = tileText({
    name: tile.group.courseName,
    courseNumber: tile.group.courseNumber,
    lessonTypeName: lessonTypeName(tile.group.lessonType, language),
    groupNumber: tile.group.number,
    startMinutes: tile.startMinutes,
    endMinutes: tile.endMinutes,
    heightPx: box.heightPx - (tile.group.change === undefined ? 0 : MARK_PX),
  });

  return (
    <Pressable
      className={tileClass(tile.group, clashes, highlighted, other)}
      data-lesson-slot={lessonSlot(tile.group.lessonType)}
      // "tight" has no room for a Pick's thick edge beside the name
      data-crowded={lanePx < LEAST_LANE_PX + 1 ? "tight" : lanePx < CROWDED_LANE_PX || undefined}
      // a toggle on the open Course, because clicking a Group already picked removes that Pick;
      // "pressed" is what a screen reader says instead of the ink a sighted student sees — and `mixed`
      // while the Picks have not been read, which is neither pressed nor not (#111).
      //
      // ARIA has no "unknown" for a toggle, and `mixed` means *partly* pressed, so it is the
      // least wrong of three rather than the right one: `false` asserts this Group is not a
      // Pick, and dropping the attribute turns the toggle into a command mid-flight. What
      // makes it honest is `aria-busy` beside it — "partly pressed, and still being worked
      // out" — and the notice strip, which is a live region so the held click is announced.
      {...press}
      style={
        {
          top: box.topPx,
          height: box.heightPx,
          insetInlineStart: `${box.startPercent}%`,
          width: `${box.widthPercent}%`,
          "--name-lines": text.nameLines,
        } as React.CSSProperties
      }
      onMouseEnter={() => onHighlight?.(offeringGroupKey(tile.group))}
      onMouseLeave={() => onHighlight?.(undefined)}
      onFocus={() => {
        onFocused(true);
        onHighlight?.(offeringGroupKey(tile.group));
      }}
      onBlur={() => {
        onFocused(false);
        onHighlight?.(undefined);
      }}
    >
      <ChangeMark language={language} group={tile.group} />
      <span className="tile-name" dir="auto">
        {whole(text.name)}
      </span>
      <TileDetail parts={text.detail} times={text.times} timesFit={text.timesFit} />
    </Pressable>
  );
}
