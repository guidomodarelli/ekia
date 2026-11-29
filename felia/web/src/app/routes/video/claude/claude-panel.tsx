/**
 * «Para Claude» (owner only): what Claude needs, together and at hand. The video's status with its menu (locked while
 * Claude has the video: the server also answers 409), «Anterior · N de M · Siguiente», the skill, «Hacer de nuevo con
 * Claude atento» when Claude atento listens (and otherwise «Copiar para Claude» with the pending ones), what Claude atento
 * is doing with this video, and the notice that commenting alone does not tell Claude.
 */
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState, type Ref } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "cn";
import { useApi } from "../../../api/api-context.tsx";
import { skillsQuery, type SkillOption } from "../../../api/queries/video.ts";
import { reasonForPerson } from "../../../components/api-error-notice.tsx";
import { useAttentiveResponse, useAttentiveStore } from "../../../components/claude-attentive-dock.tsx";
import {
  VIDEO_ATTENTIVE_TEXTS,
  canAskAttentive,
  describeVideoAttentive,
  statusLockedText,
  type VideoAttentiveState,
} from "../../../../comun/attentive-status.ts";
import { Button } from "../../../../ui/button.tsx";
import { SelectField } from "../../../../ui/fields.tsx";
import { Menu, MenuContent, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "../../../../ui/popover.tsx";
import { StatusDot, type StatusTone } from "../../../../ui/status.tsx";
import { feedbackForClaude } from "../model/claude-feedback.ts";
import { VIDEO_STATUS_LABELS, commentCounts, type VideoStatus } from "../model/video-meta.ts";
import type { FolderNavigation } from "../state/use-folder-navigation.ts";
import { useReview, useVideoMeta } from "../state/review-context.tsx";

/** The statuses of the menu. */
export const STATUS_OPTIONS: readonly { value: VideoStatus | null; label: string }[] = [
  { value: null, label: "Sin estado" },
  ...(Object.entries(VIDEO_STATUS_LABELS) as [VideoStatus, string][]).map(([value, label]) => ({ value, label })),
];

/** The menu's value for «Sin estado» (a radio item needs a string). */
const NO_STATUS = "none";

/** The kit's skills, until Felia answers with the person's list (or outside the computer, where there is none). */
const KIT_SKILLS: readonly SkillOption[] = [
  { v: "reel", n: "Reel" },
  { v: "intro-podcast", n: "Intro de podcast" },
  { v: "podcast", n: "Edición de podcast" },
  { v: "carrusel-podcast", n: "Video para carrusel" },
  { v: "ugly-ads", n: "Anuncio ugly ads" },
  { v: "ecommerce", n: "Anuncio de e-commerce" },
  { v: "escala", n: "Contenido a escala" },
  { v: "historias", n: "Carrusel o historias" },
  { v: "otro", n: "Otro" },
];

/** Where a status change is noted, so the library shows it at once when the person goes back. */
const PENDING_CHANGES_KEY = "library_pending_changes";

/** The color of what Claude atento is doing with the video. */
const ATTENTIVE_DOT: Record<VideoAttentiveState, string> = {
  requested: "bg-warning text-warning animate-working-pulse motion-reduce:animate-none",
  working: "bg-warning text-warning animate-working-pulse motion-reduce:animate-none",
  done: "bg-success",
  failed: "bg-destructive",
};

/** The panel's big buttons: the main one, black; the other one, white with a line. */
const BIG_BUTTON =
  "h-auto min-h-[50px] w-full gap-2.5 rounded-xl px-[18px] text-[15px] font-semibold max-[400px]:gap-2 max-[400px]:px-3 max-[400px]:text-[14.5px] [@media(min-width:1024px)_and_(max-height:820px)]:min-h-11";

function noteStatusChange(vid: string, status: string | null | undefined): void {
  try {
    const changes = JSON.parse(localStorage.getItem(PENDING_CHANGES_KEY) ?? "{}") as Record<string, unknown>;
    if (status === undefined) delete changes[vid];
    else changes[vid] = { status, at: Date.now() };
    localStorage.setItem(PENDING_CHANGES_KEY, JSON.stringify(changes));
  } catch (noteError) {
    console.warn(`video-page:noteStatusChange no pudo anotar ${PENDING_CHANGES_KEY}`, noteError);
  }
}

/**
 * The status in a single button: the current one with its color; opened, the five options.
 *
 * @param props whether Claude has the video (then it is locked and says why) and what to do after a change.
 * @returns the status control.
 */
function StatusMenu({ locked, onChanged }: { locked: boolean; onChanged: () => void }) {
  const review = useReview();
  const { meta } = useVideoMeta();
  const current = STATUS_OPTIONS.find((option) => option.value === (meta.status ?? null)) ?? STATUS_OPTIONS[0];
  const tone: StatusTone = meta.status ?? "none";

  const choose = async (value: VideoStatus | null): Promise<void> => {
    const previous = review.meta().status ?? null;
    noteStatusChange(review.vid, value);
    review.setMeta((currentMeta) => ({ ...currentMeta, status: value }));
    review.toast(value ? `Estado: ${VIDEO_STATUS_LABELS[value]}` : "Sin estado");
    const saved = await review.save(
      () => review.calls.changeMeta({ status: value }, { keepalive: true }),
      "No se pudo guardar el estado.",
    );
    if (!saved && (review.meta().status ?? null) === value) {
      noteStatusChange(review.vid, undefined);
      review.setMeta((currentMeta) => ({ ...currentMeta, status: previous }));
    }
    onChanged();
  };

  return (
    <div>
      <Menu>
        <MenuTrigger asChild>
          <button
            type="button"
            title="Estado del video"
            disabled={locked}
            aria-describedby={locked ? "video-status-lock" : undefined}
            className="group/status flex h-[42px] w-full cursor-pointer items-center gap-2.5 rounded-full border border-line bg-white pr-3.5 pl-4 text-sm font-medium text-ink transition-colors duration-150 hover:border-ink disabled:cursor-not-allowed disabled:opacity-62 disabled:hover:border-line [@media(min-width:1024px)_and_(max-height:820px)]:h-[38px]"
          >
            <StatusDot tone={tone} className="size-2.5" />
            <span className="min-w-0 flex-1 truncate text-left">{current?.label}</span>
            {locked ? null : (
              <ChevronDown
                aria-hidden="true"
                className="size-4 flex-none text-ink-mute transition-transform duration-150 group-aria-expanded/status:rotate-180"
              />
            )}
          </button>
        </MenuTrigger>
        <MenuContent align="start" className="w-(--radix-dropdown-menu-trigger-width) min-w-[230px] p-2">
          <MenuRadioGroup
            value={meta.status ?? NO_STATUS}
            onValueChange={(value) => void choose(value === NO_STATUS ? null : (value as VideoStatus))}
          >
            {STATUS_OPTIONS.map((option) => (
              <MenuRadioItem
                key={option.label}
                value={option.value ?? NO_STATUS}
                className="min-h-10 gap-3 rounded-[10px] px-3.5 text-sm font-medium"
              >
                <StatusDot tone={option.value ?? "none"} className="size-2.5" />
                {option.label}
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
        </MenuContent>
      </Menu>
      {locked ? (
        <p
          id="video-status-lock"
          className="mx-0.5 mt-2 mb-0 text-[12.5px] leading-snug text-warning-foreground [overflow-wrap:anywhere]"
        >
          {statusLockedText(1, 1)}
        </p>
      ) : null}
    </div>
  );
}

/**
 * «Anterior · N de M · Siguiente».
 *
 * @param props the navigation (it has a position here).
 * @returns the row.
 */
function FolderNavigationRow({ navigation }: { navigation: FolderNavigation }) {
  const position = navigation.position;
  if (!position) return null;
  const isFirst = position.index === 0;
  const isLast = position.index === position.list.length - 1;
  const buttonClass =
    "h-9 min-w-0 flex-[1_1_0] gap-1.5 px-3 text-[13.5px] whitespace-nowrap disabled:opacity-45 [@media(min-width:1024px)_and_(max-height:820px)]:h-8";
  return (
    <nav aria-label="Otros videos de la carpeta" className="flex items-center gap-2">
      <Button
        variant="outline"
        className={buttonClass}
        disabled={isFirst}
        aria-keyshortcuts="[ Shift+ArrowLeft"
        title={
          isFirst
            ? "Es el primero de la carpeta"
            : `Anterior${position.previousTitle ? `: "${position.previousTitle}"` : ""}  ([ o Shift+←)`
        }
        onClick={() => void navigation.go(-1)}
      >
        <span aria-hidden="true" className="-mt-0.5 text-lg leading-none">
          ‹
        </span>
        Anterior
      </Button>
      <span className="flex-none text-[11.5px] font-medium whitespace-nowrap text-ink-mute">
        {position.index + 1} de {position.list.length}
      </span>
      <Button
        variant="outline"
        className={buttonClass}
        disabled={isLast}
        aria-keyshortcuts="] Shift+ArrowRight"
        title={
          isLast
            ? "Es el último de la carpeta"
            : `Siguiente${position.nextTitle ? `: "${position.nextTitle}"` : ""}  (] o Shift+→)`
        }
        onClick={() => void navigation.go(1)}
      >
        Siguiente
        <span aria-hidden="true" className="-mt-0.5 text-lg leading-none">
          ›
        </span>
      </Button>
    </nav>
  );
}

/**
 * The panel.
 *
 * @param props the navigation between the folder's videos, and a ref for the first-time tip that points at it.
 * @returns the section.
 */
export function ClaudePanel({ navigation, ref }: { navigation: FolderNavigation; ref?: Ref<HTMLElement> }) {
  const review = useReview();
  const { meta } = useVideoMeta();
  const attentiveStore = useAttentiveStore();
  const attentive = useAttentiveResponse();
  const skills = useQuery({ ...skillsQuery(useApi()), enabled: review.isLocal });
  const [asking, setAsking] = useState(false);

  const videoState = describeVideoAttentive(attentive, review.vid);
  const busy = !!videoState?.ocupado;
  const canAsk = canAskAttentive(attentive);
  const { total, pending } = commentCounts(meta);
  const skillOptions: readonly SkillOption[] = skills.data?.length ? skills.data : KIT_SKILLS;
  const newVersion = videoState?.nueva ? attentive?.videos?.[review.vid]?.newVersion : null;
  const pendingText = total ? (pending ? `${pending} pendiente${pending === 1 ? "" : "s"}` : "todo resuelto") : "";
  const refreshAttentive = (): void => void attentiveStore.refresh();

  const askClaude = async (): Promise<void> => {
    const previous = review.meta().status ?? null;
    setAsking(true);
    try {
      await review.calls.askAttentive();
      review.setMeta((current) => ({ ...current, status: "redo" }));
      noteStatusChange(review.vid, "redo");
    } catch (askError) {
      review.setMeta((current) => ({ ...current, status: previous }));
      console.error(`video-page:askClaude POST /api/watch/request falló para el video ${review.vid}`, askError);
      review.toast(reasonForPerson(askError) || VIDEO_ATTENTIVE_TEXTS.noRecibio, 6000);
    }
    // after either outcome (React Compiler does not take a `finally`)
    setAsking(false);
    refreshAttentive();
  };

  const copyForClaude = async (): Promise<void> => {
    try {
      const text = feedbackForClaude(await review.calls.feedback());
      await navigator.clipboard.writeText(text);
      review.toast("Copiado: pegalo en Claude");
    } catch (copyError) {
      console.error(`video-page:copyForClaude no pudo copiar el feedback del video ${review.vid}`, copyError);
      review.toast(`No se pudo copiar. ${reasonForPerson(copyError)}`, 6000);
    }
  };

  const changeSkill = async (value: string): Promise<void> => {
    const saved = await review.save(
      () => review.calls.changeMeta({ skill: value || null }),
      "No se pudo guardar la skill.",
    );
    if (saved)
      review.toast(value ? `Skill: ${skillOptions.find((skill) => skill.v === value)?.n ?? value}` : "Sin skill");
  };

  return (
    <section
      ref={ref}
      aria-label="Para Claude"
      className="flex flex-none flex-col gap-3.5 border-b border-line pb-[22px] [@media(min-width:1024px)_and_(max-height:820px)]:gap-2.5 [@media(min-width:1024px)_and_(max-height:820px)]:pb-4"
    >
      <p className="m-0 text-xs font-semibold tracking-[0.04em] text-ink-mute uppercase">Para Claude</p>
      <StatusMenu locked={busy} onChanged={refreshAttentive} />
      <FolderNavigationRow navigation={navigation} />
      <label className="flex items-center gap-3">
        <span className="w-[58px] flex-none text-[13px] font-medium text-ink-soft">Skill</span>
        <SelectField
          className="min-w-0 flex-1 [&>select]:w-full"
          value={meta.skill ?? ""}
          onValueChange={(value) => void changeSkill(value)}
          options={[
            { value: "", label: "Sin elegir" },
            ...skillOptions.map((skill) => ({ value: skill.v, label: skill.n })),
          ]}
        />
      </label>
      {canAsk || busy ? (
        <Button
          variant="default"
          className={cn(BIG_BUTTON, "disabled:bg-ink-soft disabled:opacity-100")}
          disabled={busy || asking}
          onClick={() => void askClaude()}
        >
          <span className="text-center leading-tight whitespace-normal">
            {busy ? VIDEO_ATTENTIVE_TEXTS.botonOcupado : `✦ ${VIDEO_ATTENTIVE_TEXTS.boton}`}
          </span>
        </Button>
      ) : null}
      {canAsk && !busy && pending > 0 ? (
        <p className="-mt-1 mb-0 text-[12.5px] leading-snug text-warning-foreground">
          {VIDEO_ATTENTIVE_TEXTS.comentarNoAlcanza}
        </p>
      ) : null}
      <div role="status" aria-live="polite" className="empty:hidden">
        {videoState ? (
          <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2.5 gap-y-[3px]">
            <i
              aria-hidden="true"
              className={cn("row-span-3 mt-[5px] size-[9px] rounded-full", ATTENTIVE_DOT[videoState.state])}
            />
            <p className="m-0 text-sm leading-[1.3] font-semibold text-ink [overflow-wrap:anywhere]">
              {videoState.titulo}
            </p>
            <p className="m-0 text-[12.5px] leading-snug text-ink-soft [overflow-wrap:anywhere]">
              {videoState.detalle}
            </p>
            {newVersion ? (
              <Link
                to="/v/$id"
                params={{ id: newVersion }}
                className="mt-[3px] justify-self-start text-[13px] font-semibold text-success-foreground underline underline-offset-3"
              >
                {VIDEO_ATTENTIVE_TEXTS.done.verVersion}
              </Link>
            ) : null}
          </div>
        ) : null}
      </div>
      <Button
        variant={canAsk || busy ? "outline" : "default"}
        className={cn(BIG_BUTTON, (canAsk || busy) && "min-h-10 rounded-xl text-sm")}
        title="Claude aprende en esa skill: qué, dónde, cuándo, bien o mal y por qué."
        onClick={() => void copyForClaude()}
      >
        <span className="whitespace-nowrap">✦ Copiar para Claude</span>
        {pendingText ? (
          <span
            className={cn(
              "rounded-full px-[9px] py-[3px] text-xs font-medium whitespace-nowrap max-[400px]:px-[7px] max-[400px]:text-[11px]",
              canAsk || busy ? "bg-line-soft text-ink-soft" : "bg-paper/16",
            )}
          >
            {pendingText}
          </span>
        ) : null}
      </Button>
    </section>
  );
}
