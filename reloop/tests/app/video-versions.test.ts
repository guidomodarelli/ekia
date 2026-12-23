import { expect, it } from "vitest";
import { versionToCompare } from "../../web/src/app/lib/video-versions.ts";

const videos = [
  { vid: "v1", title: "Mate · v1", folder: null },
  { vid: "v2", title: "Mate v2", folder: null },
  { vid: "v10", title: "mate - v10", folder: null },
  { vid: "elsewhere", title: "Mate · v9", folder: "clientes" },
  { vid: "same-a", title: "clip.mp4", folder: null },
  { vid: "same-b", title: "clip.mp4", folder: null },
  { vid: "untitled-a", title: null, folder: null },
  { vid: "untitled-b", title: null, folder: null },
];

it.each<[base: string, expected: string | undefined, reason: string]>([
  ["v10", "v2", "the one right before, by number"],
  ["v2", "v1", "the one right before"],
  ["v1", "v2", "the next one when it is the first"],
  ["elsewhere", undefined, "nothing: the others are in another folder"],
  ["same-a", undefined, "nothing: equal titles do not say which is which"],
  ["untitled-a", undefined, "nothing: it has no title"],
  ["missing", undefined, "nothing: the video is not in the library"],
])("compares %s with %s (%s)", (base, expected) => {
  expect(
    versionToCompare(videos, base),
    "ERROR: Se compara con otra versión. POR QUÉ: Comparar abre directo la anterior. CÓMO: revisá versionToCompare en web/src/app/lib/video-versions.ts.",
  ).toBe(expected);
});
