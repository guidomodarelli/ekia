/**
 * What Reloop shows for an address that belongs to no page: inside the app (a route the router does not have) and as
 * `404.html` (what the server answers, with status 404, for any other address; it mounts this same app).
 */
import { Link } from "@tanstack/react-router";
import { Button } from "../../ui/button.tsx";

/**
 * The not-found page. «Ir a la biblioteca» goes with the router (the library is in the app).
 *
 * @returns the page.
 */
export function NotFoundPage() {
  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-3.5 px-4 py-8 text-center">
      <img src="/icon.svg" alt="" className="size-14 rounded-[14px]" />
      <h1 className="display-title text-[clamp(30px,8vw,44px)] leading-[1.05] [overflow-wrap:anywhere]">
        Esta página no existe
      </h1>
      <p className="max-w-[420px] text-[15px] leading-normal text-muted-foreground">
        La dirección no es de ninguna página de Reloop. Puede que la hayan sacado o que el link esté mal escrito.
      </p>
      <Button asChild variant="default" size="lg" className="mt-1.5">
        <Link to="/biblioteca">Ir a la biblioteca</Link>
      </Button>
    </main>
  );
}
