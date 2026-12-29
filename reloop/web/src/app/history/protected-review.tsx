/**
 * What a change does to what the person protected, before it goes in. Protected words that would be lost have to be
 * unlocked one by one. A protected idea is read by the person: Reloop does not judge whether other words still say it.
 */
import { protectedText } from "../../comun/protections.ts";
import type { ProtectedPreview } from "../../comun/revisions.ts";
import { Checkbox } from "../../ui/fields.tsx";
import { Notice } from "../../ui/notice.tsx";
import { changedText, checksText } from "../routes/preproduction/reading-notes.ts";

export function ProtectedReview({
  preview: { broken, meanings, unread },
  partial,
  unlocked,
  disabled,
  onUnlock,
}: {
  preview: ProtectedPreview;
  /** Only some of the changes go in, and what was said about the ideas was about all of them. */
  partial: boolean;
  unlocked: readonly string[];
  disabled: boolean;
  onUnlock: (unlocked: string[]) => void;
}) {
  return (
    <>
      {broken.length ? (
        <Notice tone="warning" title="Este cambio toca algo que protegiste.">
          <ul className="m-0 mt-1 grid list-none gap-2 p-0">
            {broken.map((protection) => {
              const text = protectedText(protection);
              return (
                <li key={protection.id}>
                  <label className="flex items-start gap-2 text-sm [overflow-wrap:anywhere]">
                    <Checkbox
                      className="mt-0.5"
                      disabled={disabled}
                      checked={unlocked.includes(protection.id)}
                      onCheckedChange={(checked) =>
                        onUnlock([
                          ...unlocked.filter((id) => id !== protection.id),
                          ...(checked === true ? [protection.id] : []),
                        ])
                      }
                    />
                    <span>
                      Desbloquear {text}
                      {protection.mode === "meaning" ? ". Faro avisó que el cambio no lo respeta" : ""}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        </Notice>
      ) : null}
      {meanings.length ? (
        <Notice tone="info" title="Fijate que siga diciendo lo que protegiste.">
          <ul className="m-0 mt-1 grid list-none gap-2 p-0">
            {meanings.map(({ protection, kept }) => (
              <li key={protection.id} className="[overflow-wrap:anywhere]">
                <span className="font-medium">{protectedText(protection)}.</span>{" "}
                {kept
                  ? `Faro dice${partial ? " sobre la propuesta entera" : ""}: ${kept}`
                  : "Nadie lo comprobó en este cambio."}
              </li>
            ))}
          </ul>
        </Notice>
      ) : null}
      {unread.length ? (
        <Notice tone="info" title="Vuelve a ser un borrador hasta que alguien lo lea.">
          <ul className="m-0 mt-1 grid list-none gap-2 p-0">
            {unread.map(({ opening, changed }) => (
              <li key={opening}>
                {opening === 1 ? "Gancho" : `Gancho ${opening}`}: {changedText(changed)}. {checksText(changed)}
              </li>
            ))}
          </ul>
        </Notice>
      ) : null}
    </>
  );
}
