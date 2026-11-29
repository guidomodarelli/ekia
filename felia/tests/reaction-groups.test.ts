/**
 * Tests of `web/src/comun/reaction-groups.ts`: how the reactions over the review bar (`/v/<id>`, `#marks`) are grouped
 * so that none is drawn on top of another, and where the popover of a group goes.
 */
import { describe, expect, it } from "vitest";
import { groupReactions, placeReactionPopover, type Reaction } from "../web/src/comun/reaction-groups.ts";
import { installCommon } from "../web/src/comun/install.ts";

/** A bar as wide as a desktop player and the gap the 16 px emojis need. */
const DESKTOP_BAR_PX = 800;
const MIN_GAP_PX = 22;

describe("groupReactions", () => {
  it("sin reacciones no hay grupos", () => {
    expect(groupReactions([], 60, DESKTOP_BAR_PX, MIN_GAP_PX)).toEqual([]);
    expect(groupReactions(undefined, 60, DESKTOP_BAR_PX, MIN_GAP_PX)).toEqual([]);
  });

  it("una sola reacción queda sola, en su segundo, con su emoji", () => {
    const [group, ...rest] = groupReactions([{ e: "👏", t: 30 }], 60, DESKTOP_BAR_PX, MIN_GAP_PX);

    expect(rest).toEqual([]);
    expect(group).toEqual({
      x: 400,
      left: 50,
      emoji: "👏",
      reactions: [{ e: "👏", t: 30 }],
      counts: [{ emoji: "👏", count: 1 }],
      label: "Reacción 👏 en 0:30",
    });
  });

  it("dos lejos quedan separadas", () => {
    const groups = groupReactions(
      [
        { e: "❤️", t: 50 },
        { e: "👏", t: 5 },
      ],
      60,
      DESKTOP_BAR_PX,
      MIN_GAP_PX,
    );

    expect(groups.map((group) => group.reactions)).toEqual([[{ e: "👏", t: 5 }], [{ e: "❤️", t: 50 }]]);
  });

  it("dos en el mismo segundo se juntan, con el emoji y el contador", () => {
    const groups = groupReactions(
      [
        { e: "👏", t: 34.8 },
        { e: "👏", t: 34.8 },
      ],
      60,
      DESKTOP_BAR_PX,
      MIN_GAP_PX,
    );

    expect(groups).toHaveLength(1);
    expect(groups[0]?.emoji).toBe("👏");
    expect(groups[0]?.counts).toEqual([{ emoji: "👏", count: 2 }]);
    expect(groups[0]?.label).toBe("2 reacciones: 👏 2");
  });

  it("una cadena de tres cerca termina en un solo grupo aunque la primera y la última estén lejos entre sí", () => {
    // 800 px for 80 s: 10 px per second, so 13 px between each and 26 px between the ends
    const groups = groupReactions(
      [
        { e: "👏", t: 10 },
        { e: "🔥", t: 11.3 },
        { e: "❤️", t: 12.6 },
      ],
      80,
      DESKTOP_BAR_PX,
      MIN_GAP_PX,
    );

    expect(groups).toHaveLength(1);
    expect(groups[0]?.reactions.map((reaction) => reaction.t)).toEqual([10, 11.3, 12.6]);
    expect(groups[0]?.x).toBeCloseTo(113);
  });

  it("los marcadores que quedan nunca se pisan", () => {
    const reactions: Reaction[] = Array.from({ length: 40 }, (_, index) => ({ e: "👏", t: index * 1.7 }));

    const groups = groupReactions(reactions, 68, DESKTOP_BAR_PX, MIN_GAP_PX);

    for (let index = 1; index < groups.length; index++) {
      expect(groups[index]!.x - groups[index - 1]!.x).toBeGreaterThanOrEqual(MIN_GAP_PX);
    }
    expect(groups.flatMap((group) => group.reactions)).toHaveLength(40);
  });

  it("con emojis distintos muestra el más repetido y, si empatan, el que llegó primero en el video", () => {
    const [mostRepeated] = groupReactions(
      [
        { e: "❤️", t: 20 },
        { e: "👏", t: 20.1 },
        { e: "👏", t: 20.2 },
      ],
      60,
      DESKTOP_BAR_PX,
      MIN_GAP_PX,
    );
    const [tied] = groupReactions(
      [
        { e: "👏", t: 20.5 },
        { e: "🔥", t: 20.4 },
        { e: "👏", t: 20.6 },
        { e: "🔥", t: 20.3 },
      ],
      60,
      DESKTOP_BAR_PX,
      MIN_GAP_PX,
    );

    expect(mostRepeated?.emoji).toBe("👏");
    expect(mostRepeated?.label).toBe("3 reacciones: 👏 2, ❤️ 1");
    expect(tied?.emoji).toBe("🔥");
    expect(tied?.counts).toEqual([
      { emoji: "🔥", count: 2 },
      { emoji: "👏", count: 2 },
    ]);
    expect(tied?.reactions.map((reaction) => reaction.t)).toEqual([20.3, 20.4, 20.5, 20.6]);
  });

  it("sin duración (0, desconocida o infinita) o sin barra medida no dibuja nada", () => {
    const reactions = [{ e: "👏", t: 3 }];

    expect(groupReactions(reactions, 0, DESKTOP_BAR_PX, MIN_GAP_PX)).toEqual([]);
    expect(groupReactions(reactions, Number.NaN, DESKTOP_BAR_PX, MIN_GAP_PX)).toEqual([]);
    expect(groupReactions(reactions, Number.POSITIVE_INFINITY, DESKTOP_BAR_PX, MIN_GAP_PX)).toEqual([]);
    expect(groupReactions(reactions, 60, 0, MIN_GAP_PX)).toEqual([]);
  });

  it("una reacción después del final (el video se recortó) queda en el borde de la barra", () => {
    const [group] = groupReactions([{ e: "👏", t: 75 }], 60, DESKTOP_BAR_PX, MIN_GAP_PX);

    expect(group?.left).toBe(100);
    expect(group?.label).toBe("Reacción 👏 en 1:15");
  });

  it("en la barra angosta del celu junta las que en la compu quedan separadas", () => {
    const reactions = [
      { e: "👏", t: 10 },
      { e: "❤️", t: 12 },
      { e: "🔥", t: 40 },
    ];

    expect(groupReactions(reactions, 60, DESKTOP_BAR_PX, MIN_GAP_PX)).toHaveLength(3);
    const phoneGroups = groupReactions(reactions, 60, 330, MIN_GAP_PX);
    expect(phoneGroups.map((group) => group.reactions.length)).toEqual([2, 1]);
    expect(phoneGroups[0]?.label).toBe("2 reacciones: 👏 1, ❤️ 1");
  });
});

describe("placeReactionPopover", () => {
  it("lo centra sobre el marcador cuando entra", () => {
    expect(placeReactionPopover(400, 120, 800, 8)).toBe(340);
  });

  it("no se sale por la izquierda ni por la derecha", () => {
    expect(placeReactionPopover(5, 120, 800, 8)).toBe(8);
    expect(placeReactionPopover(798, 120, 800, 8)).toBe(672);
  });

  it("si es más ancho que el video, arranca en el margen", () => {
    expect(placeReactionPopover(100, 400, 300, 8)).toBe(8);
  });
});

describe("installCommon", () => {
  it("deja groupReactions y placeReactionPopover en la ventana para review.html", () => {
    installCommon(window);

    expect(window.groupReactions([{ e: "👏", t: 1 }], 2, 100, MIN_GAP_PX)[0]?.left).toBe(50);
    expect(window.placeReactionPopover(5, 50, 100, 8)).toBe(8);
  });
});
