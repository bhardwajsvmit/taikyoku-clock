import AsyncStorage from "@react-native-async-storage/async-storage";
import { parseConfig, parsePrefs, parsePresets } from "./engine";
import type { ClockEngine, Config, Prefs, Preset, Side } from "./engine";

const KEYS = { cfg: "tk.cfg", prefs: "tk.prefs", presets: "tk.presets", game: "tk.game" } as const;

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

/** The stored game, unchecked: ClockEngine.restore validates it. */
export const loadGame = (): Promise<unknown> => read(KEYS.game);

/**
 * Keeps the stored game up to date, so it survives the app being closed. While a clock runs it writes once a
 * second and on each change of turn; a pause, undo or reset is written at once. Returns a function that
 * writes immediately, for when the app leaves the foreground.
 */
export function autosaveGame(engine: ClockEngine): () => void {
  let savedAt = 0;
  let savedActive: Side | -1 = -1;
  const save = (): void => {
    savedAt = Date.now();
    savedActive = engine.active;
    write(KEYS.game, engine.save());
  };
  engine.subscribe(() => {
    if (engine.running && engine.active === savedActive && Math.abs(Date.now() - savedAt) < 1000) return;
    save();
  });
  return save;
}
