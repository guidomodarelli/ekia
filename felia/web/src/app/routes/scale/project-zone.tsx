/**
 * The projects zone (like Premiere's project panel): one row per group with its projects, dragged from one group to
 * another (or moved from their «⋯» menu, which also works on the phone); «Ver todo» shows the hidden ones and the
 * library folders that are not projects yet, which become one when dragged to a group or tapped.
 */
import { useNavigate } from "@tanstack/react-router";
import { useState, type DragEvent } from "react";
import { cn } from "cn";
import { Button } from "../../../ui/button.tsx";
import { Switch } from "../../../ui/fields.tsx";
import { Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger } from "../../../ui/popover.tsx";
import { Tooltip } from "../../../ui/tooltip.tsx";
import type { Folder } from "../../api/queries/library.ts";
import type { ProjectSummary } from "../../api/queries/scale.ts";
import { useScale } from "./scale-controller.tsx";
import { PROJECT_GROUPS, isWaitingForClaude, projectGroupOf, type ProjectGroupId } from "./scale-model.ts";

/** What is being dragged: a project or a library folder. */
type Dragged = { project: string } | { folder: string };

const ROW =
  "flex min-h-[52px] flex-wrap items-center gap-1.5 border-b border-line-soft py-2 transition-colors sm:gap-2";
const GROUP_NAME = "w-full flex-none text-xs font-medium text-ink-mute sm:w-[118px]";
const PILL =
  "inline-flex max-w-full min-w-0 items-center rounded-full border border-line bg-white transition-[border-color,opacity]";
const OPEN =
  "max-w-[230px] min-w-0 cursor-pointer truncate rounded-full border-0 bg-transparent py-1.5 pr-[3px] pl-3 text-[13.5px] font-medium text-ink sm:max-w-[320px] sm:py-[7px] sm:pr-1 sm:pl-3.5 sm:text-sm";

