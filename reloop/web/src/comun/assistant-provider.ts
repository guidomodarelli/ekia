/** Motores locales que Faro puede usar. Cada uno requiere su propia sesión. */
export const ASSISTANT_PROVIDERS = { claude: "Claude", codex: "ChatGPT (Codex)" } as const;
export type AssistantProvider = keyof typeof ASSISTANT_PROVIDERS;
export type WatchUpdate = { enabled: boolean } | { provider: AssistantProvider };

export const isAssistantProvider = (value: unknown): value is AssistantProvider =>
  typeof value === "string" && Object.hasOwn(ASSISTANT_PROVIDERS, value);

/** Sin una elección explícita se conserva el motor inicial de Reloop. */
export const providerOf = (state?: { provider?: AssistantProvider } | null): AssistantProvider =>
  state?.provider ?? "claude";

/** Estados que puede comunicar el equipo al consultar por trabajo. */
export function installationOf(value: unknown): Installation {
  return value === "ready" || value === "needs_authorization" || value === "not_installed" ? value : null;
}
export type Installation = "ready" | "needs_authorization" | "not_installed" | null;
