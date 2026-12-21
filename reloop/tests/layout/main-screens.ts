/**
 * The registry of Reloop's main screens, for the rule «Lo principal primero» (`AGENTS.md`). Each entry says what the
 * screen is for, so the checks in `main-screens.test.ts` can measure it in Chromium:
 *
 * - `protagonist`: what the person comes to see or do. It must be in view with no scroll, at 1440x900 and at 390x844.
 * - `frequentTask`: the screen's most frequent task, with the most clicks it may take (what it costs today: it can go
 *   down, never up).
 * - `foldedFields`: where a fold or a panel holds something the person writes, to check that hiding it does not lose it.
 *
 * A route of `web/public/app-routes.json` with no entry here (and not in {@link EXEMPT_ROUTES}) fails the completeness
 * check: add the screen to {@link MAIN_SCREENS}.
 */
import type { Locator, Page } from "playwright-core";
import { FIXTURE_IDS, type ScreenFixture } from "./screen-fixtures.ts";

const { SCRIPT_ID, VIDEO_ID, STORY_ID } = FIXTURE_IDS;

/** What a screen is for and the data to show it with. */
export interface MainScreen {
  /** The route as `app-routes.json` writes it (`/v/$id`). */
  routePath: string;
  /** A concrete URL of that route. */
  url: string;
  /** Whose test data (`screen-fixtures.ts`) the screen shows. */
  fixture: ScreenFixture;
  /** What the person comes to see or do: a short sentence for the failure message. */
  protagonistIs: string;
  /** Finds the protagonist by role and accessible name (or by its text when it has no role). */
  protagonist: (page: Page) => Locator;
  frequentTask: {
    /** The task in the person's words. */
    description: string;
    /** The most clicks it may take: what it costs today. */
    maxClicks: number;
    /** Does the task (clicks, typing) and waits for its result; it throws when the result never comes. */
    run: (page: Page, asked: readonly string[]) => Promise<void>;
  };
  /** Something written inside a fold or a panel: writes it, hides it, shows it again and says what the field holds. */
  /** Floating surfaces (a dialog, a sheet) the screen opens: the icon-button check runs again with each one open. */
  openedSurfaces?: { description: string; open: (page: Page) => Promise<void> }[];
  foldedFields?: {
    description: string;
    run: (page: Page, asked: readonly string[]) => Promise<{ written: string; found: string }>;
  };
}

/** A route of the app that is not a main screen, and why. */
export interface ExemptRoute {
  routePath: string;
  reason: string;
}

/** The routes that are not main screens. */
export const EXEMPT_ROUTES: readonly ExemptRoute[] = [
  {
    routePath: "/prueba-app",
    reason: "es la página con la que el kit comprueba que la app arranca, sin contenido del usuario",
  },
  {
    routePath: "/prueba-app/error",
    reason: "es la página que falla a propósito para comprobar el aviso de error",
  },
];

/** How long a task may wait for its result: the machine is busy when the whole suite runs. */
const TASK_TIMEOUT_MS = 30_000;

const waitForUrl = (page: Page, fragment: string) =>
  page.waitForURL((url) => [url.pathname, url.search, url.hash].some((part) => part.includes(fragment)), {
    timeout: TASK_TIMEOUT_MS,
  });

const waitForRequest = async (asked: readonly string[], request: string) => {
  const deadline = Date.now() + TASK_TIMEOUT_MS;
  while (!asked.includes(request)) {
    if (Date.now() > deadline) throw new Error(`la tarea no terminó: la página nunca pidió ${request}`);
    await new Promise((wake) => setTimeout(wake, 50));
  }
};

const scriptLink = (page: Page) => page.getByRole("link", { name: /Cómo edito un reel en 10 minutos/ });

