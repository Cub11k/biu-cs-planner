import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";

/**
 * Builds `dist/` before the end-to-end tests, every time: what they drive is the built package, so
 * a stale one would pass or fail for the code of an earlier build, and `npm run mutate` would
 * change a source file no test could see.
 */
export default function build(): void {
  // Vitest's `NODE_ENV=test` would put React's development build in the page
  const { NODE_ENV: _, ...env } = process.env;
  // a string through a shell, because on Windows `npm` is a `.cmd`
  execSync("npm run build", {
    cwd: fileURLToPath(new URL("..", import.meta.url)),
    env,
    stdio: ["ignore", "ignore", "inherit"],
  });
}
