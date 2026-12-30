import { expect, it } from "vitest";
import { onPlainClick, screenFor } from "./route.ts";

/** Which screen a path opens (#294): its own, or the landing screen for any other path. */
const SCREENS = [{ path: "/" }, { path: "/progress" }] as const;

it("opens the screen whose path it is", () => {
  expect(screenFor(SCREENS, "/progress")).toBe(SCREENS[1]);
  expect(screenFor(SCREENS, "/")).toBe(SCREENS[0]);
});

it("opens the landing screen, the first, for a path no screen has", () => {
  expect(screenFor(SCREENS, "/plan")).toBe(SCREENS[0]);
  expect(screenFor(SCREENS, "")).toBe(SCREENS[0]);
  // a path is matched whole, never by prefix
  expect(screenFor(SCREENS, "/progress/extra")).toBe(SCREENS[0]);
});

it("opens the landing screen wherever it stands in the navigation (#488)", () => {
  expect(screenFor([{ path: "/overview" }, { path: "/" }], "/elsewhere")).toEqual({ path: "/" });
});

it("opens nothing when nothing is built", () => {
  expect(screenFor([], "/")).toBeUndefined();
});

it("follows a plain click on an in-app link itself, and leaves any other to the browser (#474)", () => {
  const plain = { button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false };
  const click = (over: Partial<typeof plain>): string[] => {
    const did: string[] = [];
    const event = { ...plain, ...over, preventDefault: () => did.push("prevented") };
    onPlainClick(() => did.push("went"))(event as unknown as React.MouseEvent);
    return did;
  };
  expect(click({})).toEqual(["prevented", "went"]);
  for (const other of [{ button: 1 }, { metaKey: true }, { ctrlKey: true }, { shiftKey: true }, { altKey: true }]) {
    expect(click(other), JSON.stringify(other)).toEqual([]);
  }
});
