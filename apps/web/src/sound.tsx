import { useEffect, useRef, useState } from "react";
import { Volume2, VolumeX } from "lucide-react";
import type { Snapshot } from "../../../packages/shared/src/index.ts";
import { Soundscape } from "./audio";

/** Luôn bắt đầu ở trạng thái tắt. Chỉ nguồn OBS có ?audio=1 mới tự bật. */
export function useSound(
  state: Snapshot | undefined,
  { enabled = true, overlay = false } = {},
) {
  const sound = useRef<Soundscape | undefined>(undefined);
  const [on, setOn] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!enabled) return;
    sound.current = new Soundscape(overlay);
    if (overlay && new URLSearchParams(location.search).get("audio") === "1") {
      void sound.current
        .enable()
        .then(() => setOn(sound.current?.active ?? false))
        .catch(() => {});
    }
    return () => {
      void sound.current?.destroy();
      sound.current = undefined;
    };
  }, [enabled, overlay]);

  useEffect(() => {
    if (state) sound.current?.update(state);
  }, [state, on]);

  const toggle = async () => {
    setError("");
    if (on) {
      setOn(false);
      await sound.current?.destroy();
      sound.current = new Soundscape(overlay);
      return;
    }
    try {
      await sound.current?.enable();
      setOn(sound.current?.active ?? false);
    } catch {
      setError("Trình duyệt chưa cho phép âm thanh. Thử bấm lại.");
    }
  };
  return { on, toggle, error };
}

export function SoundButton({
  on,
  toggle,
}: {
  on: boolean;
  toggle: () => void;
}) {
  return (
    <button
      type="button"
      className={`sound-button ${on ? "is-on" : ""}`}
      aria-label={on ? "Tắt âm thanh" : "Bật âm thanh"}
      onClick={toggle}
    >
      {on ? <Volume2 size={18} /> : <VolumeX size={18} />}
      {on ? "Tắt tiếng" : "Bật tiếng"}
    </button>
  );
}
