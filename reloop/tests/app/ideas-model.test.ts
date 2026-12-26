/** The page of ideas' pure logic: which ideas each filter shows, how many, and the tags typed in one box. */
import { describe, expect, it } from "vitest";
import type { Idea } from "../../web/src/app/api/queries/ideas.ts";
import {
  awaitsClaude,
  bodyPreview,
  chatWaitText,
  countInFilter,
  hasIdeasWaitingForClaude,
  ideaAsScriptIdea,
  ideaRelations,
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
  messages: [],
  links: [],
  merges: [],
  createdAt: "2026-11-30T12:00:00.000Z",
  updatedAt: "2026-11-30T12:00:00.000Z",
});

const rawIdea = (raw: string): Idea => ({ ...idea("r", "new"), title: "", raw, organizedAt: null });
const withMessages = (...authors: ("person" | "claude")[]): Idea => ({
  ...idea("m", "new"),
  messages: authors.map((author, index) => ({ id: `m${index}`, author, text: "…", at: "2026-11-30T12:00:00.000Z" })),
});

describe("raw ideas", () => {
  it("goes to a script with everything the person said", () => {
    expect(
      ideaAsScriptIdea(rawIdea("Errores al grabar.\n\nMostrar uno real.")),
      "ERROR: El guion no recibe la idea entera. POR QUÉ: Claude escribiría sin lo que la persona contó. CÓMO: ideaAsScriptIdea (ideas-model.ts) devuelve el texto tal cual si la idea está sin ordenar.",
    ).toBe("Errores al grabar.\n\nMostrar uno real.");
  });

  it("names an idea by its title, or by the start of what the person said while it is raw", () => {
    expect(ideaName(idea("a", "new"))).toBe("Idea a");
    expect(ideaName(rawIdea("  un reel\nde luz  "))).toBe("un reel de luz");
    const long = "una idea muy larga ".repeat(10);
    expect(ideaName(rawIdea(long))).toBe(`${long.trim().slice(0, 60).trimEnd()}…`);
  });

  it("says whether any idea still waits for Claude: raw, or with a message of the person not answered", () => {
    expect(hasIdeasWaitingForClaude([idea("a", "new")])).toBe(false);
    expect(hasIdeasWaitingForClaude([idea("a", "new"), rawIdea("algo")])).toBe(true);
    expect(hasIdeasWaitingForClaude([withMessages("person")])).toBe(true);
    expect(hasIdeasWaitingForClaude([withMessages("person", "claude")])).toBe(false);
  });

  it("says «Ordenando…» only while Faro is on and can work, and «Sin ordenar» otherwise", () => {
    expect(rawIdeaMark({ enabled: true, listening: true, claude: "ready" })).toBe("Ordenando…");
    expect(rawIdeaMark({ enabled: true, working: true })).toBe("Ordenando…");
    expect(rawIdeaMark({ enabled: true, starting: true })).toBe("Ordenando…");
    expect(rawIdeaMark({ enabled: false, listening: true })).toBe("Sin ordenar");
    expect(rawIdeaMark({ enabled: true, listening: false })).toBe("Sin ordenar");
    expect(rawIdeaMark({ enabled: true, listening: true, claude: "needs_authorization" })).toBe("Sin ordenar");
    expect(rawIdeaMark(null)).toBe("Sin ordenar");
  });
});

describe("the conversation with Claude", () => {
  it("waits for Claude while the last message is the person's", () => {
    expect(awaitsClaude(idea("a", "new"))).toBe(false);
    expect(awaitsClaude(withMessages("person"))).toBe(true);
    expect(awaitsClaude(withMessages("person", "claude"))).toBe(false);
    expect(awaitsClaude(withMessages("person", "claude", "person"))).toBe(true);
  });

  it("distingue el interruptor apagado, la conexión y la sesión necesaria para editar", () => {
    expect(chatWaitText({ enabled: true, listening: true, claude: "ready" })).toBe("Faro está editando…");
    expect(chatWaitText({ enabled: true, working: true })).toBe("Faro está editando…");
    expect(chatWaitText({ enabled: true, starting: true })).toBe("Faro está editando…");
    expect(chatWaitText({ enabled: true, listening: false })).toContain("no está corriendo");
    expect(chatWaitText({ enabled: true, listening: true, provider: "codex", codex: "needs_authorization" })).toContain(
      "codex login",
    );
    for (const off of [{ enabled: false }, null])
      expect(chatWaitText(off)).toBe("Faro está apagado: prendelo para que te responda.");
  });
});

describe("ideaRelations", () => {
  it("shows each link on both ideas: the mother and its variants, and the related ones from either side", () => {
    const mother = idea("m", "new");
    const variant = {
      ...idea("v", "new"),
      links: [
        { id: "m", kind: "variant" as const },
        { id: "x", kind: "related" as const },
      ],
    };
    const cousin = idea("x", "done");
    const gone = { ...idea("g", "new"), links: [{ id: "deleted", kind: "related" as const }] };
    const all = [mother, variant, cousin, gone];
    expect(ideaRelations(variant, all)).toEqual({ mother, variants: [], related: [cousin] });
    expect(ideaRelations(mother, all)).toEqual({ mother: null, variants: [variant], related: [] });
    expect(ideaRelations(cousin, all)).toEqual({ mother: null, variants: [], related: [variant] });
    // a link to an idea that is not there is not shown
    expect(ideaRelations(gone, all)).toEqual({ mother: null, variants: [], related: [] });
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
