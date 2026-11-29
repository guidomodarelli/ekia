/**
 * Sign in with the Felia account, once (`POST /api/login`). On the computer's Felia and through the phone's door the
 * server already sets the session, so this only shows on a Felia with accounts.
 */
import { createSignal } from "solid-js";
import type { JSX } from "@solidjs/web";
import { useApi } from "../../api/api-context.tsx";
import { STORAGE_KEYS } from "./lite-constants.ts";
import { readPreference, savePreference } from "./lite-storage.ts";
import { reasonForPerson } from "../../components/api-error-notice.tsx";
import styles from "./lite.module.css";

/**
 * The sign-in screen.
 *
 * @param props why it is showing (an expired session) and what to do once signed in.
 * @returns the screen.
 */
export function LoginPage(props: { notice: string; onSignedIn: () => void }): JSX.Element {
  const api = useApi();
  // read from the fields when sending, as the person (or the phone's password manager) left them
  let emailField!: HTMLInputElement;
  let passwordField!: HTMLInputElement;
  const [errorText, setErrorText] = createSignal<string | null>(null);
  const [sending, setSending] = createSignal(false);

  async function signIn(): Promise<void> {
    const email = emailField.value.trim();
    const password = passwordField.value;
    if (!email || !password) {
      setErrorText("Poné tu mail y tu contraseña.");
      return;
    }
    setSending(true);
    setErrorText("");
    try {
      const answer = await api.send<{ token: string; name?: string }>("POST", "/api/login", {
        email,
        password,
      });
      savePreference(STORAGE_KEYS.token, answer.token);
      if (!readPreference(STORAGE_KEYS.name))
        savePreference(STORAGE_KEYS.name, String(answer.name || "Vos").split(" ")[0] ?? "Vos");
      passwordField.value = "";
      props.onSignedIn();
    } catch (loginError) {
      setErrorText(reasonForPerson(loginError));
    } finally {
      setSending(false);
    }
  }

  return (
    <section class={styles.login}>
      <img src="/icon.svg" alt="" class={styles.loginIcon} />
      <h1 class={`font-serif ${styles.loginTitle}`}>Felia Lite</h1>
      <p class={styles.loginText}>
        Revisá videos y leé tus guiones desde el celu. Entrá con tu cuenta de Felia una sola vez.
      </p>
      <label class={styles.field}>
        Mail
        <input
          type="email"
          autocomplete="username"
          inputmode="email"
          autocapitalize="off"
          ref={(element) => (emailField = element)}
        />
      </label>
      <label class={styles.field}>
        Contraseña
        <input
          type="password"
          autocomplete="current-password"
          ref={(element) => (passwordField = element)}
          onKeyDown={(event) => {
            if (event.key === "Enter") void signIn();
          }}
        />
      </label>
      <p class={styles.errorLine} role="alert">
        {errorText() ?? props.notice}
      </p>
      <button
        type="button"
        class={[styles.button, styles.buttonInk, styles.loginButton]}
        disabled={sending()}
        onClick={() => void signIn()}
      >
        Entrar
      </button>
    </section>
  );
}
