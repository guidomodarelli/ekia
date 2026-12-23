/**
 * How long a test waits, in one place: `testing-library-wait.ts` gives the first to `findBy*` and `waitFor`, and
 * `vitest.config.ts` gives the second to each test.
 */

/**
 * The longest `findBy*` and `waitFor` wait for the page. The first mount of the app in each file runs cold (React,
 * jsdom and the role queries execute for the first time): it takes about 5 times the CPU of the next ones, spread over
 * all of them. Measured on `app-navigation.test.tsx` (23/12/2026): 1.1-1.4 s with 60 % of a core, 1.8-2.1 s with 40 %,
 * 2.0-2.4 s with 30 % and 2.7-2.8 s with 22 %; with 4 cores per shard, like the CI, up to 2.4 s in the whole suite.
 * A wait ends as soon as what it looks for is there, so only a test that fails takes longer.
 */
export const PAGE_WAIT_MS = 5_000;

/** Each test's time: always more than one wait, so a failing test says what it did not find and not just «timed out». */
export const TEST_TIME_MS = 3 * PAGE_WAIT_MS;
