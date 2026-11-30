/**
 * Reloop Lite, the phone's version: `/lite` (Revisar), `/lite/guiones`, `/lite/v/<id>` (a reel) and `/lite/g/<id>` (a
 * script). They share a frame without its own path (`LiteShell`: session, the phone's `<head>`, notices and sheets).
 * The phone's door (tools/phone.py) sends the phone to `/lite`.
 */
import { Outlet, createRoute } from "@tanstack/react-router";
import { rootRoute } from "../root.tsx";
import { HomePage } from "./home-page.tsx";
import { LiteShell } from "./lite-shell.tsx";
import { ReelPage } from "./reel-page.tsx";
import { ScriptPage } from "./script-page.tsx";

export const liteLayoutRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: "lite",
  component: function LiteLayout() {
    return (
      <LiteShell>
        <Outlet />
      </LiteShell>
    );
  },
});

export const liteReviewRoute = createRoute({
  getParentRoute: () => liteLayoutRoute,
  path: "/lite",
  component: function LiteReview() {
    return <HomePage tab="review" />;
  },
});

export const liteScriptsRoute = createRoute({
  getParentRoute: () => liteLayoutRoute,
  path: "/lite/guiones",
  component: function LiteScripts() {
    return <HomePage tab="scripts" />;
  },
});

export const liteReelRoute = createRoute({
  getParentRoute: () => liteLayoutRoute,
  path: "/lite/v/$id",
  component: function LiteReel() {
    const { id } = liteReelRoute.useParams();
    // keyed: another video starts with a clean draft and player
    return <ReelPage key={id} id={id} />;
  },
});

export const liteScriptRoute = createRoute({
  getParentRoute: () => liteLayoutRoute,
  path: "/lite/g/$id",
  component: function LiteScript() {
    const { id } = liteScriptRoute.useParams();
    return <ScriptPage key={id} id={id} />;
  },
});

export const liteRouteTree = liteLayoutRoute.addChildren([
  liteReviewRoute,
  liteScriptsRoute,
  liteReelRoute,
  liteScriptRoute,
]);
