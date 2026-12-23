/** An in-place launcher with a keyboard shortcut. The draft stays with its source, including when closed. */
import { useLocation, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Camera, NotebookPen, Send } from "lucide-react";
import { Button } from "../../../ui/button.tsx";
import { Dialog, Sheet } from "../../../ui/dialog.tsx";
import { intentOf, type Intent } from "./intent.ts";
import { newDraft } from "./draft.ts";
import { address, assetHref, currentResource, LocalLink } from "./links.tsx";
import { intentLabel, RequestBox } from "./request-box.tsx";
import { assetLabels } from "../../../comun/production/catalog.ts";
import { useApi } from "../../api/api-context.tsx";
import { ApiErrorNotice } from "../../components/api-error-notice.tsx";
import { catalogQuery } from "./data.ts";
import { assetsNamed } from "./project-model.ts";

const OPEN = "reloop:quick-request";
/** Enough to recognize what was meant without pushing the shortcuts out of view. */
const MAX_MATCHES = 5;
export const openQuickRequest = () => window.dispatchEvent(new Event(OPEN));

export function shortcut(intent: Intent, lite: boolean) {
  switch (intent.action) {
    case "record":
      return address("today", lite, { record: intent.minutes ? String(intent.minutes) : "all" });
    case "review":
      return address("projects", lite, { filter: "review" });
    case "unpublished":
      return address("projects", lite, { filter: "unpublished" });
    case "memory":
      return address("memory", lite);
    case "find":
      return address("projects", lite, { find: intent.query });
    default:
      return "";
  }
}

/** What the person already has with that name, one click away while they type. */
function Matches({ text, lite, close }: { text: string; lite: boolean; close: () => void }) {
  const catalog = useQuery(catalogQuery(useApi()));
  if (!text.trim()) return null;
  if (catalog.isError) return <ApiErrorNotice title="No pude buscar entre tus cosas" error={catalog.error} />;
  const matches = assetsNamed(catalog.data?.assets ?? [], text, MAX_MATCHES);
  if (!matches.length) return null;
  return (
    <ul aria-label="Lo que ya tenés" className="m-0 list-none divide-y p-0">
      {matches.map((asset) => (
        <li key={asset.key}>
          <LocalLink
            href={assetHref(asset, lite)}
            onClick={(event) => {
              // a click that opens in another tab leaves the panel as it is
              if (!event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) close();
            }}
            className="flex min-h-11 items-center gap-3 text-sm hover:text-primary"
          >
            <span className="min-w-0 flex-1 wrap-anywhere">{asset.title}</span>
            <span className="text-xs text-muted-foreground">{assetLabels[asset.kind]}</span>
          </LocalLink>
        </li>
      ))}
    </ul>
  );
}

export function QuickRequest() {
  const [open, setOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const { pathname, hash, searchStr } = location;
  const lite = pathname.startsWith("/lite");
  const resource = currentResource(pathname, searchStr, hash);
  const project = new URLSearchParams(searchStr).get("project") ?? "";
  const [drafts, setDrafts] = useState(() => new Map<string, string>());
  const source = project + "|" + resource;
  const text = drafts.get(source) ?? "";
  function updateDraft(value: string) {
    setDrafts((previous) => {
      const next = new Map(previous);
      if (value) next.set(source, value);
      else next.delete(source);
      return next;
    });
  }
  const intent = intentOf(text, resource.startsWith("video:"));
  const Panel = lite ? Sheet : Dialog;
  useEffect(() => {
    const show = () => setOpen(true);
    const keyboard = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k" && !event.altKey && !event.isComposing) {
        event.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener(OPEN, show);
    window.addEventListener("keydown", keyboard);
    return () => {
      window.removeEventListener(OPEN, show);
      window.removeEventListener("keydown", keyboard);
    };
  }, []);
  function go(target: Intent) {
    const destination = shortcut(target, lite);
    setOpen(false);
    if (destination) void navigate({ href: destination });
    else
      void navigate({
        href: address("create", lite, { resource, project, action: target.action === "idea" ? "idea" : undefined }),
        state: { productionDraft: newDraft(text) },
      });
  }
  if (!open) return null;
  return (
    <Panel
      open={open}
      onOpenChange={setOpen}
      title="Pedir o buscar"
      description={
        resource || project
          ? "Voy a usar como contexto lo que tenés abierto."
          : "Contame qué querés hacer o buscá algo que ya tenés."
      }
    >
      <RequestBox
        value={text}
        autoFocus
        onChange={updateDraft}
        submit={() => go(intent)}
        pending={false}
        send={intent.action === "idea" ? "Revisar idea" : intentLabel(intent)}
      />
      <Matches text={text} lite={lite} close={() => setOpen(false)} />
      <div className="flex flex-wrap gap-1">
        <Button variant="ghost" size="sm" onClick={() => go({ action: "record", minutes: 10 })}>
          <Camera />
          Tengo 10 minutos para grabar
        </Button>
        <Button variant="ghost" size="sm" onClick={() => go({ action: "unpublished" })}>
          <Send />
          Sin publicar
        </Button>
        <Button variant="ghost" size="sm" onClick={() => go({ action: "memory" })}>
          <NotebookPen />
          Lo que Claude recuerda
        </Button>
      </div>
    </Panel>
  );
}
