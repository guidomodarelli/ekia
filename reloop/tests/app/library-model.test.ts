/**
 * The library's rules, without the screen: which videos a view covers, its sections, the status filter with its
 * counts, the order of pinned videos and of the list's columns, the folder tree and the texts of an empty view. The
 * same rules the old page (`web/public/app.js`) had, now in `web/src/app/routes/library/library-model.ts`.
 */
import { describe, expect, it } from "vitest";
import type { Folder, LibraryVideo } from "../../web/src/app/api/queries/library.ts";
import {
  folderChain,
  folderDeleteText,
  libraryView,
  moveTargets,
  sortForList,
  statusCounts,
  videosInside,
} from "../../web/src/app/routes/library/library-model.ts";

function video(vid: string, extra: Partial<LibraryVideo> = {}): LibraryVideo {
  return { vid, title: `Video ${vid}`, created: "2026-11-01T10:00:00.000Z", status: null, ...extra };
}

const folders: Folder[] = [
  { id: "reels", name: "Reels" },
  { id: "clientes", name: "Clientes" },
  { id: "acme", name: "Acme", parent: "clientes" },
  { id: "viejos", name: "Anteriores", parent: "reels", old: true },
];

describe("libraryView", () => {
  const videos = [
    video("a", { folder: "reels", created: "2026-11-03T10:00:00.000Z", status: "review" }),
    video("b", { created: "2026-11-02T10:00:00.000Z" }),
    video("c", { created: "2026-11-04T10:00:00.000Z", pinnedAt: "2026-11-05T00:00:00.000Z" }),
    video("d", { folder: "acme", status: "approved" }),
    video("e", { folder: "viejos", status: "review" }),
    video("f", { folder: "no-existe" }),
  ];

  it("shows pinned videos, the folders and the loose videos on the library's home", () => {
    const view = libraryView({ videos, folders, folderId: null, query: "", statusFilter: "" });

    expect(
      view.kicker,
      "ERROR: La Biblioteca repite su nombre arriba del título. POR QUÉ: el menú ya lo marca. CÓMO: dejá `kicker` vacío en el inicio, en library-model.ts.",
    ).toBe("");
    expect(view.heading).toBe("Tus videos");
    expect(view.subtitle).toBe("6 VIDEOS");
    expect(view.folderRows).toEqual({ parentId: null, folders: [folders[0], folders[1]] });
    expect(view.sections.map((section) => [section.key, section.title, section.items.map((item) => item.vid)])).toEqual(
      [
        ["pin", "Fijados", ["c"]],
        ["loose", "Sin carpeta", ["b", "f"]], // a video in a folder that no longer exists is loose
      ],
    );
    expect(view.empty).toBeNull();
  });

  it("shows a folder's subfolders and its own videos, with its breadcrumbs", () => {
    const view = libraryView({ videos, folders, folderId: "clientes", query: "", statusFilter: "" });

    expect(view.kicker).toBe("Carpeta");
    expect(view.heading).toBe("Clientes");
    expect(view.breadcrumbs.map((folder) => folder.id)).toEqual(["clientes"]);
    expect(view.folderRows).toEqual({ parentId: "clientes", folders: [folders[2]] });
    expect(view.sections).toEqual([]);
    expect(view.subtitle).toBe("0 VIDEOS");
    expect(view.empty).toBeNull(); // it has a subfolder

    const sub = libraryView({ videos, folders, folderId: "acme", query: "", statusFilter: "" });
    expect(sub.kicker).toBe("Subcarpeta");
    expect(sub.breadcrumbs.map((folder) => folder.id)).toEqual(["clientes", "acme"]);
  });

  it("searches every folder by title, without the folders section", () => {
    const view = libraryView({ videos, folders, folderId: "reels", query: "  VIDEO a ", statusFilter: "" });

    expect(view.kicker).toBe("Búsqueda");
    expect(view.heading).toBe("“VIDEO a”");
    expect(view.folderRows).toBeNull();
    expect(view.sections.map((section) => section.items.map((item) => item.vid))).toEqual([["a"]]);
    expect(view.subtitle).toBe("1 RESULTADO");
  });

  it("filters by status the whole view, subfolders included except «Anteriores»", () => {
    const view = libraryView({ videos, folders, folderId: null, query: "", statusFilter: "review" });

    expect(view.sections.map((section) => [section.title, section.items.map((item) => item.vid)])).toEqual([
      ["Revisar", ["a"]],
    ]);
    expect(view.subtitle).toBe("1 VIDEO");

    const inOld = libraryView({ videos, folders, folderId: "viejos", query: "", statusFilter: "review" });
    expect(inOld.sections[0]?.items.map((item) => item.vid)).toEqual(["e"]); // inside Anteriores it does count
  });

  it("says why a view is empty", () => {
    expect(libraryView({ videos: [], folders: [], folderId: null, query: "", statusFilter: "" }).empty?.heading).toBe(
      "Todavía no hay videos",
    );
    expect(libraryView({ videos, folders, folderId: null, query: "zzz", statusFilter: "" }).empty?.heading).toBe(
      "No hay videos con ese nombre",
    );
    expect(libraryView({ videos, folders, folderId: null, query: "", statusFilter: "rejected" }).empty?.heading).toBe(
      "No hay videos con ese estado acá",
    );
    expect(libraryView({ videos, folders, folderId: "acme", query: "", statusFilter: "" }).empty).toBeNull();
    expect(libraryView({ videos: [], folders, folderId: "acme", query: "", statusFilter: "" }).empty?.heading).toBe(
      "Esta carpeta está vacía",
    );
  });

  it("treats an unknown folder as the library's home", () => {
    const view = libraryView({ videos, folders, folderId: "borrada", query: "", statusFilter: "" });

    expect(view.folder).toBeNull();
    expect(view.heading).toBe("Tus videos");
  });
});

