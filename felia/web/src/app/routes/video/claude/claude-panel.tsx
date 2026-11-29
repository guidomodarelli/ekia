/**
 * «Para Claude» (owner only): what Claude needs, together and at hand. The video's status with its menu (locked while
 * Claude has the video: the server also answers 409), «Anterior · N de M · Siguiente», the skill, «Hacer de nuevo con
 * Claude atento» when Claude atento listens (and otherwise «Copiar para Claude» with the pending ones), what Claude atento
 * is doing with this video, and the notice that commenting alone does not tell Claude.
 */
import { useQuery } from "@tanstack/solid-query";
import { Link } from "@tanstack/solid-router";
import { For, Show, createMemo, createSignal, onSettled } from "solid-js";
import type { JSX } from "@solidjs/web";
import { useApi } from "../../../api/api-context.tsx";
import { skillsQuery, type SkillOption } from "../../../api/queries/video.ts";
import { useAttentiveResponse, useAttentiveStore } from "../../../components/claude-attentive-dock.tsx";
import {
  VIDEO_ATTENTIVE_TEXTS,
  canAskAttentive,
  describeVideoAttentive,
  statusLockedText,
} from "../../../../comun/attentive-status.ts";
import { feedbackForClaude } from "../model/claude-feedback.ts";
import { commentCounts, type VideoStatus } from "../model/video-meta.ts";
import type { FolderNavigation } from "../state/folder-navigation.ts";
import { listenForDismiss } from "../state/dismiss.ts";
import { useReview } from "../state/review-context.ts";
import { reasonForPerson } from "../../../components/api-error-notice.tsx";
import styles from "./claude-panel.module.css";
import { ariaFlag } from "../model/aria.ts";

/** The statuses of the menu, with their color. */
export const STATUS_OPTIONS: readonly { value: VideoStatus | null; label: string; color: string }[] = [
  { value: null, label: "Sin estado", color: "#9896aa" },
  { value: "revisar", label: "Revisar", color: "#F59E0B" },
  { value: "hacer de nuevo", label: "Hacer de nuevo", color: "#F97316" },
  { value: "rechazado", label: "Rechazado", color: "#EF4444" },
  { value: "aprobado", label: "Aprobado", color: "#22C55E" },
];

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
const PENDING_CHANGES_KEY = "felia_cambios";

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
 * @param props whether Claude has the video (then it is locked and says why).
 * @returns the status control.
 */
function StatusMenu(props: { locked: boolean; onChanged: () => void }): JSX.Element {
  const review = useReview();
  const [open, setOpen] = createSignal(false);
  let box: HTMLDivElement | undefined;
  const current = createMemo(
    () => STATUS_OPTIONS.find((option) => option.value === (review.meta().status ?? null)) ?? STATUS_OPTIONS[0],
  );

  onSettled(() =>
    listenForDismiss(
      () => box,
      () => setOpen(false),
    ),
  );

  const choose = async (value: VideoStatus | null): Promise<void> => {
    setOpen(false);
    const previous = review.meta().status ?? null;
    noteStatusChange(review.vid, value);
    review.setMeta((meta) => ({ ...meta, status: value }));
    review.toast(value ? `Estado: ${value}` : "Sin estado");
    const saved = await review.save(
      () => review.calls.changeMeta({ status: value }, { keepalive: true }),
      "No se pudo guardar el estado.",
    );
    if (!saved && (review.meta().status ?? null) === value) {
      noteStatusChange(review.vid, undefined);
      review.setMeta((meta) => ({ ...meta, status: previous }));
    }
    props.onChanged();
  };

  return (
    <div class={styles.status} ref={(element) => (box = element)}>
      <button
        type="button"
        class={styles.statusButton}
        style={{ "--c": current()?.color }}
        aria-haspopup="listbox"
        aria-expanded={ariaFlag(open())}
        aria-describedby={props.locked ? "video-status-lock" : undefined}
        title="Estado del video"
        disabled={props.locked}
        onClick={() => setOpen(!open())}
      >
        <i class={styles.statusDot} aria-hidden="true" />
        <span>{current()?.label}</span>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      <Show when={open() && !props.locked}>
        <div class={styles.statusMenu} role="listbox" aria-label="Estado del video">
          <For each={STATUS_OPTIONS}>
            {(option) => (
              <button
                type="button"
                role="option"
                class={[styles.statusOption, { [styles.statusOptionOn ?? ""]: option === current() }]}
                aria-selected={ariaFlag(option === current())}
                onClick={() => void choose(option.value)}
              >
                <i style={{ background: option.color }} aria-hidden="true" />
                {option.label}
              </button>
            )}
          </For>
        </div>
      </Show>
      <Show when={props.locked}>
        <p id="video-status-lock" class={styles.lock}>
          {statusLockedText(1, 1)}
        </p>
      </Show>
    </div>
  );
}

/**
 * The panel.
 *
 * @param props the navigation between the folder's videos, and a ref for the first-time tip that points at it.
 * @returns the section.
 */
