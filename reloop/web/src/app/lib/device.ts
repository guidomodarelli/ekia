/** What the page needs to know about the device it runs on. */

/** Phones and tablets: Enter adds a line there (no hardware keyboard to send with), and there is no ⌃ Control. */
export const IS_PHONE = /iphone|ipad|android/i.test(navigator.userAgent);

/** The remote Worker marks cloud pages explicitly. The local development shell does not inject a flag. */
export function hasLocalWorkspace() {
  return (window as { RELOOP_LOCAL?: number }).RELOOP_LOCAL !== 0;
}
