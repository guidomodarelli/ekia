/**
 * Gives `findBy*` and `waitFor` the shared wait (`PAGE_WAIT_MS`, with the measurement behind it) instead of Testing
 * Library's 1000 ms, which the first mount of the app goes over on a busy machine.
 *
 * Test files that run in Node (`@vitest-environment node`) have no `document` and do not load Testing Library.
 */
import { PAGE_WAIT_MS } from "./wait-times.ts";

if (typeof document !== "undefined") {
  const { configure } = await import("@testing-library/dom");
  configure({ asyncUtilTimeout: PAGE_WAIT_MS });
}
