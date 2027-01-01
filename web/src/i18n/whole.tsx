/** A course number, `89-110`, an Academic Year, `2026-27`, or hours, `10:00–12:00`: what a line may otherwise break at its dash. */
const HYPHENATED = /(\d+(?:-\d+)+|[\d:]+–[\d:]+)/;

/** A code, a path or a time range, kept left to right inside a Hebrew sentence. */
export const ltr = (text: string): string => `\u2066${text}\u2069`;

/**
 * Text drawn with every course number, Academic Year and range of hours in it kept on one line (#474). Elements and not
 * a no-break hyphen, so what is searched for, copied and read out stays the number the student knows.
 */
export function whole(text: string): React.ReactNode {
  // `split` puts what the group matched at the odd places
  return text.split(HYPHENATED).map((part, index) =>
    index % 2 === 0 ? (
      part
    ) : (
      <span key={index} className="whitespace-nowrap">
        {part}
      </span>
    ),
  );
}
