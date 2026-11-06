import AsyncStorage from "@react-native-async-storage/async-storage";
import { parseConfig, parsePrefs, parsePresets } from "./engine";
import type { Config, Prefs, Preset } from "./engine";

const KEYS = { cfg: "tk.cfg", prefs: "tk.prefs", presets: "tk.presets" } as const;

async function read(key: string): Promise<unknown> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? JSON.parse(raw) : undefined;
  } catch {
    return undefined; // unreadable settings must never stop the clock from opening
  }
}

function write(key: string, value: unknown): void {
  AsyncStorage.setItem(key, JSON.stringify(value)).catch(() => undefined);
}

export async function loadSettings(): Promise<{ cfg: Config; prefs: Prefs; presets: Preset[] }> {
  const [cfg, prefs, presets] = await Promise.all([read(KEYS.cfg), read(KEYS.prefs), read(KEYS.presets)]);
  return { cfg: parseConfig(cfg), prefs: parsePrefs(prefs), presets: parsePresets(presets) };
}

export const saveConfig = (cfg: Config): void => write(KEYS.cfg, cfg);
export const savePrefs = (prefs: Prefs): void => write(KEYS.prefs, prefs);
export const savePresets = (presets: Preset[]): void => write(KEYS.presets, presets);