/** The «⋯» menu of a project: open, rename, move, its folder, hide and delete. */
function ProjectMenu({ project, current }: { project: ProjectSummary; current: boolean }) {
  const scale = useScale();
  const navigate = useNavigate();
  const group = projectGroupOf(project);
  return (
    <Menu>
      <MenuTrigger asChild>
        <button
          type="button"
          className={cn(
            "flex-none cursor-pointer rounded-full border-0 bg-transparent py-1.5 pr-2.5 pl-1 text-[15px] leading-none tracking-[0.04em] text-ink-faint sm:py-[7px] sm:pr-[11px] sm:pl-[5px]",
            current ? "hover:text-white" : "hover:text-ink",
          )}
          aria-label={`Opciones de ${project.nombre}`}
        >
          ⋯
        </button>
      </MenuTrigger>
      <MenuContent align="start">
        <MenuItem onSelect={() => scale.goToProject(project.id)}>Abrir</MenuItem>
        <MenuItem onSelect={() => void scale.renameProject(project)}>Cambiar el nombre</MenuItem>
        <MenuSeparator />
        <MenuLabel className="px-2.5 text-xs font-medium text-ink-mute">Mover a</MenuLabel>
        {PROJECT_GROUPS.filter((other) => other.id !== group).map((other) => (
          <MenuItem key={other.id} onSelect={() => scale.moveProject(project, other.id)}>
            {other.name}
          </MenuItem>
        ))}
        <MenuSeparator />
        {project.carpeta ? (
          <MenuItem onSelect={() => void navigate({ to: "/", search: { carpeta: project.carpeta ?? undefined } })}>
            Abrir la carpeta en la biblioteca
          </MenuItem>
        ) : null}
        <MenuItem
          onSelect={() =>
            void scale.updateProject(
              project.id,
              { oculto: !project.oculto },
              project.oculto ? "Vuelve a verse en el panel" : 'Oculto. Lo ves con "Ver todo"',
            )
          }
        >
          {project.oculto ? "Mostrar en el panel" : "Ocultar del panel"}
        </MenuItem>
        <MenuSeparator />
        <MenuItem variant="destructive" onSelect={() => void scale.deleteProject(project)}>
          Eliminar
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}

/**
 * The zone.
 *
 * @returns the zone.
 */
export function ProjectZone() {
  const scale = useScale();
  const [dragged, setDragged] = useState<Dragged | null>(null);
  const [over, setOver] = useState<ProjectGroupId | null>(null);

  const visible = scale.projectList.filter(
    (project) => scale.showAll || !project.oculto || project.id === scale.projectId,
  );
  const inGroup = (group: ProjectGroupId) => visible.filter((project) => projectGroupOf(project) === group);
  const hiddenCount = scale.projectList.filter((project) => project.oculto).length;
  const usedFolders = new Set(scale.projectList.map((project) => project.carpeta).filter(Boolean));
  const freeFolders = scale.folderList.filter(
    (folder) => !usedFolders.has(folder.id) && !folder.old && folder.name !== "Crudos",
  );
  const folderLabel = (folder: Folder) => {
    const parent = scale.folderList.find((candidate) => candidate.id === folder.parent);
    return parent ? `${parent.name} › ${folder.name}` : folder.name;
  };

  const startDrag = (event: DragEvent, what: Dragged) => {
    setDragged(what);
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", "project" in what ? what.project : what.folder);
  };
  const endDrag = () => {
    setDragged(null);
    setOver(null);
  };
  const drop = (event: DragEvent, group: ProjectGroupId) => {
    if (!dragged) return;
    event.preventDefault();
    const what = dragged;
    endDrag();
    if ("project" in what) {
      const project = scale.projectList.find((candidate) => candidate.id === what.project);
      if (project) scale.moveProject(project, group);
    } else {
      const folder = scale.folderList.find((candidate) => candidate.id === what.folder);
      if (folder) scale.folderToProject(folder, group);
    }
  };
  const draggedProject = dragged && "project" in dragged ? dragged.project : null;

  return (
    <section className="mt-[22px] border-y border-line" aria-label="Proyectos">
      {PROJECT_GROUPS.map((group) => (
        <div
          key={group.id}
          role="group"
          aria-label={group.name}
          className={cn(ROW, over === group.id && "bg-gold-from shadow-[inset_0_0_0_1.5px_var(--gold-line)]")}
          onDragOver={(event) => {
            if (!dragged) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = "move";
            setOver(group.id);
          }}
          onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(null);
          }}
          onDrop={(event) => drop(event, group.id)}
        >
          <span className={GROUP_NAME}>{group.name}</span>
          {inGroup(group.id).map((project) => {
            const current = project.id === scale.projectId;
            return (
              <span
                key={project.id}
                className={cn(
                  PILL,
                  "cursor-grab hover:border-[#b4b2c9]",
                  current && "border-ink bg-ink hover:border-ink",
                  project.oculto && "border-dashed opacity-55",
                  draggedProject === project.id && "opacity-35",
                )}
                draggable
                title={`${project.oculto ? "Oculto del panel · " : ""}Arrastralo a otro grupo para moverlo`}
                onDragStart={(event) => startDrag(event, { project: project.id })}
                onDragEnd={endDrag}
              >
                <button
                  type="button"
                  className={cn(OPEN, current && "text-paper")}
                  aria-pressed={current}
                  onClick={() => scale.goToProject(project.id)}
                >
                  {project.nombre}
                  {isWaitingForClaude(project) ? (
                    <i
                      className="ml-[7px] inline-block size-[7px] rounded-full bg-[#d97706] align-[1px]"
                      title="Esperando a Claude"
                    />
                  ) : null}
                </button>
                <ProjectMenu project={project} current={current} />
              </span>
            );
          })}
          <Tooltip label={`Nuevo proyecto en ${group.name}`}>
            <button
              type="button"
              className="inline-grid size-8 cursor-pointer place-items-center rounded-full border border-dashed border-[#c4c2d6] bg-transparent p-0 text-[17px] leading-none text-ink-faint hover:border-ink hover:text-ink"
              aria-label={`Nuevo proyecto en ${group.name}`}
              onClick={() => scale.newProject(group.id)}
            >
              +
            </button>
          </Tooltip>
        </div>
      ))}
      {scale.showAll ? (
        <div className={cn(ROW, "pt-3")} role="group" aria-label="Carpetas de la biblioteca">
          <span className={GROUP_NAME}>
            Biblioteca
            <small className="mt-[3px] block max-w-[112px] text-[11px] leading-[1.35] font-normal text-ink-faint">
              Arrastrá una carpeta a un grupo para trabajarla acá
            </small>
          </span>
          {freeFolders.length ? (
            freeFolders.map((folder) => (
              <span
                key={folder.id}
                className={cn(PILL, "cursor-grab hover:border-[#b4b2c9]")}
                draggable
                onDragStart={(event) => startDrag(event, { folder: folder.id })}
                onDragEnd={endDrag}
              >
                <button
                  type="button"
                  className={cn(OPEN, "pr-3 text-ink-soft sm:pr-3.5")}
                  title="Llevar esta carpeta a Contenido a escala"
                  onClick={() => scale.folderToProject(folder)}
                >
                  📁 {folderLabel(folder)}
                </button>
              </span>
            ))
          ) : (
            <span className="text-sm text-ink-mute">Todas tus carpetas ya son proyectos.</span>
          )}
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5 py-2.5">
        <Button variant="outline" size="sm" className="rounded-lg text-[13.5px]" onClick={() => scale.newProject()}>
          + Nuevo proyecto
        </Button>
        <Tooltip label="Muestra los proyectos ocultos y las carpetas de tu biblioteca">
          <span className="ml-auto flex items-center gap-[9px] text-[13px] text-ink-soft select-none">
            <Switch
              checked={scale.showAll}
              onCheckedChange={(checked) => scale.setShowAll(checked)}
              aria-label="Ver todo"
              label="Ver todo"
              className="items-center gap-[9px] text-[13px] font-normal text-ink-soft [&>span:first-child]:mt-0"
            />
            {hiddenCount ? (
              <small className="text-ink-faint">
                · {hiddenCount} oculto{hiddenCount > 1 ? "s" : ""}
              </small>
            ) : null}
          </span>
        </Tooltip>
      </div>
    </section>
  );
}
