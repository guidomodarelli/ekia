/**
 * The shared `Markdown` (web/src/ui/markdown.tsx), rendered for real: what Claude writes in Markdown (the detail of an
 * idea) reads as titles, lists, emphasis, code, quotes, tables and links, and nothing in it can run or load anything:
 * raw HTML stays text, a link opens only `http`, `https` or `mailto` (in another tab), and an image shows its words.
 */
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Markdown } from "../../web/src/ui/markdown.tsx";

afterEach(() => cleanup());

const IDEA_BODY = [
  "## 💡 La idea",
  "- Mostrar en un mismo video **tres pedidos** y _cómo_ cambia el resultado",
  "  - anidada: con `prompt` corto",
  "",
  "### 🎬 Cómo se vería",
  "1. Pedido vago",
  "2. Pedido claro",
  "",
  "> Ojo con el audio",
  "",
  "---",
  "",
  "```",
  "const take = 1;",
  "```",
  "",
  "| Versión | Gancho |",
  "| --- | --- |",
  "| A | ¿Te pasa? |",
].join("\n");

describe("Markdown", () => {
  it("renders titles (the top one a level under the section's), lists, emphasis, code, quotes and tables", () => {
    const { container } = render(<Markdown>{IDEA_BODY}</Markdown>);
    expect(screen.getByRole("heading", { level: 3, name: "💡 La idea" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 4, name: "🎬 Cómo se vería" })).toBeTruthy();
    const [bullets, numbered] = screen.getAllByRole("list").filter((list) => list.parentElement?.tagName !== "LI");
    expect(bullets?.tagName).toBe("UL");
    expect(within(bullets!).getAllByRole("list")).toHaveLength(1);
    expect(numbered?.tagName).toBe("OL");
    expect(
      within(numbered!)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual(["Pedido vago", "Pedido claro"]);
    expect(container.querySelector("strong")?.textContent).toBe("tres pedidos");
    expect(container.querySelector("em")?.textContent).toBe("cómo");
    expect(container.querySelector("li code")?.textContent).toBe("prompt");
    expect(container.querySelector("pre code")?.textContent).toBe("const take = 1;\n");
    expect(container.querySelector("blockquote")?.textContent?.trim()).toBe("Ojo con el audio");
    expect(screen.getByRole("separator")).toBeTruthy();
    const table = screen.getByRole("table");
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((cell) => cell.textContent),
    ).toEqual(["Versión", "Gancho"]);
    expect(table.parentElement?.className).toMatch(/overflow-x-auto/);
  });

  it("opens http, https and mailto links in another tab without handing it this page", () => {
    render(<Markdown>{"[guía](https://example.com/guia) y [escribime](mailto:hola@example.com)"}</Markdown>);
    const guide = screen.getByRole("link", { name: "guía" });
    expect(guide.getAttribute("href")).toBe("https://example.com/guia");
    expect(guide.getAttribute("target")).toBe("_blank");
    expect(guide.getAttribute("rel")).toBe("noopener noreferrer");
    expect(screen.getByRole("link", { name: "escribime" }).getAttribute("href")).toBe("mailto:hola@example.com");
  });

  it("leaves a javascript:, data: or relative link as plain text, not a link", () => {
    render(
      <Markdown>
        {"[uno](javascript:alert(1)) [dos](JaVaScRiPt:alert(2)) [tres](data:text/html,hola) [cuatro](/api/ideas)"}
      </Markdown>,
    );
    expect(screen.queryAllByRole("link")).toEqual([]);
    for (const word of ["uno", "dos", "tres", "cuatro"]) expect(screen.getByText(word)).toBeTruthy();
  });

  it("shows raw HTML as text: a <script> does not run and a tag is not an element", () => {
    const ran = { value: false };
    Object.assign(globalThis, { markdownScriptRan: ran });
    const { container } = render(
      <Markdown>
        {'<script>globalThis.markdownScriptRan.value = true</script>\n\nHola <b onclick="x()">negrita</b>'}
      </Markdown>,
    );
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("b")).toBeNull();
    expect(container.textContent).toContain("<script>globalThis.markdownScriptRan.value = true</script>");
    expect(container.textContent).toContain('<b onclick="x()">negrita</b>');
    expect(ran.value).toBe(false);
  });

  it("shows an image's alternative text instead of loading it", () => {
    const { container } = render(<Markdown>{"![una foto del set](https://example.com/foto.jpg)"}</Markdown>);
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByText("una foto del set")).toBeTruthy();
  });
});
