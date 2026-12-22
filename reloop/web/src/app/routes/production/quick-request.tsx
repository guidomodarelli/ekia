/** An in-place launcher with a keyboard shortcut. The draft stays with its source, including when closed. */
import { useLocation, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Camera, NotebookPen, Send } from "lucide-react";
import { Button } from "../../../ui/button.tsx";
import { Dialog, Sheet } from "../../../ui/dialog.tsx";
import { intentOf, type Intent } from "./intent.ts";
import { newDraft } from "./draft.ts";
import { address, currentResource } from "./links.tsx";
import { intentLabel, RequestBox } from "./request-box.tsx";

const OPEN = "reloop:quick-request";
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
