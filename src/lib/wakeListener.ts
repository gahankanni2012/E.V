/**
 * Local zero-API-cost wake-phrase listener using the browser Web Speech API.
 * Active only while E.V. is in STANDBY mode, listening for "E.V., wake up, buddy".
 */

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

/**
 * Matches natural speech-to-text spellings of "E.V., wake up, buddy".
 */
function matchesWakePhrase(raw: string): boolean {
  const clean = raw
    .toLowerCase()
    .replace(/[.,!?;:'"()-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!clean) return false;

  // Direct phrase variants produced by Chrome/Edge SpeechRecognition for "E.V., wake up, buddy"
  return (
    /\b(e\s*v|ev|evie|heavy|ivy|eevee|edie)\b.*\bwake\s*up\b.*\bbuddy\b/.test(clean) ||
    /\bwake\s*up\s+buddy\b/.test(clean)
  );
}

export class EvWakeListener {
  private recognition: SpeechRecognitionLike | null = null;
  private shouldRun = false;
  private restartTimer: number | null = null;
  private triggered = false;

  start(onWake: () => void): void {
    if (this.shouldRun) return;
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) return;

    this.shouldRun = true;
    this.triggered = false;

    const boot = () => {
      if (!this.shouldRun || this.triggered) return;
      try {
        const rec = new Ctor();
        rec.continuous = true;
        rec.interimResults = true;
        rec.lang = 'en-IN';

        rec.onresult = (event) => {
          if (this.triggered || !this.shouldRun) return;
          for (let i = event.resultIndex; i < event.results.length; i++) {
            const res = event.results[i];
            if (!res) continue;
            for (let j = 0; j < res.length; j++) {
              const transcript = res[j]?.transcript || '';
              if (matchesWakePhrase(transcript)) {
                this.triggered = true;
                this.stop();
                onWake();
                return;
              }
            }
          }
        };

        rec.onerror = (event) => {
          // Stop looping if microphone permission is explicitly denied
          if (event?.error === 'not-allowed' || event?.error === 'service-not-allowed') {
            this.shouldRun = false;
          }
        };

        rec.onend = () => {
          this.recognition = null;
          if (this.shouldRun && !this.triggered) {
            if (this.restartTimer !== null) window.clearTimeout(this.restartTimer);
            this.restartTimer = window.setTimeout(boot, 350);
          }
        };

        this.recognition = rec;
        rec.start();
      } catch {
        this.recognition = null;
      }
    };

    boot();
  }

  stop(): void {
    this.shouldRun = false;
    if (this.restartTimer !== null) {
      window.clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    if (this.recognition) {
      try {
        this.recognition.onend = null;
        this.recognition.abort();
      } catch {
        // ignore
      }
      this.recognition = null;
    }
  }
}
