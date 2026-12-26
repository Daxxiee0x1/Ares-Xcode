import { useState, useEffect, useRef } from "react";
import { Play, Pause, RotateCcw } from "lucide-react";
import { preference, store } from "../projects/workspace";
import { Icon } from "./Controls";

function day(ms) {
  return new Date(ms).toLocaleDateString("en-CA");
}
export function useFocusTimer() {
  const [state, set] = useState(() => preference("timer", { duration: 25, remaining: 1500 }));
  const [now, tick] = useState(Date.now),
    [sound, setSound] = useState(false);
  const audio = useRef();
  const seconds = state.end ? Math.max(0, Math.ceil((state.end - now) / 1000)) : state.remaining;
  useEffect(() => {
    store("timer", state);
    const interval = setInterval(() => tick(Date.now()), state.end ? 500 : 60000);
    return () => clearInterval(interval);
  }, [state]);
  useEffect(() => {
    if (!seconds && state.end) {
      const date = day(state.end);
      set((old) => ({
        ...old,
        end: null,
        remaining: 0,
        date,
        minutes: (state.date === date ? state.minutes || 0 : 0) + (state.duration === 25 ? 25 : 0),
      }));
    }
  }, [seconds, state.end]);
  useEffect(
    () => () => {
      audio.current?.close();
    },
    [],
  );
  function noise() {
    if (sound) {
      audio.current.close();
      audio.current = null;
      setSound(false);
      return;
    }
    const ctx = new AudioContext();
    audio.current = ctx;
    const buffer = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
    const samples = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < samples.length; i++) {
      last = last * 0.97 + (Math.random() - 0.5) * 0.018;
      samples[i] = last;
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.connect(ctx.destination);
    source.start();
    setSound(true);
  }
  const label = [Math.floor(seconds / 60), seconds % 60]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
  return {
    label,
    active: !!state.end,
    duration: state.duration,
    done: !seconds,
    minutes: state.date === day(now) ? state.minutes : 0,
    sound,
    noise,
    reset(duration = state.duration) {
      set({ ...state, end: null, duration, remaining: duration * 60 });
    },
    toggle() {
      const time = Date.now();
      tick(time);
      set({
        ...state,
        remaining: seconds,
        end: state.end ? null : time + 1000 * (seconds || state.duration * 60),
      });
    },
  };
}
export function FocusControls({ timer, t }) {
  return (
    <div className="stack">
      <div className="appearance-switch">
        {[25, 5, 15].map((n) => (
          <button key={n} aria-pressed={timer.duration === n} onClick={() => timer.reset(n)}>
            {n} min
          </button>
        ))}
      </div>
      <div role="timer" className="text-center text-5xl font-mono py-3">
        {timer.label}
      </div>
      {timer.done && <p role="status">{t("Sesi selesai.", "Session complete.")}</p>}
      <div className="flex gap-3 items-center">
        <button className="btn primary grow" onClick={timer.toggle}>
          {timer.active ? <Pause /> : <Play />}
          {timer.active ? t("Jeda", "Pause") : t("Mulai", "Start")}
        </button>
        <Icon icon={RotateCcw} title="Reset" onClick={() => timer.reset()} />
      </div>
      <p>
        {t("Sesi fokus 25 menit selesai hari ini", "Completed 25-minute focus sessions today")}:{" "}
        {timer.minutes / 25} · {timer.minutes} min
      </p>
      {typeof AudioContext !== "undefined" && (
        <button className="btn" aria-pressed={timer.sound} onClick={timer.noise}>
          {t("Suara latar", "Ambient noise")}: {timer.sound ? "On" : "Off"}
        </button>
      )}
    </div>
  );
}
