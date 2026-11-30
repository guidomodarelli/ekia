/** What the page needs to know about the device it runs on. */

/** Phones and tablets: Enter adds a line there (no hardware keyboard to send with), and there is no ⌃ Control. */
export const IS_PHONE = /iphone|ipad|android/i.test(navigator.userAgent);
