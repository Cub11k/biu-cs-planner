/**
 * A button, or the same drawing with nothing to press: where nobody handles a press, as in a pane of
 * the Overview (#488), a control would be a stop on the way for the keyboard that does nothing. What
 * only its label says is still said there, as an image's is.
 */
export function Pressable({ onClick, ...rest }: React.ComponentProps<"button">): React.JSX.Element {
  if (onClick !== undefined) return <button type="button" onClick={onClick} {...rest} />;
  return <div role={rest["aria-label"] === undefined ? undefined : "img"} {...(rest as React.ComponentProps<"div">)} />;
}
