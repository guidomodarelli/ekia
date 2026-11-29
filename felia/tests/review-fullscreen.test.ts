/**
 * Tests of the video player's two fullscreens (`web/src/app/routes/video/player/fullscreen/`): «Llenar la ventana» and the browser's
 * «Pantalla completa», the rules between them and the notice when the browser does not grant its own.
 *
 * The controller runs with a fake of its own port to the browser (`BrowserFullscreenPort`, the project's edge): jsdom
 * has no Fullscreen API. `installReviewFullscreen` runs over jsdom's real DOM, where that API is missing, like in a
 * browser without it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createFullscreenController,
  type BrowserFullscreenPort,
  type FullscreenController,
} from "../web/src/app/routes/video/player/fullscreen/controller.ts";
import {
  WINDOW_FILL_BODY_CLASS,
  WINDOW_FILL_PLAYER_CLASS,
} from "../web/src/app/routes/video/player/fullscreen/dom-ports.ts";
import { installReviewFullscreen } from "../web/src/app/routes/video/player/fullscreen/install.ts";
import {
  browserFullscreenFailureMessage,
  fullscreenButtonsState,
  type BrowserFullscreenFailure,
  type FullscreenMode,
} from "../web/src/app/routes/video/player/fullscreen/messages.ts";

/** How the fake browser answers a fullscreen request. */
type BrowserAnswer = "enter" | "reject" | "ignore";

/** A browser whose fullscreen answers as told; `leave` is the person pressing Esc in the browser's fullscreen. */
class FakeBrowserFullscreen implements BrowserFullscreenPort {
  active = false;
  requests = 0;
  constructor(
    private readonly answer: BrowserAnswer,
    private readonly supported = true,
    private readonly onChange: () => void = () => {},
  ) {}
  isSupported = (): boolean => this.supported;
  isActive = (): boolean => this.active;
  request = (): Promise<void> => {
    this.requests++;
    if (this.answer === "reject") return Promise.reject(new Error("Permissions check failed"));
    if (this.answer === "ignore") return new Promise<void>(() => {});
    this.active = true;
    this.onChange();
    return Promise.resolve();
  };
  exit = async (): Promise<void> => {
    this.active = false;
    this.onChange();
  };
}

/** A controller over a fake browser, with what it reported. */
function setUp(answer: BrowserAnswer, supported = true) {
  const modes: FullscreenMode[] = [];
  const failures: BrowserFullscreenFailure[] = [];
  const windowFill: boolean[] = [];
  let controller: FullscreenController | null = null;
  const browser = new FakeBrowserFullscreen(answer, supported, () => controller?.syncBrowserState());
  controller = createFullscreenController({
    browser,
    windowFill: { apply: (on) => windowFill.push(on) },
    onModeChange: (mode) => modes.push(mode),
    onBrowserUnavailable: (reason) => failures.push(reason),
    wait: () => Promise.resolve(),
  });
  return { controller, browser, modes, failures, windowFill };
}

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {}); // the expected failures warn on the console
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("createFullscreenController: «Llenar la ventana»", () => {
  it("el botón entra y vuelve a salir, y avisa cada cambio de modo", async () => {
    const { controller, modes, windowFill } = setUp("enter");

    await controller.toggleWindow();
    expect(controller.mode()).toBe("window");
    await controller.toggleWindow();

    expect(controller.mode()).toBe("normal");
    expect(windowFill).toEqual([true, false]);
    expect(modes).toEqual(["window", "normal"]);
  });

  it("Esc sale del modo ventana y, sin él, no hace nada", async () => {
    const { controller } = setUp("enter");

    expect(controller.exitWindowOnEscape()).toBe(false);
    await controller.toggleWindow();

    expect(controller.exitWindowOnEscape()).toBe(true);
    expect(controller.mode()).toBe("normal");
  });

  it("desde la pantalla completa del navegador, la deja y queda llenando la ventana", async () => {
    const { controller, browser, modes } = setUp("enter");
    await controller.toggleBrowser();

    await controller.toggleWindow();

    expect(browser.active).toBe(false);
    expect(controller.mode()).toBe("window");
    expect(modes).toEqual(["browser", "window"]);
  });
});

describe("createFullscreenController: «Pantalla completa» del navegador", () => {
  it("entra y vuelve a salir con el mismo botón", async () => {
    const { controller, modes, failures } = setUp("enter");

    await controller.toggleBrowser();
    expect(controller.mode()).toBe("browser");
    await controller.toggleBrowser();

    expect(controller.mode()).toBe("normal");
    expect(modes).toEqual(["browser", "normal"]);
    expect(failures).toEqual([]);
  });

  it("desde el modo ventana, apenas entra apaga el modo ventana", async () => {
    const { controller, windowFill } = setUp("enter");
    await controller.toggleWindow();

    await controller.toggleBrowser();

    expect(controller.mode()).toBe("browser");
    expect(windowFill).toEqual([true, false]);
    await controller.toggleBrowser(); // Esc or the button: back to the normal size, not to the window one
    expect(controller.mode()).toBe("normal");
  });

  it.each<[BrowserAnswer, boolean, BrowserFullscreenFailure]>([
    ["enter", false, "unsupported"],
    ["reject", true, "rejected"],
    ["ignore", true, "ignored"],
  ])(
    "si el navegador no la da (%s, soportada: %s) avisa «%s» y no cae al modo ventana",
    async (answer, supported, reason) => {
      const { controller, failures, windowFill, modes } = setUp(answer, supported);

      await controller.toggleBrowser();

      expect(failures).toEqual([reason]);
      expect(controller.mode()).toBe("normal");
      expect(windowFill).toEqual([]);
      expect(modes).toEqual([]);
    },
  );

  it("si no la da estando en el modo ventana, el modo ventana sigue", async () => {
    const { controller, failures } = setUp("ignore");
    await controller.toggleWindow();

    await controller.toggleBrowser();

    expect(failures).toEqual(["ignored"]);
    expect(controller.mode()).toBe("window");
  });

  it("si la persona sale con el Esc del navegador, el modo vuelve a normal", async () => {
    const { controller, browser, modes } = setUp("enter");
    await controller.toggleBrowser();

    await browser.exit();

    expect(controller.mode()).toBe("normal");
    expect(modes).toEqual(["browser", "normal"]);
  });
});

