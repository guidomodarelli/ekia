/**
 * The app's real query client (`createAppQueryClient`) with the browser reporting "offline" (the real `offline` event
 * through TanStack's `onlineManager`): Reloop answers from the same computer, so a request must go out and succeed or
 * fail at once; it must never wait paused for a network that does not matter.
 */
import { MutationObserver, QueryObserver, onlineManager } from "@tanstack/react-query";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createAppQueryClient } from "../../web/src/app/api/query-client.ts";
import { startFakeReloop, type FakeReloop } from "./fake-reloop.ts";

/** How long a request may take before the test calls it "paused". */
const PAUSED_AFTER_MS = 500;

/** Resolves with `"paused"` when `work` has not finished by {@link PAUSED_AFTER_MS}. */
function orPaused<Value>(work: Promise<Value>): Promise<Value | "paused"> {
  return Promise.race([work, new Promise<"paused">((resolve) => setTimeout(() => resolve("paused"), PAUSED_AFTER_MS))]);
}

describe("createAppQueryClient with the browser offline", () => {
  let reloop: FakeReloop;
  let stopListening: () => void;

  beforeAll(async () => {
    reloop = await startFakeReloop({
      "GET /api/ping": { status: 200, body: { ok: true } },
      "PATCH /api/save": { status: 200, body: { saved: true } },
      "GET /api/broken": { status: 500, body: { error: "R2 no respondió" } },
    });
  });

  afterAll(async () => {
    await reloop.stop();
  });

  beforeEach(() => {
    // subscribing makes `onlineManager` listen to the window's `online`/`offline` events, as the app does
    stopListening = onlineManager.subscribe(() => {});
    window.dispatchEvent(new Event("offline"));
  });

  afterEach(() => {
    window.dispatchEvent(new Event("online"));
    stopListening();
  });

  async function get(path: string): Promise<unknown> {
    const response = await fetch(`${reloop.baseUrl}${path}`);
    if (!response.ok) throw new Error(`GET ${path} failed with ${response.status}`);
    return response.json();
  }

  it("runs with the browser really offline", () => {
    expect(
      onlineManager.isOnline(),
      "ERROR: el evento offline no llegó a onlineManager POR QUÉ: el test no probaría nada CÓMO: revisá que onlineManager escuche window",
    ).toBe(false);
  });

  it("sends a mutation at once and it succeeds", async () => {
    const client = createAppQueryClient();
    const observer = new MutationObserver(client, {
      mutationFn: async () => (await fetch(`${reloop.baseUrl}/api/save`, { method: "PATCH" })).json(),
    });
    expect(
      await orPaused(observer.mutate()),
      'ERROR: el guardado quedó en pausa con el navegador offline POR QUÉ: Reloop corre en la misma compu y el guardado se perdería al cerrar la página CÓMO: networkMode "always" en defaultOptions.mutations de createAppQueryClient',
    ).toEqual({ saved: true });
  });

  it("shows the error of a mutation that really fails, not paused", async () => {
    const client = createAppQueryClient();
    const observer = new MutationObserver(client, { mutationFn: () => get("/api/broken") });
    expect(
      await orPaused(observer.mutate().catch((error: Error) => error.message)),
      'ERROR: el guardado fallido quedó en pausa en vez de mostrar su error POR QUÉ: la persona no ve que no se guardó CÓMO: networkMode "always" en defaultOptions.mutations de createAppQueryClient',
    ).toBe("GET /api/broken failed with 500");
  });

  it("loads the data of a query", async () => {
    const client = createAppQueryClient();
    expect(
      await orPaused(client.fetchQuery({ queryKey: ["ping"], queryFn: () => get("/api/ping") })),
      'ERROR: la consulta quedó en pausa con el navegador offline POR QUÉ: la página abre sin datos CÓMO: networkMode "always" en defaultOptions.queries de createAppQueryClient',
    ).toEqual({ ok: true });
  });

  it("reports the error of a query that really fails at once", async () => {
    const client = createAppQueryClient();
    expect(
      await orPaused(
        client
          .fetchQuery({ queryKey: ["broken"], queryFn: () => get("/api/broken") })
          .catch((error: Error) => error.message),
      ),
      'ERROR: la consulta fallida quedó en pausa POR QUÉ: la pantalla no muestra su error CÓMO: networkMode "always" en defaultOptions.queries de createAppQueryClient',
    ).toBe("GET /api/broken failed with 500");
  });

  it("refetches the lists when the connection comes back", async () => {
    const client = createAppQueryClient();
    // QueryClientProvider mounts the client in the app: that is what listens to the connection coming back
    client.mount();
    let calls = 0;
    const observer = new QueryObserver(client, {
      queryKey: ["list"],
      queryFn: () => {
        calls += 1;
        return get("/api/ping");
      },
    });
    const unsubscribe = observer.subscribe(() => {});
    await new Promise((resolve) => setTimeout(resolve, 200));
    const callsBeforeReconnect = calls;
    window.dispatchEvent(new Event("online"));
    await new Promise((resolve) => setTimeout(resolve, 200));
    unsubscribe();
    client.unmount();
    expect(
      calls,
      'ERROR: la lista no se refrescó al volver la conexión POR QUÉ: networkMode "always" apaga refetchOnReconnect por defecto y la lista queda vieja CÓMO: dejá refetchOnReconnect: true en defaultOptions.queries de createAppQueryClient',
    ).toBeGreaterThan(callsBeforeReconnect);
  });
});
