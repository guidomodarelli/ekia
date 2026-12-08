/**
 * What the phone does with a screen's file to publish it: «Guardar» (the browser downloads it with its name) and, when the
 * browser's share sheet takes files, «Compartir». Sharing is in two taps, as the download of videos to Photos is: the first
 * brings the file (the button says «Preparando…»), the second opens the share sheet from a tap of its own, which Safari
 * requires and a long download would otherwise lose.
 */
import { Download, Share } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "../../../ui/button.tsx";
import { Spinner } from "../../../ui/feedback.tsx";
import { useApi } from "../../api/api-context.tsx";
import { storyFileUrl, type StoryMedia } from "../../api/queries/stories.ts";
import { reasonForPerson } from "../../components/api-error-notice.tsx";
import { useLiteUi } from "./lite-ui.tsx";
import { canShareStoryFile, fetchStoryFile, isShareDismissed } from "./story-file.ts";

/** Where the sharing is: nothing started, the file coming, or the file here and waiting for the second tap. */
type ShareStep = "idle" | "preparing" | "ready";

interface StoryFileActionsProps {
  storyId: string;
  position: number;
  media: StoryMedia;
}

/**
 * The buttons. What is prepared to share belongs to one file: when the screen's file is replaced (from the computer) the
 * buttons start over, so a file that was already prepared or still coming is never the one that gets shared.
 *
 * @param props the story, the screen's place (it names the buttons) and its file.
 * @returns «Guardar» and, when the browser can, «Compartir».
 */
export function StoryFileActions(props: StoryFileActionsProps) {
  return <StoryFileButtons key={props.media.id} {...props} />;
}

function StoryFileButtons({ storyId, position, media }: StoryFileActionsProps) {
  const api = useApi();
  const ui = useLiteUi();
  const [step, setStep] = useState<ShareStep>("idle");
  const prepared = useRef<File | null>(null);
  const canShare = canShareStoryFile(media);

  async function prepare(): Promise<void> {
    setStep("preparing");
    try {
      prepared.current = await fetchStoryFile(api, storyId, media);
      setStep("ready");
    } catch (fetchError) {
      console.error(`lite:prepareStoryFile no se pudo traer ${media.id} de la historia ${storyId}`, fetchError);
      ui.fail(`No se pudo preparar el archivo de la pantalla ${position}: ${reasonForPerson(fetchError)}`);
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
        `lite:shareStoryFile la hoja de compartir falló para ${media.id} de la historia ${storyId}`,
        shareError,
      );
      ui.fail(`No se pudo compartir el archivo de la pantalla ${position}: ${reasonForPerson(shareError)}`);
    }
  }

  return (
    <>
      <Button asChild variant="outline" size="lg">
        <a
          href={storyFileUrl(storyId, media.id, true)}
          download={media.name}
          aria-label={`Guardar el archivo de la pantalla ${position}`}
        >
          <Download aria-hidden />
          Guardar
        </a>
      </Button>
      {canShare ? (
        step === "ready" ? (
          <Button
            size="lg"
            aria-label={`Abrir las opciones para compartir el archivo de la pantalla ${position}`}
            onClick={() => void share()}
          >
            <Share aria-hidden />
            Tocá para compartir
          </Button>
        ) : (
          <Button
            variant="outline"
            size="lg"
            disabled={step === "preparing"}
            aria-label={`Compartir el archivo de la pantalla ${position}`}
            onClick={() => void prepare()}
          >
            {step === "preparing" ? <Spinner aria-hidden /> : <Share aria-hidden />}
            {step === "preparing" ? "Preparando…" : "Compartir"}
          </Button>
        )
      ) : null}
    </>
  );
}