/** Production shares the same tasks on both devices; navigation remains inside Lite on the phone. */
function productionScreens(lite: boolean): MainScreen[] {
  const prefix = lite ? "/lite" : "";
  const today = lite ? "/lite/hoy" : "/";
  const listing = prefix + "/proyectos";
  const create = prefix + "/crear";
  const lessons = prefix + "/aprendizajes";
  return [
    {
      routePath: today,
      url: today,
      fixture: "production",
      protagonistIs: "el guion sugerido para grabar",
      protagonist: (page) => page.getByRole("heading", { level: 1, name: "Cómo edito un reel en 10 minutos" }),
      frequentTask: {
        description: "empezar a grabar el guion",
        maxClicks: 1,
        run: async (page) => {
          await page.getByRole("link", { name: "Grabar ahora" }).click();
          await waitForUrl(page, "record=1");
        },
      },
    },
    {
      routePath: create,
      url: create,
      fixture: "production",
      protagonistIs: "el campo para escribir o dictar el pedido",
      protagonist: (page) => page.getByRole("textbox", { name: "Tu pedido" }),
      frequentTask: {
        description: "pedir los guiones que entran en diez minutos",
        maxClicks: 1,
        run: async (page) => {
          await page.getByRole("textbox", { name: "Tu pedido" }).fill("Tengo diez minutos para grabar");
          await page.getByRole("button", { name: "Ver guiones" }).click();
          await page.getByRole("link", { name: "Grabar ahora" }).waitFor();
        },
      },
    },
    {
      routePath: listing,
      url: listing,
      fixture: "production",
      protagonistIs: "el proyecto que reúne las piezas",
      protagonist: scriptLink,
      frequentTask: {
        description: "abrir el proyecto",
        maxClicks: 1,
        run: async (page) => {
          await scriptLink(page).click();
          await page.getByRole("heading", { level: 1, name: "Cómo edito un reel en 10 minutos" }).waitFor();
        },
      },
      foldedFields: {
        description: "la preocupación del público",
        run: async (page) => {
          await scriptLink(page).click();
          const toggle = page.getByRole("button", { name: /Público y objetivo/ });
          await toggle.click();
          const input = page.getByLabel("¿Qué le preocupa?");
          const written = "Que no alcance el tiempo para grabar";
          await input.fill(written);
          await toggle.click();
          await toggle.click();
          return { written, found: await input.inputValue() };
        },
      },
    },
    {
      routePath: lessons,
      url: lessons,
      fixture: "production",
      protagonistIs: "el resultado de la pieza",
      protagonist: (page) => page.getByRole("button", { name: "Cargar resultados" }),
      frequentTask: {
        description: "abrir la medición del video",
        maxClicks: 1,
        run: async (page) => {
          await page.getByRole("button", { name: "Cargar resultados" }).click();
          await page.getByRole("dialog", { name: "Resultados" }).waitFor();
        },
      },
    },
  ];
}

