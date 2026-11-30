/** The page of ideas' pure logic: which ideas each filter shows, how many, and the tags typed in one box. */
import { describe, expect, it } from "vitest";
import type { Idea } from "../../web/src/app/api/queries/ideas.ts";
import {
  bodyPreview,
  countInFilter,
  hasRawIdeas,
  ideaName,
  ideasInFilter,
  parseTags,
  rawIdeaMark,
  tagsText,
} from "../../web/src/app/routes/ideas/ideas-model.ts";

const idea = (id: string, status: Idea["status"]): Idea => ({
  id,
  title: `Idea ${id}`,
  body: "",
  tags: [],
  status,
  raw: "",
  organizedAt: "2026-11-30T12:00:00.000Z",
  createdAt: "2026-11-30T12:00:00.000Z",
  updatedAt: "2026-11-30T12:00:00.000Z",
});

const rawIdea = (raw: string): Idea => ({ ...idea("r", "new"), title: "", raw, organizedAt: null });

describe("raw ideas", () => {
  it("names an idea by its title, or by the start of what the person said while it is raw", () => {
    expect(ideaName(idea("a", "new"))).toBe("Idea a");
    expect(ideaName(rawIdea("  un reel\nde luz  "))).toBe("un reel de luz");
    const long = "una idea muy larga ".repeat(10);
    expect(ideaName(rawIdea(long))).toBe(`${long.trim().slice(0, 60).trimEnd()}…`);
  });

  it("says whether any idea still waits for Claude", () => {
    expect(hasRawIdeas([idea("a", "new")])).toBe(false);
    expect(hasRawIdeas([idea("a", "new"), rawIdea("algo")])).toBe(true);
  });

  it("says «Ordenando…» only while Claude atento is on and can work, and «Sin ordenar» otherwise", () => {
    expect(rawIdeaMark({ enabled: true, listening: true, claude: "ready" })).toBe("Ordenando…");
    expect(rawIdeaMark({ enabled: true, working: true })).toBe("Ordenando…");
    expect(rawIdeaMark({ enabled: true, starting: true })).toBe("Ordenando…");
    expect(rawIdeaMark({ enabled: false, listening: true })).toBe("Sin ordenar");
    expect(rawIdeaMark({ enabled: true, listening: false })).toBe("Sin ordenar");
    expect(rawIdeaMark({ enabled: true, listening: true, claude: "needs_authorization" })).toBe("Sin ordenar");
    expect(rawIdeaMark(null)).toBe("Sin ordenar");
  });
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

  it("previews the first three lines with text of the detail, and says when there is more", () => {
    expect(bodyPreview("## 💡 La idea\n\n- uno\n- dos\n\n## 🎬 Cómo se vería\n- tres")).toEqual({
      preview: "## 💡 La idea\n\n- uno\n- dos",
      truncated: true,
    });
    expect(bodyPreview("Una línea\n\notra\n")).toEqual({ preview: "Una línea\n\notra\n", truncated: false });
  });
});
