import { Share } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "../../../ui/button.tsx";
import { Spinner } from "../../../ui/feedback.tsx";
import { useApi } from "../../api/api-context.tsx";
import { type StoryMedia } from "../../api/queries/stories.ts";
import { reasonForPerson } from "../../components/api-error-notice.tsx";
import { notify } from "../../../ui/toaster.tsx";
import { canShareStoryFile, fetchStoryFile, isShareDismissed } from "./story-file.ts";

/** Where the sharing is: nothing started, the file coming, or the file here and waiting for the second tap. */
type ShareStep = "idle" | "preparing" | "ready";

interface StoryFileActionsProps {
  storyId: string;
  position: number;
  media: StoryMedia;
}

/**
 * Safari requiere otro toque cuando el archivo ya está descargado. Cada medio
 * nuevo reemplaza el control y deja sin efecto la descarga previa.
 */
export function ShareStoryFileButton(props: StoryFileActionsProps) {
  return canShareStoryFile(props.media) ? <ShareFile key={props.media.id} {...props} /> : null;
}

function ShareFile({ storyId, position, media }: StoryFileActionsProps) {
  const api = useApi();
  const [step, setStep] = useState<ShareStep>("idle");
  const prepared = useRef<File | null>(null);

  async function prepare(): Promise<void> {
    setStep("preparing");
    try {
      prepared.current = await fetchStoryFile(api, storyId, media);
      setStep("ready");
    } catch (fetchError) {
      console.error(
        `StoryFileActions:prepareStoryFile no se pudo traer ${media.id} de la historia ${storyId}`,
        fetchError,
      );
      notify.error(`No se pudo preparar el archivo de la pantalla ${position}: ${reasonForPerson(fetchError)}`);
      setStep("idle");
    }
  }

  async function share(): Promise<void> {
    const file = prepared.current;
    prepared.current = null;
    setStep("idle");
    if (!file) return;
    try {
      await navigator.share({ files: [file] });
    } catch (shareError) {
      if (isShareDismissed(shareError)) return;
      console.error(
        `StoryFileActions:shareStoryFile la hoja de compartir falló para ${media.id} de la historia ${storyId}`,
        shareError,
      );
      notify.error(`No se pudo compartir el archivo de la pantalla ${position}: ${reasonForPerson(shareError)}`);
    }
  }

  const ready = step === "ready";
  const preparing = step === "preparing";
  return (
    <Button
      variant={ready ? "default" : "outline"}
      size="sm"
      disabled={preparing}
      aria-label={
        ready
          ? `Abrir las opciones para compartir el archivo de la pantalla ${position}`
          : `Compartir el archivo de la pantalla ${position}`
      }
      onClick={() => void (ready ? share() : prepare())}
    >
      {preparing ? <Spinner aria-hidden /> : <Share aria-hidden />}
      {preparing ? "Preparando…" : ready ? "Tocá para compartir" : "Compartir"}
    </Button>
  );
}
