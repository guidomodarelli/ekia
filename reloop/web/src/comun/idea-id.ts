/** Native idea ids can be reserved before a request, including on a phone accessing the kit over HTTP. */
const IDEA_BYTES = 6;
const pattern = new RegExp("^[a-f0-9]{" + 2 * IDEA_BYTES + "}$");
export const isIdeaId = (id: string) => pattern.test(id);
export const newIdeaId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(IDEA_BYTES)), (value) => value.toString(16).padStart(2, "0")).join(
    "",
  );
