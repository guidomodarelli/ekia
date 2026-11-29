/**
 * Signing in, for a Felia that is not on the computer (on the computer the server signs the owner in by itself):
 * shown when Felia answers 401 to «who am I». It saves the session where every page reads it (`felia_token`).
 */
import { useQueryClient } from "@tanstack/solid-query";
import { createSignal } from "solid-js";
import type { JSX } from "@solidjs/web";
import { useApi } from "../../api/api-context.tsx";
import { writeStoredText } from "../../api/queries/library-local-copy.ts";
import { messageForPerson } from "../../components/api-error-notice.tsx";
import styles from "./library.module.css";

/**
 * The sign-in sheet.
 *
 * @returns the sheet.
 */
export function LoginSheet(): JSX.Element {
  const api = useApi();
  const queryClient = useQueryClient();
  const [error, setError] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  let emailInput: HTMLInputElement | undefined;
  let passwordInput: HTMLInputElement | undefined;
  const signIn = async (event: SubmitEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { token } = await api.send<{ token: string }>("POST", "/api/login", {
        email: emailInput?.value ?? "",
        password: passwordInput?.value ?? "",
      });
      writeStoredText(localStorage, "felia_token", token);
      await queryClient.invalidateQueries();
    } catch (loginError) {
      setError(messageForPerson(loginError));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div class="modal">
      <form class={`sheet ${styles.login}`} aria-labelledby="login-title" onSubmit={signIn}>
        <img src="/logo.svg" alt="Felia" class={styles.loginLogo} />
        <h2 id="login-title" class={`font-serif ${styles.loginTitle}`}>
          Iniciá sesión
        </h2>
        <p class={styles.loginText}>Con tu mail.</p>
        <input
          ref={(element) => {
            emailInput = element;
          }}
          type="email"
          placeholder="tu@mail.com"
          autocomplete="username"
          aria-label="Mail"
        />
        <input
          ref={(element) => {
            passwordInput = element;
          }}
          type="password"
          placeholder="Contraseña"
          autocomplete="current-password"
          aria-label="Contraseña"
        />
        <p class={styles.loginError}>{error()}</p>
        <button type="submit" class="btn-ink" disabled={busy()}>
          Entrar
        </button>
      </form>
    </div>
  );
}
