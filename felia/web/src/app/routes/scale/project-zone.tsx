/**
 * The projects zone (like Premiere's project panel): one row per group with its projects, dragged from one group to
 * another (or moved from their «⋯» menu, which also works on the phone); «Ver todo» shows the hidden ones and the
 * library folders that are not projects yet, which become one when dragged to a group or tapped.
 */
import { useNavigate } from "@tanstack/solid-router";
import { For, Show, createMemo, createSignal } from "solid-js";
import type { JSX } from "@solidjs/web";
import type { Folder } from "../../api/queries/library.ts";
import type { ProjectSummary } from "../../api/queries/scale.ts";
import type { MenuEntry, PopupMenu } from "../library/popup-menu.tsx";
import { useScale } from "./scale-controller.tsx";
import { PROJECT_GROUPS, isWaitingForClaude, projectGroupOf, type ProjectGroupId } from "./scale-model.ts";
import styles from "./project-zone.module.css";
import toggle from "./switch.module.css";

/** What is being dragged: a project or a library folder. */
type Dragged = { project: string } | { folder: string };

/**
 * The zone.
 *
 * @param props the page's menu (the «⋯» of each project).
 * @returns the zone.
 */
export function ProjectZone(props: { menu: PopupMenu }): JSX.Element {
  const scale = useScale();
  const navigate = useNavigate();
  const [dragged, setDragged] = createSignal<Dragged | null>(null);
  const [over, setOver] = createSignal<ProjectGroupId | null>(null);

  const visible = createMemo(() =>
    scale.projectList().filter((project) => scale.showAll() || !project.oculto || project.id === scale.projectId()),
  );
  const inGroup = (group: ProjectGroupId) => visible().filter((project) => projectGroupOf(project) === group);
  const hiddenCount = createMemo(() => scale.projectList().filter((project) => project.oculto).length);
  const freeFolders = createMemo(() => {
    const used = new Set(
      scale
        .projectList()
        .map((project) => project.carpeta)
        .filter(Boolean),
    );
    return scale.folderList().filter((folder) => !used.has(folder.id) && !folder.old && folder.name !== "Crudos");
  });
  const folderLabel = (folder: Folder) => {
    const parent = scale.folderList().find((candidate) => candidate.id === folder.parent);
    return parent ? `${parent.name} › ${folder.name}` : folder.name;
  };

  function openMenu(anchor: HTMLElement, project: ProjectSummary) {
    const group = projectGroupOf(project);
    const entries: MenuEntry[] = [
      { kind: "item", label: "Abrir", run: () => void scale.goToProject(project.id) },
      { kind: "item", label: "Cambiar el nombre", run: () => void scale.renameProject(project) },
      { kind: "separator" },
      { kind: "title", text: "Mover a" },
      ...PROJECT_GROUPS.filter((other) => other.id !== group).map((other): MenuEntry => ({
        kind: "item",
        label: other.name,
        run: () => scale.moveProject(project, other.id),
      })),
      { kind: "separator" },
      ...(project.carpeta
        ? [
            {
              kind: "item",
              label: "Abrir la carpeta en la biblioteca",
              run: () => void navigate({ to: "/", search: { carpeta: project.carpeta ?? undefined } }),
            } satisfies MenuEntry,
          ]
        : []),
      {
        kind: "item",
        label: project.oculto ? "Mostrar en el panel" : "Ocultar del panel",
        run: () =>
          void scale.updateProject(
            project.id,
            { oculto: !project.oculto },
            project.oculto ? "Vuelve a verse en el panel" : 'Oculto. Lo ves con "Ver todo"',
          ),
      },
      { kind: "separator" },
      { kind: "item", label: "Eliminar", danger: true, run: () => void scale.deleteProject(project) },
    ];
    props.menu.open(anchor, entries);
  }

  const startDrag = (event: DragEvent, what: Dragged) => {
    setDragged(what);
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", "project" in what ? what.project : what.folder);
    }
  };
  const endDrag = () => {
    setDragged(null);
    setOver(null);
  };
  const drop = (event: DragEvent, group: ProjectGroupId) => {
    const what = dragged();
    if (!what) return;
    event.preventDefault();
    endDrag();
    if ("project" in what) {
      const project = scale.projectList().find((candidate) => candidate.id === what.project);
      if (project) scale.moveProject(project, group);
    } else {
      const folder = scale.folderList().find((candidate) => candidate.id === what.folder);
      if (folder) scale.folderToProject(folder, group);
    }
  };

  return (
    <section class={styles.zone} aria-label="Proyectos">
      <For each={PROJECT_GROUPS}>
        {(group) => (
          <div
            role="group"
            aria-label={group.name}
            class={[styles.row, { [styles.over as string]: over() === group.id }]}
            onDragOver={(event) => {
              if (!dragged()) return;
              event.preventDefault();
              if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
              setOver(group.id);
            }}
            onDragLeave={(event) => {
              if (!(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null)) setOver(null);
            }}
            onDrop={(event) => drop(event, group.id)}
          >
            <span class={styles.groupName}>{group.name}</span>
            <For each={inGroup(group.id)} keyed={(project) => project.id}>
              {(project) => (
                <span
                  class={[
                    styles.project,
                    {
                      [styles.current as string]: project().id === scale.projectId(),
                      [styles.hidden as string]: !!project().oculto,
                      [styles.dragging as string]: (dragged() as { project?: string } | null)?.project === project().id,
                    },
                  ]}
                  draggable="true"
                  title={`${project().oculto ? "Oculto del panel · " : ""}Arrastralo a otro grupo para moverlo`}
                  onDragStart={(event) => startDrag(event, { project: project().id })}
                  onDragEnd={endDrag}
                >
                  <button
                    type="button"
                    class={styles.open}
                    aria-pressed={project().id === scale.projectId() ? "true" : "false"}
                    onClick={() => void scale.goToProject(project().id)}
                  >
                    {project().nombre}
                    <Show when={isWaitingForClaude(project())}>
                      <i class={styles.waiting} title="Esperando a Claude" />
                    </Show>
                  </button>
                  <button
                    type="button"
                    class={styles.more}
                    aria-label={`Opciones de ${project().nombre}`}
                    aria-haspopup="menu"
                    onClick={(event) => openMenu(event.currentTarget, project())}
                  >
                    ⋯
                  </button>
                </span>
              )}
            </For>
            <button
              type="button"
              class={styles.add}
              title={`Nuevo proyecto en ${group.name}`}
              aria-label={`Nuevo proyecto en ${group.name}`}
              onClick={() => scale.newProject(group.id)}
            >
              +
            </button>
          </div>
        )}
      </For>
      <Show when={scale.showAll()}>
        <div class={[styles.row, styles.library]} role="group" aria-label="Carpetas de la biblioteca">
          <span class={styles.groupName}>
            Biblioteca
            <small>Arrastrá una carpeta a un grupo para trabajarla acá</small>
          </span>
          <Show
            when={freeFolders().length}
            fallback={<span class={styles.none}>Todas tus carpetas ya son proyectos.</span>}
          >
            <For each={freeFolders()} keyed={(folder) => folder.id}>
              {(folder) => (
                <span
                  class={[styles.project, styles.folder]}
                  draggable="true"
                  onDragStart={(event) => startDrag(event, { folder: folder().id })}
                  onDragEnd={endDrag}
                >
                  <button
                    type="button"
                    class={styles.open}
                    title="Llevar esta carpeta a Contenido a escala"
                    onClick={() => scale.folderToProject(folder())}
                  >
                    📁 {folderLabel(folder())}
                  </button>
                </span>
              )}
            </For>
          </Show>
        </div>
      </Show>
      <div class={styles.footer}>
        <button type="button" class={styles.newProject} onClick={() => scale.newProject()}>
          + Nuevo proyecto
        </button>
        <label class={styles.showAll} title="Muestra los proyectos ocultos y las carpetas de tu biblioteca">
          <button
            type="button"
            class={toggle.switch}
            role="switch"
            aria-checked={scale.showAll() ? "true" : "false"}
            aria-label="Ver todo"
            onClick={() => scale.setShowAll(!scale.showAll())}
          >
            <i />
          </button>
          Ver todo
          <Show when={hiddenCount()}>
            <small>
              · {hiddenCount()} oculto{hiddenCount() > 1 ? "s" : ""}
            </small>
          </Show>
        </label>
      </div>
    </section>
  );
}
