/**
 * The wait of `findBy*` and `waitFor` (`tests/setup/testing-library-wait.ts`) covers the first mount of the app on a
 * busy machine, which goes over Testing Library's default 1000 ms.
 */
import { cleanup, render, screen } from "@testing-library/react";
import { useEffect, useState } from "react";
import { afterEach, expect, it } from "vitest";

/** Longer than Testing Library's default wait, shorter than the slowest first mount measured. */
const SLOW_FIRST_MOUNT_MS = 1_500;

function SlowPage() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setReady(true), SLOW_FIRST_MOUNT_MS);
    return () => clearTimeout(timer);
  }, []);
  return ready ? <a href="/v/1">Reel del lunes</a> : null;
}

afterEach(cleanup);

it("finds what a slow first mount draws after Testing Library's default wait", async () => {
  render(<SlowPage />);
  const link = await screen.findByRole("link", { name: "Reel del lunes" }).catch(() => null);
  expect(
    link,
    "ERROR: findByRole dejó de esperar antes de que la página terminara de dibujarse. POR QUÉ: con la máquina ocupada, el primer montaje de la app tarda más que la espera por defecto de Testing Library (1000 ms) y las pruebas fallan de forma intermitente. CÓMO: dejá tests/setup/testing-library-wait.ts en setupFiles (vitest.config.ts) y su asyncUtilTimeout por encima del montaje medido.",
  ).not.toBeNull();
});
