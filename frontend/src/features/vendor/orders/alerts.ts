"use client";

import { useSyncExternalStore } from "react";

/** The vendor's choice to hear a chime for new orders, kept on this device only. */
const SOUND_KEY = "cl_vendor_sound";
const listeners = new Set<() => void>();

function readSound(): boolean {
  try {
    return localStorage.getItem(SOUND_KEY) === "on";
  } catch {
    return false;
  }
}

export function setSoundEnabled(on: boolean) {
  try {
    if (on) localStorage.setItem(SOUND_KEY, "on");
    else localStorage.removeItem(SOUND_KEY);
  } catch {
    // Without storage the choice lasts until the page is reloaded.
  }
  for (const listener of listeners) listener();
}

export function useSoundEnabled(): boolean {
  return useSyncExternalStore(
    (notify) => {
      listeners.add(notify);
      const onStorage = (event: StorageEvent) => {
        if (event.key === SOUND_KEY) notify();
      };
      window.addEventListener("storage", onStorage);
      return () => {
        listeners.delete(notify);
        window.removeEventListener("storage", onStorage);
      };
    },
    readSound,
    () => false,
  );
}

let context: AudioContext | null = null;

/**
 * Browsers only allow sound after the person has touched the page, so the audio context is created (or resumed) from
 * a tap: the settings switch, or the first tap anywhere in the workspace.
 */
export function unlockAudio() {
  try {
    context ??= new AudioContext();
    if (context.state === "suspended") void context.resume();
  } catch {
    context = null;
  }
}

/** A short, soft two-note chime, generated (no audio file). Silent when the browser has not allowed sound yet. */
export function playChime() {
  if (!context || context.state !== "running") return;
  const start = context.currentTime + 0.02;
  for (const [index, frequency] of [660, 880].entries()) {
    const at = start + index * 0.18;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = "sine";
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.25, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.45);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start(at);
    oscillator.stop(at + 0.5);
  }
}
