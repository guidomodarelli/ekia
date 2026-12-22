/** Shareable addresses keep every native editor, version and phone route available. */
import { useNavigate } from "@tanstack/react-router";
import type { ComponentProps } from "react";
import type { Asset } from "../../../comun/production/catalog.ts";
import { recordingHref } from "../recording/recording-links.ts";
import { scriptHash } from "../preproduction/script-view.ts";
import type { Focus } from "./project-model.ts";

export const sections = { today: "Hoy", create: "Crear", projects: "Tus piezas", memory: "Lo que Claude recuerda" };
export type Section = keyof typeof sections;
const paths = { today: "/", create: "/crear", projects: "/proyectos", memory: "/memoria" };

export function address(section: Section, lite: boolean, values: Record<string, string | undefined> = {}) {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(values)) if (value) params.set(name, value);
  const path = lite ? "/lite" + (section === "today" ? "/hoy" : paths[section]) : paths[section];
  return path + (params.size ? "?" + params.toString() : "");
}
export function assetHref(asset: Asset, lite: boolean) {
  const id = encodeURIComponent(asset.key.slice(asset.key.indexOf(":") + 1));
  switch (asset.kind) {
    case "video":
      return (lite ? "/lite/v/" : "/v/") + id;
    case "script":
      return lite ? "/lite/g/" + id : "/preproduction#" + scriptHash(id);
    case "story":
      return lite ? "/lite/h/" + id : "/stories?open=" + id;
    case "series":
      return "/series#series-" + id;
    case "idea":
      return "/ideas#idea-" + id;
    case "scale":
      return "/scale?p=" + id;
    case "piece":
      return "/studio#/pieza/" + id;
  }
}
export function focusHref(focus: Focus, lite: boolean) {
  const { asset, projectId, job } = focus;
  if (job) return address("projects", lite, { project: projectId, job: job.id });
  if (asset?.stage === "record") return recordingHref(asset.key.slice(7), lite);
  if (asset?.stage === "edit" || asset?.kind === "idea")
    return address("create", lite, {
      project: projectId,
      resource: asset.key,
      kind: asset.stage === "edit" ? "edit" : "script",
    });
  if (asset?.stage === "published" || (asset?.stage === "approved" && asset.kind !== "story"))
    return address("projects", lite, {
      project: projectId,
      measure: asset.stage === "published" ? asset.key : undefined,
    });
  if (asset) return assetHref(asset, lite);
  return address("projects", lite, { project: projectId });
}

/** Follow internal links with the app router, preserving native new-tab and copy-address gestures. */
export function LocalLink({ href, onClick, ...attributes }: ComponentProps<"a"> & { href: string }) {
  const navigate = useNavigate();
  return (
    <a
      {...attributes}
      href={href}
      onClick={(event) => {
        onClick?.(event);
        if (
          event.defaultPrevented ||
          event.button !== 0 ||
          event.ctrlKey ||
          event.metaKey ||
          event.shiftKey ||
          event.altKey
        )
          return;
        event.preventDefault();
        void navigate({ href });
      }}
    />
  );
}

export function currentResource(pathname: string, search: string, hash: string) {
  const pathId = pathname.match(/^\/(?:lite\/)?(v|g|h)\/([a-z0-9-]+)$/);
  if (pathId) return (pathId[1] === "v" ? "video:" : pathId[1] === "g" ? "script:" : "story:") + pathId[2];
  const params = new URLSearchParams(search);
  const fragment = hash.replace(/^#/, "");
  if (pathname === "/preproduction" && fragment.startsWith("/g/")) return "script:" + fragment.slice(3);
  if (pathname === "/studio" && fragment.startsWith("/pieza/")) return "piece:" + fragment.slice(7);
  if (pathname === "/stories" && params.get("open")) return "story:" + params.get("open");
  if (pathname === "/scale" && params.get("p")) return "scale:" + params.get("p");
  if (pathname === "/ideas" && fragment.startsWith("idea-")) return "idea:" + fragment.slice(5);
  if (pathname === "/series" && fragment.startsWith("series-")) return "series:" + fragment.slice(7);
  return "";
}
