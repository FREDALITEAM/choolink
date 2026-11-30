"use client";

import { useSyncExternalStore } from "react";

/** The vendor's choice to hear a chime for new orders, kept on this device only. */
const SOUND_KEY = "cl_vendor_sound";
const listeners = new Set<() => void>();
const muteListeners = new Set<() => void>();
const MUTED_KEY = "cl_vendor_alert_muted";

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

function readMuted(): boolean {
  try {
    return localStorage.getItem(MUTED_KEY) === "1";
  } catch {
    return false;
  }
}

export function setOrderAlertsMuted(muted: boolean): boolean {
  try {
    if (muted) localStorage.setItem(MUTED_KEY, "1");
    else localStorage.removeItem(MUTED_KEY);
  } catch {
    return false;
  }
  for (const listener of muteListeners) listener();
  return true;
}

export function useOrderAlertsMuted(): boolean {
  return useSyncExternalStore(
    (notify) => {
      muteListeners.add(notify);
      const onStorage = (event: StorageEvent) => {
        if (event.key === MUTED_KEY) notify();
      };
      window.addEventListener("storage", onStorage);
      return () => {
        muteListeners.delete(notify);
        window.removeEventListener("storage", onStorage);
      };
    },
    readMuted,
    () => false,
  );
}

let context: AudioContext | null = null;
let chime: AudioBuffer | null = null;
let loading: Promise<void> | null = null;
let unlocked = false;
const audioListeners = new Set<() => void>();
const notifyAudio = () => {
  for (const listener of audioListeners) listener();
};

function getContext(): AudioContext {
  if (!context) {
    context = new AudioContext();
    context.addEventListener("statechange", notifyAudio);
  }
  return context;
}

function makeWave(): ArrayBuffer {
  const rate = 22_050;
  const length = Math.floor(rate * 0.8);
  const buffer = new ArrayBuffer(44 + length * 2);
  const view = new DataView(buffer);
  const write = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i));
  };
  write(0, "RIFF");
  view.setUint32(4, 36 + length * 2, true);
  write(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, "data");
  view.setUint32(40, length * 2, true);
  for (let i = 0; i < length; i++) {
    const time = i / rate;
    const envelope = Math.min(1, time * 35) * Math.max(0, 1 - time / 0.8);
    const first = Math.sin(2 * Math.PI * 660 * time) * Math.exp(-time * 4);
    const second = time > 0.18 ? Math.sin(2 * Math.PI * 880 * (time - 0.18)) * Math.exp(-(time - 0.18) * 4) : 0;
    view.setInt16(44 + i * 2, Math.round((first + second) * envelope * 8500), true);
  }
  return buffer;
}

async function loadChime(audio: AudioContext): Promise<void> {
  if (chime) return;
  loading ??= audio.decodeAudioData(makeWave()).then((decoded) => {
    chime = decoded;
  });
  try {
    await loading;
  } finally {
    loading = null;
  }
}

export async function unlockAudio(): Promise<boolean> {
  try {
    const audio = getContext();
    if (audio.state === "suspended") await audio.resume();
    const silent = audio.createBuffer(1, 1, audio.sampleRate);
    const source = audio.createBufferSource();
    source.buffer = silent;
    source.connect(audio.destination);
    source.start();
    await loadChime(audio);
    unlocked = audio.state === "running";
    notifyAudio();
    return unlocked;
  } catch {
    unlocked = false;
    notifyAudio();
    return false;
  }
}

export function audioIsUnlocked(): boolean {
  return unlocked && context?.state === "running";
}

export function useAudioUnlocked(): boolean {
  return useSyncExternalStore(
    (notify) => {
      audioListeners.add(notify);
      return () => audioListeners.delete(notify);
    },
    audioIsUnlocked,
    () => false,
  );
}

export function playChime(): boolean {
  if (!audioIsUnlocked() || !context || !chime) return false;
  const source = context.createBufferSource();
  const gain = context.createGain();
  source.buffer = chime;
  gain.gain.value = 0.7;
  source.connect(gain).connect(context.destination);
  source.start();
  return true;
}

if (typeof window !== "undefined") {
  const resume = () => {
    if (context?.state === "suspended") void context.resume().then(() => {
      unlocked = context?.state === "running";
      notifyAudio();
    });
  };
  document.addEventListener("visibilitychange", resume);
  window.addEventListener("pageshow", resume);
}
