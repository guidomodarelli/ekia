/**
 * The browser's microphone for the dictation tests: `navigator.mediaDevices.getUserMedia`, `MediaRecorder` and the
 * live `SpeechRecognition` (`webkitSpeechRecognition` in Safari). jsdom has none of them and there is no real microphone
 * in a test run, so these are the narrowest stand-ins of those platform APIs: they record nothing, hand over one chunk
 * of audio when stopped and let the test say what was «heard» live. `installFakeMicrophone` puts them on `window` and
 * returns how to take them out (call it in `afterEach`).
 */

/** What a test can say and see of the fake microphone. */
export interface FakeMicrophone {
  /** The live recognitions created, in order. */
  recognitions: FakeSpeechRecognition[];
  /** The recorders created, in order. */
  recorders: FakeMediaRecorder[];
  /** How many microphone tracks were closed. */
  stoppedTracks: () => number;
  /** Takes everything out of `window`. */
  uninstall: () => void;
}

/** The options of {@link installFakeMicrophone}. */
export interface FakeMicrophoneOptions {
  /** Whether the person allows the microphone (by default, yes). */
  allowed?: boolean;
  /** How long the browser takes to ask the person for it (by default, nothing). */
  asking?: Promise<void>;
  /** Whether there is a microphone (by default, yes). */
  connected?: boolean;
  /** Whether the browser writes live (by default, yes); Firefox has no SpeechRecognition. */
  liveRecognition?: boolean;
  /** The recording types the browser has (by default, Chromium's webm; the iPhone only has mp4). */
  recordingTypes?: string[];
  /** Whether the page is on HTTPS or localhost (by default, yes); the phone on the home wifi is not. */
  secureContext?: boolean;
}

/** A live recognition: the test calls {@link FakeSpeechRecognition.hear} with what the person said. */
export class FakeSpeechRecognition {
  lang = "";
  continuous = false;
  interimResults = false;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null = null;
  onend: (() => void) | null = null;
  started = 0;
  stopped = false;

  start(): void {
    this.started += 1;
  }

  /** What the browser hands over only after it is stopped (see {@link FakeSpeechRecognition.hearWhenStopped}). */
  private finalPhrases: string[] | null = null;

  stop(): void {
    this.stopped = true;
    const phrases = this.finalPhrases;
    if (!phrases) {
      this.onend?.();
      return;
    }
    // Chromium sends the last, final result a moment after stop(), and only then `end`
    setTimeout(() => {
      this.onresult?.({ results: phrases.map((transcript) => [{ transcript }]) });
      this.onend?.();
    }, 0);
  }

  /** The person said these phrases and the browser writes them only once it is stopped (its final result). */
  hearWhenStopped(...phrases: string[]): void {
    this.finalPhrases = phrases;
  }

  /** The browser heard these phrases (each one a result, as SpeechRecognition sends them). */
  hear(...phrases: string[]): void {
    this.onresult?.({ results: phrases.map((transcript) => [{ transcript }]) });
  }
}

/** A recorder that hands over one chunk of fake audio when it stops. */
export class FakeMediaRecorder {
  static supportedTypes: string[] = [];
  static instances: FakeMediaRecorder[] = [];
  state: "inactive" | "recording" = "inactive";
  mimeType: string;
  timeslice: number | undefined;
  ondataavailable: ((event: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;

  constructor(_stream: unknown, options?: { mimeType?: string }) {
    this.mimeType = options?.mimeType ?? "";
    FakeMediaRecorder.instances.push(this);
  }

  static isTypeSupported(type: string): boolean {
    return FakeMediaRecorder.supportedTypes.includes(type);
  }

  start(timeslice?: number): void {
    this.state = "recording";
    this.timeslice = timeslice;
  }

  stop(): void {
    this.state = "inactive";
    this.ondataavailable?.({ data: new Blob(["fake audio"], { type: this.mimeType }) });
    this.onstop?.();
  }
}

/**
 * Puts the fake microphone on `window`.
 *
 * @param options what the browser has and what the person allows.
 * @returns what the test sees and how to take it out.
 */
export function installFakeMicrophone(options: FakeMicrophoneOptions = {}): FakeMicrophone {
  const {
    allowed = true,
    connected = true,
    asking,
    liveRecognition = true,
    recordingTypes = ["audio/webm;codecs=opus"],
    secureContext = true,
  } = options;
  const recognitions: FakeSpeechRecognition[] = [];
  let stoppedTracks = 0;
  FakeMediaRecorder.supportedTypes = recordingTypes;
  FakeMediaRecorder.instances = [];
  class TrackedRecognition extends FakeSpeechRecognition {
    constructor() {
      super();
      recognitions.push(this);
    }
  }
  const previous = {
    mediaDevices: Object.getOwnPropertyDescriptor(navigator, "mediaDevices"),
    isSecureContext: Object.getOwnPropertyDescriptor(window, "isSecureContext"),
  };
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: {
      getUserMedia: async () => {
        await asking;
        if (!connected) throw new DOMException("Requested device not found", "NotFoundError");
        if (!allowed) throw new DOMException("Permission denied", "NotAllowedError");
        return { getTracks: () => [{ stop: () => void (stoppedTracks += 1) }] };
      },
    },
  });
  Object.defineProperty(window, "isSecureContext", { configurable: true, value: secureContext });
  Object.assign(window, { MediaRecorder: FakeMediaRecorder });
  if (liveRecognition) Object.assign(window, { webkitSpeechRecognition: TrackedRecognition });

  return {
    recognitions,
    recorders: FakeMediaRecorder.instances,
    stoppedTracks: () => stoppedTracks,
    uninstall: () => {
      const host = window as unknown as Record<string, unknown>;
      delete host.MediaRecorder;
      delete host.webkitSpeechRecognition;
      if (previous.mediaDevices) Object.defineProperty(navigator, "mediaDevices", previous.mediaDevices);
      else delete (navigator as unknown as Record<string, unknown>).mediaDevices;
      if (previous.isSecureContext) Object.defineProperty(window, "isSecureContext", previous.isSecureContext);
      else delete host.isSecureContext;
    },
  };
}
