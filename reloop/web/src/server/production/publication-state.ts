/** Whether a piece is out there. It imports only types: both the catalog and the storage of a video read it. */
import type { Revision } from "../../comun/outcomes.ts";
import type { Publication } from "../../comun/production/catalog.ts";

export const PUBLICATIONS = "production/publications/";
export const publicationKey = (key: string) => PUBLICATIONS + key + ".json";
/** The network's numbers exist only once it is out there. What the person marked by hand after them wins. */
export const isMeasuredLast = (mark: Publication | undefined, result: Revision | undefined): result is Revision =>
  !!result && (!mark || result.savedAt > mark.updatedAt);
export const isOut = (mark: Publication | undefined, result: Revision | undefined) =>
  isMeasuredLast(mark, result) || !!mark?.published;