/** Every main screen. */
export const MAIN_SCREENS: readonly MainScreen[] = [
  ...productionScreens(false),
  ...productionScreens(true),
  {
    routePath: "/biblioteca",
    url: "/biblioteca",
    fixture: "library",
    protagonistIs: "el primer video de la biblioteca",
    protagonist: (page) => page.getByRole("link", { name: /Reel del lunes/ }),
    frequentTask: {
      description: "abrir un video para revisarlo",
      maxClicks: 1,
      run: async (page) => {
        await page.getByRole("link", { name: /Reel del lunes/ }).click();
        await waitForUrl(page, `/v/${VIDEO_ID}`);
        await page.getByRole("heading", { level: 1, name: "Reel del lunes" }).waitFor({ state: "visible" });
      },
    },
    openedSurfaces: [
      {
        description: "el diálogo «Nueva carpeta» (un Dialog)",
        open: async (page) => {
          await page.getByRole("button", { name: "Nueva carpeta" }).first().click();
          await page.getByRole("dialog").waitFor({ state: "visible" });
        },
      },
    ],
  },
  {
    routePath: "/preproduction",
    url: "/preproduction",
    fixture: "scripts",
    protagonistIs: "las líneas del guion abierto",
    protagonist: (page) => page.getByRole("list", { name: "Tu guion" }),
    frequentTask: {
      description: "empezar a leer el guion para grabarlo",
      maxClicks: 1,
      run: async (page) => {
        await page.getByRole("button", { name: "Leer mientras grabo" }).click();
        // the reader is a dialog that was not in the page before the click
        await page.getByRole("dialog", { name: "Leer mientras grabo" }).waitFor({ state: "visible" });
      },
    },
    openedSurfaces: [
      {
        description: "la pestaña «Para grabar»",
        open: async (page) => {
          await page.getByRole("tab", { name: "Para grabar" }).click();
          await page.getByRole("tabpanel", { name: "Para grabar" }).waitFor({ state: "visible" });
        },
      },
    ],
    foldedFields: {
      description: "el otro gancho, plegado",
      run: async (page) => {
        const written = "Un gancho que escribí y plegué";
        const fold = page.getByRole("button", { name: "Otro gancho" });
        await fold.click();
        const box = page.getByRole("textbox", { name: "Gancho 2" });
        await box.fill(written);
        await box.blur();
        await fold.click(); // folds it
        await page.getByRole("tab", { name: "Idea y pedido" }).click();
        await page.getByRole("tab", { name: "Guion", exact: true }).click();
        await fold.click(); // unfolds it
        const reopened = await page
          .getByRole("textbox", { name: "Gancho 2" })
          .evaluate((field) => ("value" in field ? String(field.value) : (field.textContent ?? "")));
        return { written, found: reopened };
      },
    },
  },
  {
    routePath: "/ideas",
    url: "/ideas",
    fixture: "ideas",
    protagonistIs: "la lista de ideas",
    protagonist: (page) => page.getByRole("list", { name: "Tus ideas" }),
    frequentTask: {
      description: "anotar una idea",
      maxClicks: 2,
      run: async (page, asked) => {
        await page.getByRole("textbox", { name: "Tu idea" }).click();
        await page.getByRole("textbox", { name: "Tu idea" }).fill("Una idea nueva");
        await page.getByRole("button", { name: "Guardar idea" }).click();
        await waitForRequest(asked, "POST /api/ideas");
      },
    },
  },
  {
    routePath: "/series",
    url: "/series",
    fixture: "series",
    protagonistIs: "la primera serie",
    protagonist: (page) => page.getByRole("region", { name: "Objeciones de los clientes" }),
    frequentTask: {
      description: "pasar a escribir el guion de un episodio",
      maxClicks: 1,
      run: async (page) => {
        await page.getByRole("link", { name: "Crear guion" }).first().click();
        // the composer takes `?episode=` out of the address as soon as it reads it: the URL with it lasts a few
        // milliseconds and a slow machine misses it, so the page is told apart by its path and the episode by the composer
        await waitForUrl(page, "/preproduction");
        // the composer arrives knowing the episode it comes from
        await page.getByText("Desde el episodio: «Es caro»").waitFor({ state: "visible" });
      },
    },
  },
  {
    routePath: "/stories",
    url: "/stories",
    fixture: "stories",
    protagonistIs: "la primera historia",
    protagonist: (page) => page.getByRole("button", { name: "Abrir la historia «Mi día en el taller»" }),
    frequentTask: {
      description: "abrir una historia",
      maxClicks: 1,
      run: async (page) => {
        await page.getByRole("button", { name: "Abrir la historia «Mi día en el taller»" }).click();
        await page.getByRole("list", { name: "Pantallas de «Mi día en el taller»" }).waitFor({ state: "visible" });
      },
    },
  },
  {
    routePath: "/studio",
    url: "/studio",
    fixture: "studio",
    protagonistIs: "las historias armadas",
    protagonist: (page) => page.getByRole("heading", { name: "Tus historias" }),
    frequentTask: {
      description: "abrir una pieza armada para revisarla",
      maxClicks: 1,
      run: async (page) => {
        await page
          .getByRole("link", { name: /Detrás de escena/ })
          .first()
          .click();
        await waitForUrl(page, "e2222222222");
        // the piece's own content, not the «no existe» state a missing piece shows
        await page.getByRole("heading", { name: "Detrás de escena" }).waitFor({ state: "visible" });
      },
    },
  },
  {
    routePath: "/scale",
    url: "/scale",
    fixture: "scale",
    protagonistIs: "el proyecto abierto",
    protagonist: (page) => page.getByRole("heading", { level: 1, name: "Mate en 30 segundos" }),
    frequentTask: {
      description: "filtrar los videos del proyecto por tipo",
      maxClicks: 1,
      run: async (page) => {
        const filter = page.getByRole("button", { name: "Tu crudo cortado 1" });
        await filter.click();
        // the filter was not pressed before the click («Todo» was)
        await page.waitForFunction(
          () =>
            [...document.querySelectorAll("button[aria-pressed='true']")].some((pressed) =>
              pressed.textContent?.includes("Tu crudo cortado"),
            ),
          undefined,
          { timeout: TASK_TIMEOUT_MS },
        );
      },
    },
  },
  {
    routePath: "/v/$id",
    url: `/v/${VIDEO_ID}`,
    fixture: "video",
    protagonistIs: "el video",
    // the player's box, not its `<video>`: the controls lie over it on purpose
    protagonist: (page) => page.locator("video").first().locator(".."),
    frequentTask: {
      description: "dejar un comentario en el video",
      maxClicks: 2,
      run: async (page, asked) => {
        await page.getByRole("textbox", { name: "Comentario" }).click();
        await page.getByRole("textbox", { name: "Comentario" }).fill("Cortá el silencio");
        await page.getByRole("button", { name: /^Comentar en/ }).click();
        await waitForRequest(asked, `POST /api/comment/${VIDEO_ID}`);
      },
    },
  },
  {
    routePath: "/lite",
    url: "/lite",
    fixture: "lite",
    protagonistIs: "el primer video por revisar",
    protagonist: (page) => page.getByRole("button", { name: /Reel del lunes/ }),
    frequentTask: {
      description: "abrir un video para revisarlo",
      maxClicks: 1,
      run: async (page) => {
        await page.getByRole("button", { name: /Reel del lunes/ }).click();
        await waitForUrl(page, `/lite/v/${VIDEO_ID}`);
        await page.getByRole("heading", { level: 1, name: "Reel del lunes" }).waitFor({ state: "visible" });
      },
    },
  },
  {
    routePath: "/lite/guiones",
    url: "/lite/guiones",
    fixture: "lite",
    protagonistIs: "el primer guion por grabar",
    protagonist: (page) => page.getByRole("button", { name: /Cómo edito un reel/ }),
    frequentTask: {
      description: "abrir un guion",
      maxClicks: 1,
      run: async (page) => {
        await page.getByRole("button", { name: /Cómo edito un reel/ }).click();
        await waitForUrl(page, `/lite/g/${SCRIPT_ID}`);
        await page.getByRole("heading", { level: 1, name: /Cómo edito un reel/ }).waitFor({ state: "visible" });
      },
    },
  },
  {
    routePath: "/lite/historias",
    url: "/lite/historias",
    fixture: "lite",
    protagonistIs: "la primera historia",
    protagonist: (page) => page.getByRole("link", { name: /Mi día en el taller/ }),
    frequentTask: {
      description: "abrir una historia",
      maxClicks: 1,
      run: async (page) => {
        await page.getByRole("link", { name: /Mi día en el taller/ }).click();
        await waitForUrl(page, `/lite/h/${STORY_ID}`);
        await page.getByRole("heading", { level: 1, name: "Mi día en el taller" }).waitFor({ state: "visible" });
      },
    },
  },
  {
    routePath: "/lite/v/$id",
    url: `/lite/v/${VIDEO_ID}`,
    fixture: "lite",
    protagonistIs: "el video",
    protagonist: (page) => page.getByRole("button", { name: "Reproducir", exact: true }),
    frequentTask: {
      description: "dejar un comentario",
      maxClicks: 2,
      run: async (page, asked) => {
        await page.getByRole("textbox", { name: "Comentario" }).click();
        await page.getByRole("textbox", { name: "Comentario" }).fill("Cortá el silencio");
        await page.getByRole("button", { name: /^Comentar en/ }).click();
        await waitForRequest(asked, `POST /api/comment/${VIDEO_ID}`);
      },
    },
  },
  {
    routePath: "/lite/g/$id",
    url: `/lite/g/${SCRIPT_ID}`,
    fixture: "lite",
    protagonistIs: "el texto del guion",
    protagonist: (page) => page.getByText("Esto cambia todo."),
    frequentTask: {
      description: "empezar a leer el guion para grabarlo",
      maxClicks: 1,
      run: async (page) => {
        await page.getByRole("button", { name: "Leer mientras grabo" }).click();
        // the reader is a dialog that was not in the page before the click
        await page.getByRole("dialog", { name: "Leer mientras grabo" }).waitFor({ state: "visible" });
      },
    },
  },
  {
    routePath: "/lite/h/$id",
    url: `/lite/h/${STORY_ID}`,
    fixture: "lite",
    protagonistIs: "las pantallas de la historia",
    protagonist: (page) => page.getByRole("list", { name: "Pantallas de «Mi día en el taller»" }),
    frequentTask: {
      description: "copiar el texto de una pantalla para publicarla",
      maxClicks: 1,
      run: async (page) => {
        await page.getByRole("button", { name: "Copiar el texto de la pantalla 1" }).click();
        await page.getByText("Texto copiado").first().waitFor({ state: "visible" });
      },
    },
  },
];
