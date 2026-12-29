// @vitest-environment node
/** Which videos a reference is made of, and when there is none. Every video here is made up. */
import { describe, expect, it } from "vitest";
import type { Outcome } from "../../web/src/comun/outcomes.ts";
import {
  daysCovered,
  MIN_COMPARABLE,
  referenceOf,
  type MeasuredVideo,
  type SalesState,
} from "../../web/src/comun/references.ts";

const guide =
  "ERROR: comparó números que no significan lo mismo. POR QUÉ: una mediana de videos distintos parece un resultado y no lo es. CÓMO: revisá comun/references.ts.";
const measured: Outcome = {
  platform: "instagram",
  account: "@planillas",
  distribution: "organic",
  publishedAt: "2026-12-01",
  capturedAt: "2026-12-08",
};
const video = (vid: string, values: Outcome, extra: Partial<MeasuredVideo> = {}): MeasuredVideo => ({
  vid,
  title: "Video " + vid,
  intent: "educar",
  format: "demo",
  seconds: 30,
  history: [{ revision: 1, savedAt: "2026-12-08T10:00:00.000Z", values: { ...measured, ...values } }],
  ...extra,
});
const peers = (views: readonly number[], values: Outcome = {}) =>
  views.map((count, index) => video(`p${index}`, { ...values, views: count }));
const link = (id: string) => `https://www.instagram.com/reel/${id}/?igsh=1`;
const at = (capturedAt: string, views: number, revision: number) => ({
  revision,
  savedAt: "",
  values: { ...measured, capturedAt, views },
});
const origin = (count: number) => ({
  origins: { inquiries: { kind: "code" as const, reference: "PLANILLA", count } },
});
const VIEWS = [100, 900, 300, 400, 200];