export function ClaudePanel(props: {
  navigation: FolderNavigation;
  ref?: (element: HTMLElement) => void;
}): JSX.Element {
  const review = useReview();
  const api = useApi();
  const attentiveStore = useAttentiveStore();
  const attentive = useAttentiveResponse();
  const skills = useQuery(() => ({ ...skillsQuery(api), enabled: review.isLocal }));
  const [asking, setAsking] = createSignal(false);

  const videoState = createMemo(() => describeVideoAttentive(attentive(), review.vid));
  const busy = createMemo(() => !!videoState()?.ocupado);
  const canAsk = createMemo(() => canAskAttentive(attentive()));
  const counts = createMemo(() => commentCounts(review.meta()));
  const skillOptions = (): readonly SkillOption[] =>
    skills.isSuccess && skills.data?.length ? skills.data : KIT_SKILLS;
  const refreshAttentive = (): void => void attentiveStore.refresh();

  const askClaude = async (): Promise<void> => {
    const previous = review.meta().status ?? null;
    setAsking(true);
    try {
      await review.calls.askAttentive();
      review.setMeta((meta) => ({ ...meta, status: "hacer de nuevo" }));
      noteStatusChange(review.vid, "hacer de nuevo");
    } catch (askError) {
      review.setMeta((meta) => ({ ...meta, status: previous }));
      console.error(`video-page:askClaude POST /api/atento/pedir falló para el video ${review.vid}`, askError);
      review.toast(reasonForPerson(askError) || VIDEO_ATTENTIVE_TEXTS.noRecibio, 6000);
    } finally {
      setAsking(false);
      refreshAttentive();
    }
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
    const meta = await review.save(
      () => review.calls.changeMeta({ skill: value || null }),
      "No se pudo guardar la skill.",
    );
    if (meta)
      review.toast(value ? `Skill: ${skillOptions().find((skill) => skill.v === value)?.n ?? value}` : "Sin skill");
  };

  const pendingText = (): string => {
    const { total, pending } = counts();
    if (!total) return "";
    return pending ? `${pending} pendiente${pending === 1 ? "" : "s"}` : "todo resuelto";
  };

  return (
    <section class={styles.panel} aria-label="Para Claude" ref={props.ref}>
      <p class="label">Para Claude</p>
      <StatusMenu locked={busy()} onChanged={refreshAttentive} />
      <Show when={props.navigation.position()}>
        {(position) => (
          <nav class={styles.navigation} aria-label="Otros videos de la carpeta">
            <button
              type="button"
              class={`btn-line ${styles.navButton}`}
              disabled={position().index === 0}
              aria-keyshortcuts="[ Shift+ArrowLeft"
              title={
                position().index === 0
                  ? "Es el primero de la carpeta"
                  : `Anterior${position().previousTitle ? `: "${position().previousTitle}"` : ""}  ([ o Shift+←)`
              }
              onClick={() => props.navigation.go(-1)}
            >
              <span aria-hidden="true">‹</span>Anterior
            </button>
            <span class={styles.navPosition}>
              {position().index + 1} de {position().list.length}
            </span>
            <button
              type="button"
              class={`btn-line ${styles.navButton}`}
              disabled={position().index === position().list.length - 1}
              aria-keyshortcuts="] Shift+ArrowRight"
              title={
                position().index === position().list.length - 1
                  ? "Es el último de la carpeta"
                  : `Siguiente${position().nextTitle ? `: "${position().nextTitle}"` : ""}  (] o Shift+→)`
              }
              onClick={() => props.navigation.go(1)}
            >
              Siguiente<span aria-hidden="true">›</span>
            </button>
          </nav>
        )}
      </Show>
      <label class={styles.skill}>
        <span class={styles.skillLabel}>Skill</span>
        <select onChange={(event) => void changeSkill(event.currentTarget.value)}>
          <option value="" selected={!review.meta().skill}>
            Sin elegir
          </option>
          {/* each option says whether it is the chosen one: the list changes when Felia answers with the person's skills */}
          <For each={skillOptions()}>
            {(skill) => (
              <option value={skill.v} selected={skill.v === review.meta().skill}>
                {skill.n}
              </option>
            )}
          </For>
        </select>
      </label>
      <Show when={canAsk() || busy()}>
        <button
          type="button"
          class={`${styles.primary} ${styles.redo}`}
          disabled={busy() || asking()}
          onClick={() => void askClaude()}
        >
          <span>{busy() ? VIDEO_ATTENTIVE_TEXTS.botonOcupado : `✦ ${VIDEO_ATTENTIVE_TEXTS.boton}`}</span>
        </button>
      </Show>
      <Show when={canAsk() && !busy() && counts().pending > 0}>
        <p class={styles.attentiveHint}>{VIDEO_ATTENTIVE_TEXTS.comentarNoAlcanza}</p>
      </Show>
      <div role="status" aria-live="polite" class={styles.attentiveLive}>
        <Show when={videoState()}>
          {(state) => (
            <div class={[styles.attentiveLine, styles[`attentive_${state().estado}`]]}>
              <i aria-hidden="true" />
              <p class={styles.attentiveTitle}>{state().titulo}</p>
              <p class={styles.attentiveDetail}>{state().detalle}</p>
              <Show when={state().nueva ? attentive()?.videos?.[review.vid]?.nueva : null}>
                {(newVersion) => (
                  <Link class={styles.attentiveLink} to="/v/$id" params={{ id: newVersion() }}>
                    {VIDEO_ATTENTIVE_TEXTS.listo.verVersion}
                  </Link>
                )}
              </Show>
            </div>
          )}
        </Show>
      </div>
      <button
        type="button"
        class={[styles.primary, { [styles.secondary ?? ""]: canAsk() || busy() }]}
        title="Claude aprende en esa skill: qué, dónde, cuándo, bien o mal y por qué."
        onClick={() => void copyForClaude()}
      >
        <span>✦ Copiar para Claude</span>
        <Show when={pendingText()}>
          <span class={styles.count}>{pendingText()}</span>
        </Show>
      </button>
    </section>
  );
}
