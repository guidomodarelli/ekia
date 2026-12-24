/**
 * Reloop Lite, the phone's version: `/lite` (Revisar), `/lite/guiones`, `/lite/historias` (stories by status),
 * `/lite/v/<id>` (a reel), `/lite/g/<id>` (a script) and `/lite/h/<id>` (a story). They share a frame without its own path (`LiteShell`: session, the phone's `<head>`, notices and sheets).
 * The phone's door (tools/phone.py) sends the phone to `/lite`.
 */
import { Outlet, createRoute } from "@tanstack/react-router";
import { rootRoute } from "../root.tsx";
import { ProductionPage } from "../production/production-page.tsx";
import { STORY_FILTERS, type StoryFilter } from "../stories/stories-model.ts";
import { HomePage } from "./home-page.tsx";
import { LiteShell } from "./lite-shell.tsx";
import { ReelPage } from "./reel-page.tsx";
import { ScriptPage } from "./script-page.tsx";
import { StoryPage } from "./story-page.tsx";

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

export const liteStoriesRoute = createRoute({
  getParentRoute: () => liteLayoutRoute,
  path: "/lite/historias",
  validateSearch: (search: Record<string, unknown>): { filter?: StoryFilter } => {
    const filter = STORY_FILTERS.find((option) => option.value === search.filter);
    return filter ? { filter: filter.value } : {};
  },
  component: function LiteStories() {
    return <HomePage tab="stories" />;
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

export const liteStoryRoute = createRoute({
  getParentRoute: () => liteLayoutRoute,
  path: "/lite/h/$id",
  component: function LiteStory() {
    const { id } = liteStoryRoute.useParams();
    return <StoryPage key={id} id={id} />;
  },
});

export const liteRouteTree = liteLayoutRoute.addChildren([
  createRoute({
    getParentRoute: () => liteLayoutRoute,
    path: "/lite/hoy",
    component: () => <ProductionPage section="today" lite />,
  }),
  createRoute({
    getParentRoute: () => liteLayoutRoute,
    path: "/lite/crear",
    component: () => <ProductionPage section="create" lite />,
  }),
  createRoute({
    getParentRoute: () => liteLayoutRoute,
    path: "/lite/proyectos",
    component: () => <ProductionPage section="projects" lite />,
  }),
  createRoute({
    getParentRoute: () => liteLayoutRoute,
    path: "/lite/memoria",
    component: () => <ProductionPage section="memory" lite />,
  }),
  liteReviewRoute,
  liteScriptsRoute,
  liteStoriesRoute,
  liteReelRoute,
  liteScriptRoute,
  liteStoryRoute,
]);