describe("La referencia de un video", () => {
  it("da la mediana de los comparables, con cuántos son y entre qué números", () => {
    const reference = referenceOf(video("own", { views: 450, saves: 9 }), [
      ...peers(VIEWS),
      video("p5", { views: 500 }),
    ])!;
    expect(reference.metrics).toEqual([
      { metric: "views", value: 450, median: 350, lowest: 100, highest: 900, videos: 6 },
    ]);
    expect(reference).toMatchObject({ intent: "educar", format: "demo", days: 7, missing: [], leftOut: [] });
    expect(reference.videos).toHaveLength(6);
    // nobody has this one: it is told, never compared
    expect(reference.unmatched).toEqual([{ metric: "saves", videos: 0 }]);
  });

  it.each<[string, Outcome, Partial<MeasuredVideo>, object]>([
    ["otra red", { platform: "tiktok" }, {}, { field: "platform", told: true }],
    ["otra cuenta", { account: "otra" }, {}, { field: "account", told: true }],
    ["un anuncio", { distribution: "paid" }, {}, { field: "distribution", told: true }],
    ["los dos sin separar", { distribution: "mixed" }, {}, { field: "distribution", told: true }],
    ["otra antigüedad", { capturedAt: "2026-12-29" }, {}, { field: "days", told: true }],
    ["un tramo que empezó después", { from: "2026-12-04" }, {}, { field: "days", told: false }],
    ["otro propósito", {}, { intent: "vender" }, { field: "intent", told: true }],
    ["un video sin guion", {}, { intent: undefined as never }, { field: "intent", told: false }],
    ["otro formato", {}, { format: "historia" }, { field: "format", told: true }],
  ])("deja afuera %s y dice por qué", (_what, values, extra, reason) => {
    const reference = referenceOf(video("own", { views: 450 }), [
      ...peers(VIEWS),
      video("x", { views: 9_000_000, ...values }, extra),
    ])!;
    expect(reference.metrics[0], `${guide}`).toMatchObject({ median: 300, videos: 5 });
    expect(reference.leftOut).toEqual([{ ...reason, count: 1 }]);
  });

  it("sin los suficientes no compara ningún número", () => {
    const few = referenceOf(video("own", { views: 450 }), peers(VIEWS.slice(1)))!;
    expect([few.videos.length, few.metrics, few.unmatched], `${guide}`).toEqual([MIN_COMPARABLE - 1, [], []]);
    const alone = referenceOf(video("own", { views: 450 }), [])!;
    expect([alone.videos, alone.metrics]).toEqual([[], []]);
    expect(referenceOf(video("own", {}, { history: [] }), peers(VIEWS))).toBeNull();
  });

  it("dice qué falta en este video antes de buscar otros", () => {
    const { distribution: _distribution, ...unsaid } = measured;
    const own = video("own", {}, { format: "" });
    own.history[0]!.values = { ...unsaid, views: 450 };
    const reference = referenceOf(own, peers(VIEWS))!;
    expect(reference.missing).toEqual(["distribution", "format"]);
    expect([reference.videos, reference.metrics, reference.leftOut], `${guide}`).toEqual([[], [], []]);
  });

  it("elige la medición de cada video más cercana en días, nunca una corregida", () => {
    const [first, ...rest] = peers(VIEWS);
    const early: Outcome = { ...measured, capturedAt: "2026-12-07", views: 310 };
    const later: Outcome = { ...measured, capturedAt: "2026-12-28", views: 8000 };
    first!.history = [
      { revision: 4, savedAt: "", values: later },
      { revision: 3, savedAt: "", values: early, corrects: 2 },
      { revision: 2, savedAt: "", values: { ...measured, views: 5 } },
      { revision: 1, savedAt: "", values: { ...measured, capturedAt: "2026-12-02", views: 2 } },
    ];
    const reference = referenceOf(video("own", { views: 450 }), [first!, ...rest])!;
    expect(reference.videos[0]).toMatchObject({ vid: "p0", days: 6 });
    expect(reference.metrics[0], `${guide}`).toMatchObject({ median: 310, lowest: 200, highest: 900 });
  });

  it("entre dos mediciones que sirven, elige la más cercana aunque no sea la última ni la primera", () => {
    const own = video("own", { capturedAt: "2026-12-21", views: 1 });
    const several = video(
      "x",
      {},
      {
        history: [at("2026-12-24", 3, 3), at("2026-12-20", 2, 2), at("2026-12-17", 1, 1)],
      },
    );
    expect(referenceOf(own, [several])!.videos, `${guide}`).toEqual([{ vid: "x", title: "Video x", days: 19 }]);
  });

  it("no junta porcentajes de bases distintas, monedas distintas ni duraciones muy distintas", () => {
    const own = video("own", {
      ctr: 2,
      bases: { ctr: "views" },
      conversion: 1,
      costPerCustomer: 10,
      currency: "ARS",
      completion: 40,
      initialRetention: 60,
    });
    const others = VIEWS.map((_count, index) =>
      video(
        `p${index}`,
        {
          ctr: 3,
          bases: { ctr: index ? "views" : "impressions" },
          conversion: 1,
          costPerCustomer: 1,
          currency: index ? "ARS" : "USD",
          completion: 20,
          initialRetention: 50,
        },
        { seconds: index ? 40 : 90 },
      ),
    );
    const reference = referenceOf(own, others)!;
    expect(
      reference.metrics.map(({ metric }) => metric),
      `${guide}`,
    ).toEqual(["initialRetention"]);
    expect(reference.unmatched).toEqual([
      { metric: "completion", videos: 4 },
      { metric: "ctr", videos: 4 },
      // nobody told over what
      { metric: "conversion", videos: 0 },
      { metric: "costPerCustomer", videos: 4 },
    ]);
    expect(reference.differences.seconds).toEqual([30, 90]);
  });

  it("compara solo las consultas que vinieron del video, y un cero no necesita prueba", () => {
    const others = [
      ...[1, 2, 3, 4].map((count, index) => video(`p${index}`, { inquiries: 9, ...origin(count) })),
      video("p4", { inquiries: 0 }),
      video("late", { inquiries: 900 }),
    ];
    const reference = referenceOf(video("own", { inquiries: 7, ...origin(5) }), others)!;
    expect(reference.metrics, `${guide}`).toEqual([
      { metric: "inquiries", value: 5, median: 2, lowest: 0, highest: 4, videos: 5 },
    ]);
    const unknown = referenceOf(video("own", { inquiries: 7, conversions: 0 }), others)!;
    expect([unknown.metrics, unknown.unattributed], `${guide}`).toEqual([[], ["inquiries"]]);
  });

  it.each<[string, Outcome, SalesState]>([
    [
      "pocas vistas y una consulta con origen",
      { views: 12, inquiries: 4, origins: { inquiries: { kind: "link", reference: "enlace-1", count: 1 } } },
      "met",
    ],
    [
      "una venta con origen y consultas sin él",
      { inquiries: 4, conversions: 1, origins: { conversions: { kind: "report", reference: "Informe", count: 1 } } },
      "met",
    ],
    ["muchas vistas y consultas posteriores sin referencia", { views: 90_000, inquiries: 40 }, "unattributed"],
    ["ninguna consulta", { views: 90_000, inquiries: 0 }, "none"],
    ["nadie las contó", { views: 90_000, saves: 900 }, "unmeasured"],
  ])("en un video para vender: %s", (_what, values, sales) => {
    expect(referenceOf(video("own", values, { intent: "vender" }), [])!.sales, `${guide}`).toBe(sales);
    expect(referenceOf(video("own", values), [])!.sales).toBeNull();
  });

  it("cuenta una sola vez cada publicación y nunca la propia", () => {
    const reference = referenceOf(video("own", { views: 450, publication: link("own") }), [
      ...peers(VIEWS),
      video("copy", { views: 450, publication: "https://instagram.com/reel/own" }),
      video("once", { views: 300, publication: link("a") }),
      video("twice", { views: 300, publication: link("a") }),
    ])!;
    expect(reference.videos).toHaveLength(6);
    expect(reference.leftOut, `${guide}`).toEqual([{ field: "publication", told: true, count: 2 }]);
  });

  it("cuenta el cero como un número y dice qué no es igual entre los comparados", () => {
    const others = peers(VIEWS, { shares: 0, audience: "Nuevos", campaign: "Verano" });
    delete others[0]!.history[0]!.values.audience;
    delete others[1]!.seconds;
    const reference = referenceOf(video("own", { shares: 3, audience: "Nuevos" }), [
      ...others,
      video("x", { shares: 9, audience: "Clientes" }),
    ])!;
    expect(reference.metrics).toEqual([{ metric: "shares", value: 3, median: 0, lowest: 0, highest: 0, videos: 5 }]);
    expect(reference.leftOut).toEqual([{ field: "audience", told: true, count: 1 }]);
    expect(reference.differences).toEqual({
      seconds: null,
      field: { campaign: ["Verano"], audience: ["Nuevos"] },
      untold: 1,
    });
  });
});

it.each<[Outcome, number | undefined]>([
  [{ publishedAt: "2026-12-01", capturedAt: "2026-12-08" }, 7],
  [{ publishedAt: "2026-12-01", from: "2026-12-01", to: "2026-12-04", capturedAt: "2026-12-08" }, 3],
  [{ publishedAt: "2026-12-01", from: "2026-12-02", to: "2026-12-04" }, undefined],
  [{ publishedAt: "2026-12-01" }, undefined],
  [{ capturedAt: "2026-12-08" }, undefined],
])("knows how long the numbers cover: %j", (values, days) => {
  expect(daysCovered(values)).toBe(days);
});
