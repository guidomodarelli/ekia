/**
 * How much a series may hold. Only data here, no server code: the page imports these limits (to ask Claude for no more
 * episodes than fit) without pulling the server, as `script-intent.ts` and `shots.ts` do. `tools/series.py` keeps the
 * same ones (a test compares them).
 */
export const MAX_SERIES_TITLE_LENGTH = 160;
export const MAX_SERIES_DESCRIPTION_LENGTH = 2000;
export const MAX_SERIES_GOAL_LENGTH = 200;
export const MAX_EPISODE_TOPIC_LENGTH = 300;
export const MAX_EPISODES = 100;
