/** «Copiar para Claude»: the video's feedback (`GET /api/feedback/<vid>`) as the text the person pastes in a chat. */
import { VIDEO_STATUS_LABELS, type VideoStatus } from "./video-meta.ts";

/** `GET /api/feedback/<vid>`: only the fields the text uses. */
export interface VideoFeedback {
  video: { title: string; url: string; skill_name?: string | null; status?: string | null };
  comments: {
    author: string;
    when: { at: string } | { from: string; to: string };
    where?: { pin: { x: number; y: number } } | null;
    drawings: string[];
    verdict?: "good" | "bad" | null;
    text?: string;
    resolved?: boolean;
    replies: { author: string; text: string }[];
  }[];
}

/**
 * The text Claude learns from: the video, its skill and status, and each comment with when, where, the drawings, good
 * or bad, whether it is resolved and its replies.
 *
 * @param feedback what Reloop answered.
 * @returns the text to copy.
 */
export function feedbackForClaude(feedback: VideoFeedback): string {
  const { video, comments } = feedback;
  const lines = [
    `Feedback de "${video.title}" (${video.url})`,
    `Skill: ${video.skill_name || "sin elegir"} · Estado: ${(video.status && VIDEO_STATUS_LABELS[video.status as VideoStatus]) || video.status || "sin estado"} · ${comments.length} comentarios`,
    "",
  ];
  comments.forEach((comment, index) => {
    const when = "at" in comment.when ? comment.when.at : `${comment.when.from} → ${comment.when.to}`;
    const details = [comment.author];
    if (comment.verdict) details.push(comment.verdict === "good" ? "✓ BIEN" : "✗ MAL");
    if (comment.where)
      details.push(`📍 x ${Math.round(comment.where.pin.x * 100)}% y ${Math.round(comment.where.pin.y * 100)}%`);
    if (comment.drawings.length) details.push(`dibujo: ${comment.drawings.join(", ")}`);
    if (comment.resolved) details.push("resuelto");
    lines.push(`${index + 1}. [${when}] ${details.join(" · ")}`, `   ${(comment.text || "").replace(/\n/g, "\n   ")}`);
    for (const reply of comment.replies) lines.push(`   ↳ ${reply.author}: ${reply.text}`);
  });
  return lines.join("\n");
}
