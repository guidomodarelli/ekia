/** The rules of the conversation about a document and what the page keeps of it for each one. */
import { beforeEach, describe, expect, it } from "vitest";
import { chatWaitText } from "../../web/src/app/document-chat/document-chat.tsx";
import {
  readDraft,
  readPosition,
  saveDraft,
  savePosition,
  withoutSent,
} from "../../web/src/app/document-chat/chat-draft.ts";
import {
  awaitedProvider,
  cancelledMessages,
  waitingMessages,
  type ChatMessage,
} from "../../web/src/comun/document-chat.ts";

const at = "2026-12-29T12:00:00.000Z";
const person = (id: string, extra: Partial<ChatMessage> = {}): ChatMessage => ({
  id,
  author: "person",
  text: id,
  at,
  provider: "claude",
  ...extra,
});
const faro = (id: string, answers?: string): ChatMessage => ({
  id,
  author: "claude",
  text: id,
  at,
  ...(answers ? { answers } : {}),
});
const ids = (messages: ChatMessage[]) => messages.map(({ id }) => id);

describe("what waits for an answer", () => {
  it("is what came after what Faro read", () => {
    expect(ids(waitingMessages([]))).toEqual([]);
    expect(ids(waitingMessages([person("a"), person("b"), faro("c", "a")]))).toEqual(["b"]);
    expect(ids(waitingMessages([person("a"), faro("c", "a"), person("b")]))).toEqual(["b"]);
    // an answer from before the messages said what they had read
    expect(ids(waitingMessages([person("a"), faro("c")]))).toEqual([]);
  });

  it("leaves out what was cancelled, which can be asked again until something else is asked", () => {
    const taken = person("a", { cancelled: true });
    expect(waitingMessages([taken])).toEqual([]);
    expect(ids(cancelledMessages([taken]))).toEqual(["a"]);
    expect(cancelledMessages([taken, person("b")])).toEqual([]);
  });

  it("waits for the assistant of the newest message", () => {
    expect(awaitedProvider([person("a"), person("b", { provider: "codex" })])).toBe("codex");
    expect(awaitedProvider([person("a"), faro("b", "a")])).toBeNull();
  });
});

it("distingue el interruptor apagado, la conexión y la sesión necesaria para contestar", () => {
  for (const response of [{ listening: true, claude: "ready" as const }, { working: true }, { starting: true }])
    expect(chatWaitText({ enabled: true, ...response })).toBe("Faro está contestando…");
  expect(chatWaitText({ enabled: true, listening: false })).toContain("no está corriendo");
  expect(chatWaitText({ enabled: true, listening: true, provider: "codex", codex: "needs_authorization" })).toContain(
    "codex login",
  );
  for (const off of [{ enabled: false }, null])
    expect(chatWaitText(off)).toBe("Faro está apagado. Prendelo para que te responda.");
});

describe("what stays with each document", () => {
  const idea = { kind: "ideas", id: "a" } as const;
  const script = { kind: "scripts", id: "a" } as const;
  beforeEach(() => sessionStorage.clear());

  it("never mixes two of them", () => {
    saveDraft(idea, { text: "de la idea", quote: "", unfolded: true });
    savePosition(script, 420.4);
    expect(readDraft(idea).text).toBe("de la idea");
    expect(readDraft(script)).toEqual({ text: "", quote: "", unfolded: false });
    expect([readPosition(idea), readPosition(script)]).toEqual([0, 420]);
  });

  it("empties what was sent and keeps what was written after", () => {
    const attempt = { id: "a", text: "uno", quote: "cita" };
    const draft = { text: "uno", quote: "cita", unfolded: true, attempt };
    expect(withoutSent(draft)).toMatchObject({ text: "", quote: "", unfolded: true, attempt: undefined });
    expect(withoutSent({ ...draft, text: "uno y dos" })).toMatchObject({ text: "uno y dos", quote: "" });
  });
});
