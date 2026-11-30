/** The page of ideas' pure logic: which ideas each filter shows, how many, and the tags typed in one box. */
import { describe, expect, it } from "vitest";
import type { Idea } from "../../web/src/app/api/queries/ideas.ts";
import { countInFilter, ideasInFilter, parseTags, tagsText } from "../../web/src/app/routes/ideas/ideas-model.ts";

const idea = (id: string, status: Idea["status"]): Idea => ({
  id,
  title: `Idea ${id}`,
  body: "",
  tags: [],
  status,
  createdAt: "2026-11-30T12:00:00.000Z",
  updatedAt: "2026-11-30T12:00:00.000Z",
});

const IDEAS = [idea("a", "new"), idea("b", "done"), idea("c", "doing"), idea("d", "discarded")];

describe("ideasInFilter", () => {
  it("shows the new and the ones in progress by default, so the done ones never hide them", () => {
    expect(ideasInFilter(IDEAS, "active").map((one) => one.id)).toEqual(["a", "c"]);
  });

  it("shows only the done, only the discarded, or all of them", () => {
    expect(ideasInFilter(IDEAS, "done").map((one) => one.id)).toEqual(["b"]);
    expect(ideasInFilter(IDEAS, "discarded").map((one) => one.id)).toEqual(["d"]);
    expect(ideasInFilter(IDEAS, "all").map((one) => one.id)).toEqual(["a", "b", "c", "d"]);
  });

  it("counts each filter", () => {
    expect([countInFilter(IDEAS, "active"), countInFilter(IDEAS, "done"), countInFilter(IDEAS, "all")]).toEqual([
      2, 1, 4,
    ]);
  });
});

describe("parseTags", () => {
  it("splits by commas, trims, drops the empty ones and the repeated ones", () => {
    expect(parseTags(" público,  pymes ,,Reels, público ")).toEqual(["público", "pymes", "Reels"]);
    expect(parseTags("   ")).toEqual([]);
  });

  it("writes the tags back as the box shows them", () => {
    expect(tagsText(["público", "pymes"])).toBe("público, pymes");
  });
});
