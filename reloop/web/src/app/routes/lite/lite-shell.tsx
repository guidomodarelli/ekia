/**
 * The frame of every Lite screen: the session (without one it asks to sign in; on the computer's Reloop the server sets
 * it to «local»), the phone's `<head>` (manifest for the home screen, icon, no zoom), the notices at the top and the
 * shared layers (sheets, download). A 401 from Reloop with a session means it expired: it goes back to the sign-in.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { useTopNotices } from "../../../ui/toaster.tsx";
import { ApiError } from "../../api/api-client.ts";
import { PHONE_HEAD, STORAGE_KEYS } from "./lite-constants.ts";
import { readPreference, savePreference } from "./lite-storage.ts";
import { LiteUiProvider } from "./lite-ui.tsx";
import { LoginPage } from "./login-page.tsx";

/** Reloop's message when the session expired (the same as the old page). */
const SESSION_EXPIRED = "Tu sesión venció: volvé a entrar.";

/**
 * Puts the phone's tags in the `<head>`, keeps the whole page from bouncing, and takes them out (restoring the viewport)
 * when Lite leaves.
 *
 * @returns the cleanup.
 */
function installPhoneHead(): () => void {
  const added: Element[] = [];
  const add = (tag: "link" | "meta", attributes: Record<string, string>): void => {
    const element = document.createElement(tag);
    for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
    document.head.append(element);
    added.push(element);
  };
  add("link", { rel: "manifest", href: PHONE_HEAD.manifest });
  add("link", { rel: "apple-touch-icon", href: PHONE_HEAD.touchIcon });
  add("meta", { name: "apple-mobile-web-app-capable", content: "yes" });
  add("meta", { name: "mobile-web-app-capable", content: "yes" });
  add("meta", { name: "apple-mobile-web-app-title", content: PHONE_HEAD.title });
  add("meta", { name: "apple-mobile-web-app-status-bar-style", content: "default" });
  add("meta", { name: "theme-color", content: PHONE_HEAD.themeColor });
  const viewport = document.head.querySelector<HTMLMetaElement>('meta[name="viewport"]');
  const previousViewport = viewport?.content;
  if (viewport) viewport.content = PHONE_HEAD.viewport;
  // a touch app: no bounce of the whole page while it is open
  const rootStyle = document.documentElement.style;
  const previousOverscroll = rootStyle.overscrollBehaviorY;
  rootStyle.overscrollBehaviorY = "none";
  return () => {
    for (const element of added) element.remove();
    if (viewport && previousViewport !== undefined) viewport.content = previousViewport;
    rootStyle.overscrollBehaviorY = previousOverscroll;
  };
}

/**
 * Wraps a Lite screen.
 *
 * @param props the screen.
 * @returns the frame.
 */
export function LiteShell({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [signedIn, setSignedIn] = useState(() => !!readPreference(STORAGE_KEYS.token));
  const [loginNotice, setLoginNotice] = useState("");
  useTopNotices(true);

  useEffect(() => {
    const expireOn401 = (error: unknown): void => {
      if (error instanceof ApiError && error.status === 401 && readPreference(STORAGE_KEYS.token)) {
        savePreference(STORAGE_KEYS.token, null);
        queryClient.clear();
        setLoginNotice(SESSION_EXPIRED);
        setSignedIn(false);
      }
    };
    const removeHead = installPhoneHead();
    const stopQueries = queryClient.getQueryCache().subscribe((event) => {
      if (event.type === "updated" && event.action.type === "error") expireOn401(event.action.error);
    });
    const stopMutations = queryClient.getMutationCache().subscribe((event) => {
      if (event.type === "updated" && event.action.type === "error") expireOn401(event.action.error);
    });
    return () => {
      removeHead();
      stopQueries();
      stopMutations();
    };
  }, [queryClient]);

  return (
    <LiteUiProvider>
      <div className="min-h-svh bg-background text-[15px] leading-[1.4] text-foreground select-none [-webkit-tap-highlight-color:transparent]">
        {signedIn ? (
          children
        ) : (
          <LoginPage
            notice={loginNotice}
            onSignedIn={() => {
              setLoginNotice("");
              setSignedIn(true);
            }}
          />
        )}
      </div>
    </LiteUiProvider>
  );
}