describe("statusCounts", () => {
  it("counts each status filter over what the view covers", () => {
    const scope = [video("a", { status: "review" }), video("b"), video("c", { status: "review" })];

    expect(statusCounts(scope)).toEqual({
      "": 3,
      sin: 1,
      review: 2,
      redo: 0,
      rejected: 0,
      approved: 0,
    });
  });
});

describe("videosInside", () => {
  it("takes a folder's videos and its subfolders' ones, leaving out «Anteriores»", () => {
    const videos = [video("a", { folder: "reels" }), video("e", { folder: "viejos" }), video("d", { folder: "acme" })];

    expect(videosInside("reels", videos, folders).map((item) => item.vid)).toEqual(["a"]);
    expect(videosInside("clientes", videos, folders).map((item) => item.vid)).toEqual(["d"]);
    expect(videosInside("viejos", videos, folders).map((item) => item.vid)).toEqual(["e"]);
  });
});

describe("folderChain", () => {
  it("goes from the root down to the folder, and survives a loop in the data", () => {
    expect(folderChain("acme", folders).map((folder) => folder.id)).toEqual(["clientes", "acme"]);
    const loop: Folder[] = [
      { id: "x", name: "X", parent: "y" },
      { id: "y", name: "Y", parent: "x" },
    ];
    expect(folderChain("x", loop).length).toBeLessThanOrEqual(20);
  });
});

describe("sortForList", () => {
  const items = [
    video("a", { title: "beta", duration: 30, created: "2026-11-01T00:00:00.000Z" }),
    video("b", { title: "Alfa", duration: 10, created: "2026-11-03T00:00:00.000Z", pinnedAt: "2026-11-04T00:00:00Z" }),
    video("c", { title: "gama 10", duration: 20, created: "2026-11-02T00:00:00.000Z" }),
    video("d", { title: "gama 9", duration: 20, created: "2026-11-02T00:00:00.000Z" }),
  ];

  it("keeps the order it got for the usual one (date, newest first)", () => {
    expect(sortForList(items, { column: "fec", direction: -1 }, folders)).toBe(items);
  });

  it("sorts by a column, with the pinned videos on top and numbers in names compared as numbers", () => {
    expect(sortForList(items, { column: "nom", direction: 1 }, folders).map((item) => item.vid)).toEqual([
      "b",
      "a",
      "d",
      "c",
    ]);
    expect(sortForList(items, { column: "dur", direction: -1 }, folders).map((item) => item.vid)).toEqual([
      "b",
      "a",
      "c",
      "d",
    ]);
  });
});

describe("moveTargets", () => {
  it("lists the library and every folder with its depth, marking where all the videos already are", () => {
    const videos = [video("a", { folder: "acme" }), video("b", { folder: "acme" })];

    expect(moveTargets(["a", "b"], videos, folders)).toEqual([
      { folderId: null, name: "Biblioteca (sin carpeta)", depth: 0, current: false },
      { folderId: "reels", name: "Reels", depth: 0, current: false },
      { folderId: "viejos", name: "Anteriores", depth: 1, current: false },
      { folderId: "clientes", name: "Clientes", depth: 0, current: false },
      { folderId: "acme", name: "Acme", depth: 1, current: true },
    ]);
  });
});

describe("folderDeleteText", () => {
  it("says where the videos and subfolders go", () => {
    const videos = [video("a", { folder: "acme" }), video("b", { folder: "acme" })];

    expect(folderDeleteText(folders[2]!, videos, folders)).toBe(
      "Los 2 videos de adentro no se borran: vuelven a “Clientes”.",
    );
    expect(folderDeleteText(folders[1]!, videos, folders)).toBe(
      "Sus subcarpetas no se borran: suben a la Biblioteca, sin carpeta.",
    );
    expect(folderDeleteText(folders[0]!, [video("z", { folder: "reels" })], [folders[0]!])).toBe(
      "El video de adentro no se borra: vuelve a la Biblioteca, sin carpeta.",
    );
    expect(folderDeleteText({ id: "q", name: "Q" }, videos, folders)).toBe("Está vacía.");
  });
});
