/**
 * The reactions over the review bar (`/v/<id>`, `#marks`): the ones that would be drawn on top of each other are joined
 * into a single marker, and its popover is kept inside the player.
 *
 * The reactions come from `meta.rx` (`_worker.js`, `POST /api/react/<vid>`): an emoji and the second it was left at.
 */

/** A reaction as `meta.rx` saves it: the emoji and the second of the video. */
export interface Reaction {
  e: string;
  t: number;
}

/** How many times an emoji is in a group. */
export interface EmojiCount {
  emoji: string;
  count: number;
}

/** A marker over the bar: one reaction, or several that would overlap. */
export interface ReactionGroup {
  /** Its center, in px from the bar's left edge. */
  x: number;
  /** The same position as a percentage of the bar (for `style.left`, so it follows the bar while it resizes). */
  left: number;
  /** The emoji the marker shows: the most repeated one; on a tie, the one that comes first in the video. */
  emoji: string;
  /** Its reactions, ordered by time. */
  reactions: Reaction[];
  /** Each emoji with how many there are, from the most repeated one (ties in the order they come in the video). */
  counts: EmojiCount[];
  /** What a screen reader says: «Reacción 👏 en 0:34» or «3 reacciones: 👏 2, ❤️ 1». */
  label: string;
}

/** `m:ss`, like the player's clock. */
function timeText(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

/** The emoji counts of reactions already ordered by time: most repeated first, ties by their first appearance. */
function countEmojis(reactions: readonly Reaction[]): EmojiCount[] {
  const counts = new Map<string, number>();
  for (const reaction of reactions) counts.set(reaction.e, (counts.get(reaction.e) ?? 0) + 1);
  // a Map keeps insertion order (first appearance in the video) and `sort` is stable, so ties keep that order
  return [...counts].map(([emoji, count]) => ({ emoji, count })).sort((first, second) => second.count - first.count);
}

/** A group's final shape out of its reactions (ordered by time) and their positions in px. */
function buildGroup(reactions: Reaction[], positions: number[], barWidthPx: number): ReactionGroup {
  const x = positions.reduce((sum, position) => sum + position, 0) / positions.length;
  const counts = countEmojis(reactions);
  const [first] = reactions;
  const label =
    reactions.length === 1 && first
      ? `Reacción ${first.e} en ${timeText(first.t)}`
      : `${reactions.length} reacciones: ${counts.map(({ emoji, count }) => `${emoji} ${count}`).join(", ")}`;
  return { x, left: (x / barWidthPx) * 100, emoji: counts[0]?.emoji ?? "", reactions, counts, label };
}

/**
 * Groups the reactions that would overlap on the bar.
 *
 * Each one starts alone at its second; while two neighbouring markers are closer than `minGapPx`, the closest pair is
 * joined and the new marker sits at the mean of its reactions. That way a chain of close reactions ends up as one
 * marker even if its ends are far apart, and the markers left are never closer than `minGapPx`.
 *
 * @param reactions `meta.rx` (missing means none).
 * @param duration the video's duration in seconds; 0, unknown or infinite draws nothing (there is nowhere to put them).
 * @param barWidthPx the bar's real width in px; 0 (not laid out yet) draws nothing.
 * @param minGapPx the distance below which two markers overlap (the emoji's width).
 * @returns the markers, from left to right. A reaction past the end (a trimmed video) stays at the bar's right edge.
 */
export function groupReactions(
  reactions: readonly Reaction[] | null | undefined,
  duration: number,
  barWidthPx: number,
  minGapPx: number,
): ReactionGroup[] {
  if (!reactions?.length || !Number.isFinite(duration) || duration <= 0 || barWidthPx <= 0) return [];
  const ordered = [...reactions].sort((first, second) => first.t - second.t);
  const clusters = ordered.map((reaction) => {
    const position = (Math.min(Math.max(reaction.t, 0), duration) / duration) * barWidthPx;
    return { reactions: [reaction], positions: [position], x: position };
  });
  for (;;) {
    let closestIndex = -1;
    let closestGap = minGapPx;
    for (let index = 1; index < clusters.length; index++) {
      const gap = clusters[index]!.x - clusters[index - 1]!.x;
      if (gap < closestGap) {
        closestGap = gap;
        closestIndex = index;
      }
    }
    if (closestIndex < 0) break;
    const [left, right] = clusters.splice(closestIndex - 1, 2) as [(typeof clusters)[number], (typeof clusters)[number]];
    const positions = [...left.positions, ...right.positions];
    clusters.splice(closestIndex - 1, 0, {
      reactions: [...left.reactions, ...right.reactions],
      positions,
      x: positions.reduce((sum, position) => sum + position, 0) / positions.length,
    });
  }
  return clusters.map((cluster) => buildGroup(cluster.reactions, cluster.positions, barWidthPx));
}

/**
 * Where a group's popover starts (its `left`, in px of the box it lives in) so it is centered over the marker without
 * going past either edge.
 *
 * @param anchorCenterX the marker's center, in px of that box.
 * @param popoverWidth the popover's width in px.
 * @param boundsWidth the box's width in px (the player: `#pl` hides what goes past it).
 * @param marginPx the room left to each edge.
 * @returns the `left` in px; a popover wider than the box starts at the margin.
 */
export function placeReactionPopover(
  anchorCenterX: number,
  popoverWidth: number,
  boundsWidth: number,
  marginPx: number,
): number {
  const centered = anchorCenterX - popoverWidth / 2;
  return Math.max(marginPx, Math.min(centered, boundsWidth - popoverWidth - marginPx));
}
