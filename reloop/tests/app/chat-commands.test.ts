/** The commands typed in the chat: what each one prepares, and that none loses what was written. */
import { describe, expect, it } from "vitest";
import { CHAT_COMMANDS, commandsFor, withCommand } from "../../web/src/app/document-chat/chat-commands.ts";

const names = (text: string) => commandsFor(text).map(({ name }) => name);
const byName = (name: string) => CHAT_COMMANDS.find((command) => command.name === name)!;
const EMPTY = { text: "", quote: "", unfolded: false };

describe("the commands of the chat", () => {
  it("are the nine of the chat, and only a word that starts with / looks for them", () => {
    const all = [
      "mejorar",
      "acortar",
      "simplificar",
      "gancho",
      "alternativas",
      "criticar",
      "promesa",
      "revisar",
      "comparar",
    ];
    expect(new Set(names("/"))).toEqual(new Set(all));
    expect(names("/a")).toEqual(["acortar", "alternativas"]);
    expect(names("/CRÍ")).toEqual(["criticar"]);
    for (const text of ["", "mejorar", "/mejorar el final", " /mejorar", "y/o", "/nada", "/\n"])
      expect({ text, names: names(text) }).toEqual({ text, names: [] });
  });

  it("prepare the request and its mode, and the person sends it", () => {
    expect(withCommand({ ...EMPTY, text: "/acor" }, byName("acortar"))).toMatchObject({
      mode: "edit",
      text: "Acortá esto sin perder la idea. ",
    });
    expect(withCommand({ ...EMPTY, text: "/gan" }, byName("gancho"))).toMatchObject({ mode: "explore" });
    expect(withCommand({ ...EMPTY, text: "/pro" }, byName("promesa"))).toMatchObject({ mode: "critique" });
    expect(withCommand({ ...EMPTY, text: "/rev" }, byName("revisar"))).toMatchObject({ mode: "review" });
  });

  it.each(["/archivo.txt", "/gan"])("preserves %s when the shortcut selects another command", (text) => {
    const draft = { ...EMPTY, text };
    expect(withCommand(draft, byName("comparar"))).toEqual(draft);
    expect(withCommand(draft, byName("revisar")).text).toBe(`Necesito otra lectura antes de seguir. ${text}`);
  });

  it("keep the draft and the selection, also when chosen twice", () => {
    const draft = { ...EMPTY, text: "con humor", quote: "la hora" };
    const once = withCommand(draft, byName("mejorar"));
    expect(once).toMatchObject({ text: "Mejorá esto. con humor", quote: "la hora" });
    expect(withCommand(once, byName("mejorar"))).toEqual(once);
    expect(withCommand({ ...EMPTY, text: "/comp" }, byName("comparar"))).toEqual(EMPTY);
    expect(withCommand(draft, byName("comparar"))).toEqual(draft);
  });
});
