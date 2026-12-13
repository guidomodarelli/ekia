/**
 * Sign in with the Reloop account, once (`POST /api/login`). On the computer's Reloop and through the phone's door the
 * server already sets the session, so this only shows on a Reloop with accounts.
 */
import { useId, useRef, useState } from "react";
import { Button } from "../../../ui/button.tsx";
import { Label, TextInput } from "../../../ui/fields.tsx";
import { useApi } from "../../api/api-context.tsx";
import { reasonForPerson } from "../../components/api-error-notice.tsx";
import { STORAGE_KEYS } from "./lite-constants.ts";
import { readPreference, savePreference } from "./lite-storage.ts";

/**
 * The sign-in screen.
 *
 * @param props why it is showing (an expired session) and what to do once signed in.
 * @returns the screen.
 */
export function LoginPage({ notice, onSignedIn }: { notice: string; onSignedIn: () => void }) {
  const api = useApi();
  // read from the fields when sending, as the person (or the phone's password manager) left them
  const emailField = useRef<HTMLInputElement | null>(null);
  const passwordField = useRef<HTMLInputElement | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const emailId = useId();
  const passwordId = useId();

  async function signIn(): Promise<void> {
    const email = emailField.current?.value.trim() ?? "";
    const password = passwordField.current?.value ?? "";
    if (!email || !password) {
      setErrorText("Poné tu mail y tu contraseña.");
      return;
    }
    setSending(true);
    setErrorText("");
    try {
      const answer = await api.call(api.rpc.api.login.$post({ json: { email, password } }));
      savePreference(STORAGE_KEYS.token, answer.token);
      if (!readPreference(STORAGE_KEYS.name))
        savePreference(STORAGE_KEYS.name, String(answer.name || "Vos").split(" ")[0] ?? "Vos");
      if (passwordField.current) passwordField.current.value = "";
      setSending(false);
      onSignedIn();
    } catch (loginError) {
      setSending(false);
      setErrorText(reasonForPerson(loginError));
    }
  }

  return (
    <section className="mx-auto flex min-h-svh max-w-[420px] flex-col justify-center gap-3.5 px-6 pt-[calc(24px+env(safe-area-inset-top,0px))] pb-[calc(24px+max(env(safe-area-inset-bottom,0px),22px))]">
      <img src="/icon.svg" alt="" className="size-[66px] rounded-2xl" />
      <h1 className="mt-3 mb-1 display-title text-[46px] leading-none">Reloop Lite</h1>
      <p className="mb-1.5 text-[15px] text-muted-foreground">
        Revisá videos y leé tus guiones desde el celu. Entrá con tu cuenta de Reloop una sola vez.
      </p>
      <div className="grid gap-2">
        <Label htmlFor={emailId}>Mail</Label>
        <TextInput
          id={emailId}
          ref={emailField}
          type="email"
          autoComplete="username"
          inputMode="email"
          autoCapitalize="off"
          className="select-text"
        />
      </div>
      <div className="grid gap-2">
        <Label htmlFor={passwordId}>Contraseña</Label>
        <TextInput
          id={passwordId}
          ref={passwordField}
          type="password"
          autoComplete="current-password"
          className="select-text"
          onKeyDown={(event) => {
            if (event.key === "Enter") void signIn();
          }}
        />
      </div>
      <p className="min-h-5 text-sm text-destructive" role="alert">
        {errorText ?? notice}
      </p>
      <Button size="lg" disabled={sending} onClick={() => void signIn()}>
        Entrar
      </Button>
    </section>
  );
}
