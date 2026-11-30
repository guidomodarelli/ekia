/** The texts Reloop Lite builds from the data: timecodes, durations, sizes, file names and the scripts' safe HTML. */
import { describe, expect, it } from "vitest";
import {
  downloadFileName,
  minutesSeconds,
  scriptPlainText,
  scriptRichText,
  scriptWordCount,
  timecode,
} from "../../web/src/app/routes/lite/lite-format.ts";
import { fileSizeText } from "../../web/src/app/lib/file-size.ts";

describe("lite-format", () => {
  it("writes the timecode like Reloop on the computer (minutes:seconds:frames, hours only when there are)", () => {
    expect(timecode(0, 25)).toBe("00:00:00");
    expect(timecode(61.5, 25)).toBe("01:01:12");
    expect(timecode(3725.04, 25)).toBe("01:02:05:01");
    expect(minutesSeconds(75.9)).toBe("1:15");
    expect(minutesSeconds(-3)).toBe("0:00");
  });

  it("says sizes in MB or GB with a comma", () => {
    expect(fileSizeText(300_000)).toBe("1 MB");
    expect(fileSizeText(123_400_000)).toBe("123 MB");
    expect(fileSizeText(1_250_000_000)).toBe("1,3 GB");
  });

  it("names a downloaded file after its title, cut at a whole word and never twice the same", () => {
    const used = new Set<string>();
    expect(downloadFileName("Reel: «uno» / final", used)).toBe("Reel uno final");
    expect(downloadFileName("Reel: «uno» / final", used)).toBe("Reel uno final (2)");
    expect(downloadFileName("", used)).toBe("video");
    const long = downloadFileName("palabra ".repeat(20), used);
    expect(long.length).toBeLessThanOrEqual(70);
    expect(long.endsWith("palabra")).toBe(true);
  });

  it("keeps only <em> and <br> of a script's text, and counts its words", () => {
    expect(scriptRichText('Hola <em>vos</em><br><img src=x onerror="alert(1)">')).toBe("Hola <em>vos</em><br>");
    expect(scriptPlainText("Hola <em>vos</em><br>che")).toBe("Hola vos che");
    expect(scriptWordCount(["Esto <em>cambia</em> todo", "y &amp; más"])).toBe(5);
  });
});
