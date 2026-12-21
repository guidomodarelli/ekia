/** The same library identifier in browser links and server requests. */
export const isVideoId = (id: unknown): id is string => typeof id === "string" && /^[a-f0-9]{10}$/.test(id);
