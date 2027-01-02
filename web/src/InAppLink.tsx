import { onPlainClick } from "./route.ts";

/**
 * A link from inside a screen to another. It moves as the navigation does, without loading the page
 * again: a browser that keeps no storage would lose its launch token to a reload (`./token.ts`). The
 * shell hears of it as it hears of back and forward, by `popstate` (`./route.ts`).
 */
export function InAppLink({ href, ...rest }: React.ComponentProps<"a"> & { href: string }): React.JSX.Element {
  return (
    <a
      href={href}
      onClick={onPlainClick(() => {
        window.history.pushState(null, "", href);
        window.dispatchEvent(new PopStateEvent("popstate"));
      })}
      {...rest}
    />
  );
}
