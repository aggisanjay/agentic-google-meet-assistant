import { useEffect, useRef, useState } from "react";
import { Mic, Square } from "lucide-react";

type Recognition = {
  lang: string;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: (e: {
    results: ArrayLike<ArrayLike<{ transcript: string }>>;
  }) => void;
  onend: () => void;
  onerror: (e: { error: string }) => void;
};
type SpeechWindow = Window & {
  SpeechRecognition?: new () => Recognition;
  webkitSpeechRecognition?: new () => Recognition;
};

export function Voice({
  onText,
  onError,
  disabled,
}: {
  onText: (text: string) => void;
  onError: (message: string) => void;
  disabled: boolean;
}) {
  const active = useRef<Recognition | null>(null);
  const [listening, set] = useState(false);
  function stop() {
    const r = active.current;
    active.current = null;
    r?.abort();
  }
  useEffect(() => stop, []);
  useEffect(() => {
    if (disabled) {
      stop();
      set(false);
    }
  }, [disabled]);
  function toggle() {
    if (active.current) {
      active.current.stop();
      return;
    }
    const w = window as SpeechWindow;
    const Engine = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Engine)
      return onError(
        "Voice input is unavailable in this browser. Type your request instead.",
      );
    try {
      const r = new Engine();
      active.current = r;
      r.lang = navigator.language || "en-US";
      r.onresult = (e) => {
        if (active.current === r) onText(e.results[0][0].transcript);
      };
      r.onend = () => {
        if (active.current === r) {
          set(false);
          active.current = null;
        }
      };
      r.onerror = () => {
        if (active.current === r)
          onError(
            "Couldn’t hear you. Check microphone access or type your request.",
          );
      };
      onError("");
      set(true);
      r.start();
    } catch {
      set(false);
      active.current = null;
      onError("Could not start your microphone. Type your request instead.");
    }
  }
  const label = listening ? "Stop listening" : "Dictate a request";
  return (
    <button
      className="mic"
      title={label}
      aria-label={label}
      aria-pressed={listening}
      type="button"
      onClick={toggle}
      disabled={disabled}
    >
      {listening ? (
        <>
          <Square size={14} /> Listening
        </>
      ) : (
        <Mic size={18} />
      )}
    </button>
  );
}
