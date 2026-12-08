/**
 * The `Range` header of a request for a file (a video seeks and resumes with it), as RFC 9110 reads it for one range:
 * `bytes=a-b`, `bytes=a-` and `bytes=-n`.
 */

/** The bytes to send, both ends included. */
export interface ByteRange {
  start: number;
  end: number;
}

/**
 * What a `Range` header asks of a file.
 *
 * @param header the header's value, or undefined when the request has none.
 * @param size the file's size in bytes.
 * @returns the range to answer with 206, `null` when the whole file goes (no header, or one this server does not
 *   read: several ranges, another unit, a malformed one), or `"unsatisfiable"` for a range outside the file (416).
 */
export function parseByteRange(header: string | undefined, size: number): ByteRange | null | "unsatisfiable" {
  const asked = header ? /^bytes=(\d*)-(\d*)$/.exec(header.trim()) : null;
  if (!asked) return null;
  const [, from = "", to = ""] = asked;
  if (from === "" && to === "") return null;
  if (from === "") {
    // the last `to` bytes
    const length = Number(to);
    if (length === 0 || size === 0) return "unsatisfiable";
    return { start: Math.max(0, size - length), end: size - 1 };
  }
  const start = Number(from);
  // `a-b` with b before a is not a range: the whole file goes
  if (to !== "" && Number(to) < start) return null;
  if (start >= size) return "unsatisfiable";
  return { start, end: to === "" ? size - 1 : Math.min(Number(to), size - 1) };
}
