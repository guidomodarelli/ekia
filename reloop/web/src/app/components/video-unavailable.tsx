import { Link } from "@tanstack/react-router";
import { VideoOff } from "lucide-react";
import { Button } from "../../ui/button.tsx";
import { EmptyState } from "../../ui/empty-state.tsx";
import { hasLocalWorkspace } from "../lib/device.ts";

/** A missing video may appear when an upload finishes. Keep the person in the current version of Reloop. */
export function VideoUnavailable({ lite = false, retry }: { lite?: boolean; retry: () => void }) {
  return (
    <main className="mx-auto flex min-h-svh max-w-lg items-center px-4 py-10">
      <EmptyState
        icon={<VideoOff />}
        title={<h1>Video no disponible</h1>}
        action={
          <div className="flex flex-wrap justify-center gap-2">
            <Button asChild>
              <Link to={lite ? "/lite" : "/biblioteca"}>Ir a la biblioteca</Link>
            </Button>
            {hasLocalWorkspace() ? (
              <Button variant="outline" asChild>
                {lite ? (
                  <Link to="/lite/guiones">Ver guiones</Link>
                ) : (
                  <Link to="/preproduction" hash="/all">
                    Ver guiones
                  </Link>
                )}
              </Button>
            ) : null}
            <Button variant="ghost" onClick={retry}>
              Volver a buscar
            </Button>
          </div>
        }
      >
        Puede que todavía no se haya subido o que se haya eliminado.
      </EmptyState>
    </main>
  );
}
