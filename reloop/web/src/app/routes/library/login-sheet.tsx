/**
 * Signing in, for a Reloop that is not on the computer (on the computer the server signs the owner in by itself):
 * shown when Reloop answers 401 to «who am I». It saves the session where every page reads it (`auth_token`). It cannot
 * be closed: without a session there is nothing to show.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Button } from "../../../ui/button.tsx";
import { Dialog } from "../../../ui/dialog.tsx";
import { TextInput } from "../../../ui/fields.tsx";
import { useApi } from "../../api/api-context.tsx";
import { writeStoredText } from "../../api/queries/library-local-copy.ts";
import { messageForPerson } from "../../components/api-error-notice.tsx";

/** Where every page reads the session from. */
const AUTH_TOKEN_KEY = "auth_token";

/**
 * The sign-in dialog.
 *
 * @returns the dialog.
 */
export function LoginSheet() {
  const api = useApi();
  const queryClient = useQueryClient();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const signIn = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setProblem("");
    try {
      const { token } = await api.call(api.rpc.api.login.$post({ json: { email, password } }));
      writeStoredText(localStorage, AUTH_TOKEN_KEY, token);
      await queryClient.invalidateQueries();
    } catch (loginError) {
      console.error("LoginSheet:signIn failed", loginError);
      setProblem(messageForPerson(loginError));
    }
    setBusy(false);
  };
  return (
    <Dialog
      open
      onOpenChange={() => undefined}
      hideCloseButton
      title={
        <>
          <img src="/logo.svg" alt="" aria-hidden="true" className="mb-6 block h-7" />
          <span className="font-serif text-[30px] font-normal">Iniciá sesión</span>
        </>
      }
      description="Con tu mail."
    >
      <form className="grid gap-2.5" onSubmit={(event) => void signIn(event)}>
        <TextInput
          type="email"
          placeholder="tu@mail.com"
          autoComplete="username"
          aria-label="Mail"
          value={email}
          onChange={(event) => setEmail(event.currentTarget.value)}
        />
        <TextInput
          type="password"
          placeholder="Contraseña"
          autoComplete="current-password"
          aria-label="Contraseña"
          value={password}
          onChange={(event) => setPassword(event.currentTarget.value)}
        />
        <p className="m-0 min-h-[18px] text-[13px] text-destructive" role={problem ? "alert" : undefined}>
          {problem}
        </p>
        <Button type="submit" variant="default" disabled={busy}>
          Entrar
        </Button>
      </form>
    </Dialog>
  );
}
