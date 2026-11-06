// Connects the clock engine to the device: sound, speech, haptics, the screen staying on and the tick timer.
import { createAudioPlayer, setAudioModeAsync } from "expo-audio";
import type { AudioPlayer } from "expo-audio";
import * as Haptics from "expo-haptics";
import { activateKeepAwakeAsync, deactivateKeepAwake } from "expo-keep-awake";
import * as Speech from "expo-speech";
import type { Effects, Haptic, ToneFreq } from "./engine";

const TONE_FILES: Record<ToneFreq, number> = {
  440: require("../assets/sounds/tone-440.wav"),
  660: require("../assets/sounds/tone-660.wav"),
  880: require("../assets/sounds/tone-880.wav"),
  1046: require("../assets/sounds/tone-1046.wav"),
};

const TICK_MS = 100;
const KEEP_AWAKE_TAG = "taikyoku-clock";
const ignore = (): void => undefined;

export function createEffects(tick: () => void): Effects {
  // Alerts must be heard with the ring switch on silent, without stopping music that is already playing.
  setAudioModeAsync({ playsInSilentMode: true, interruptionMode: "mixWithOthers" }).catch(ignore);

  const players = new Map<ToneFreq, AudioPlayer>();
  (Object.keys(TONE_FILES) as unknown as ToneFreq[]).forEach(key => {
    const freq = Number(key) as ToneFreq;
    try { players.set(freq, createAudioPlayer(TONE_FILES[freq])); } catch { /* the clock still works without beeps */ }
  });

  let timer: ReturnType<typeof setInterval> | null = null;

  return {
    speak(text, lang) {
      try {
        Speech.stop().catch(ignore);
        Speech.speak(text, { language: lang || undefined, rate: 1.15 });
      } catch { /* speech unavailable */ }
    },
    stopSpeech() {
      Speech.stop().catch(ignore);
    },
    tone(freq) {
      const p = players.get(freq);
      if (!p) return;
      try {
        p.seekTo(0).catch(ignore);
        p.play();
      } catch { /* audio unavailable */ }
    },
    haptic(kind: Haptic) {
      switch (kind) {
        case "tap": Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(ignore); break;
        case "tick": Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(ignore); break;
        case "warn":
        case "period": Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(ignore); break;
        case "flag": Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(ignore); break;
      }
    },
    keepAwake(on) {
      if (on) activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(ignore);
      else deactivateKeepAwake(KEEP_AWAKE_TAG).catch(ignore);
    },
    setLoop(on) {
      if (timer) { clearInterval(timer); timer = null; }
      if (on) timer = setInterval(tick, TICK_MS);
    },
  };
}

/** Languages the device can speak, for the settings list. */
export async function availableLanguages(): Promise<string[]> {
  try {
    const voices = await Speech.getAvailableVoicesAsync();
    return [...new Set(voices.map(v => v.language))].sort();
  } catch {
    return [];
  }
}