describe("createFullscreenController: doble clic en el video", () => {
  it("desde el tamaño normal pide la del navegador y con otro doble clic vuelve", async () => {
    const { controller } = setUp("enter");

    await controller.toggleFromDoubleClick();
    expect(controller.mode()).toBe("browser");
    await controller.toggleFromDoubleClick();

    expect(controller.mode()).toBe("normal");
  });

  it.each<BrowserAnswer>(["reject", "ignore"])(
    "si el navegador no la da (%s), llena la ventana sin avisar",
    async (answer) => {
      const { controller, failures } = setUp(answer);

      await controller.toggleFromDoubleClick();

      expect(controller.mode()).toBe("window");
      expect(failures).toEqual([]);
    },
  );

  it("desde el modo ventana vuelve al tamaño normal sin pedir la del navegador", async () => {
    const { controller, browser } = setUp("enter");
    await controller.toggleWindow();

    await controller.toggleFromDoubleClick();

    expect(controller.mode()).toBe("normal");
    expect(browser.requests).toBe(0);
  });
});

describe("fullscreenButtonsState", () => {
  it("cada botón dice qué hace al tocarlo y se marca apretado en su modo", () => {
    expect(fullscreenButtonsState("normal")).toEqual({
      window: { label: "Llenar la ventana (V)", pressed: false },
      browser: { label: "Pantalla completa", pressed: false },
    });
    expect(fullscreenButtonsState("window").window).toEqual({ label: "Salir de llenar la ventana (V)", pressed: true });
    expect(fullscreenButtonsState("browser").browser).toEqual({ label: "Salir de pantalla completa", pressed: true });
  });
});

/** The video player: a player with its video, like the video page's, set up with `installReviewFullscreen`. */
function mountPlayer() {
  document.body.innerHTML = '<div id="pl"><video id="v"></video></div>';
  const player = document.querySelector<HTMLElement>("#pl");
  const video = document.querySelector<HTMLVideoElement>("#v");
  if (!player || !video) throw new Error("mountPlayer: falta #pl o #v");
  const modes: FullscreenMode[] = [];
  const labels: string[] = [];
  const notices: string[] = [];
  const { controller, dispose } = installReviewFullscreen({
    player,
    video,
    onModeChange: (mode, buttons) => {
      modes.push(mode);
      labels.push(buttons.window.label);
    },
    onBrowserUnavailable: (message) => notices.push(message),
  });
  return { controller, dispose, player, modes, labels, notices };
}

describe("installReviewFullscreen en el DOM real (sin Fullscreen API, como jsdom)", () => {
  it("pinta los botones al empezar y el modo ventana pone las clases del CSS en el reproductor y en <body>", async () => {
    const { controller, player, modes, labels } = mountPlayer();

    await controller.toggleWindow();
    expect(player.classList.contains(WINDOW_FILL_PLAYER_CLASS)).toBe(true);
    expect(document.body.classList.contains(WINDOW_FILL_BODY_CLASS)).toBe(true);
    controller.exitWindowOnEscape();

    expect(player.classList.contains(WINDOW_FILL_PLAYER_CLASS)).toBe(false);
    expect(document.body.classList.contains(WINDOW_FILL_BODY_CLASS)).toBe(false);
    expect(modes).toEqual(["normal", "window", "normal"]);
    expect(labels).toEqual(["Llenar la ventana (V)", "Salir de llenar la ventana (V)", "Llenar la ventana (V)"]);
  });

  it("sin Fullscreen API el botón avisa con un mensaje que manda al otro botón y no llena la ventana", async () => {
    const { controller, player, notices } = mountPlayer();

    await controller.toggleBrowser();

    expect(notices).toEqual([browserFullscreenFailureMessage("unsupported")]);
    expect(notices[0]).toContain("Llenar la ventana");
    expect(player.classList.contains(WINDOW_FILL_PLAYER_CLASS)).toBe(false);
  });

  it("al desmontarse (la página de React cambia sin recargar) saca el modo ventana y deja de escuchar al navegador", async () => {
    const { controller, dispose, player, modes } = mountPlayer();
    await controller.toggleWindow();

    dispose();
    document.dispatchEvent(new Event("fullscreenchange"));

    expect(player.classList.contains(WINDOW_FILL_PLAYER_CLASS)).toBe(false);
    expect(document.body.classList.contains(WINDOW_FILL_BODY_CLASS)).toBe(false);
    expect(modes).toEqual(["normal", "window"]);
  });

  it("sin Fullscreen API el doble clic llena la ventana sin avisar", async () => {
    const { controller, player, notices } = mountPlayer();

    await controller.toggleFromDoubleClick();

    expect(player.classList.contains(WINDOW_FILL_PLAYER_CLASS)).toBe(true);
    expect(notices).toEqual([]);
  });
});
