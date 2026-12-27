import { BricolageGrotesque_400Regular } from "@expo-google-fonts/bricolage-grotesque/400Regular";
import { BricolageGrotesque_600SemiBold } from "@expo-google-fonts/bricolage-grotesque/600SemiBold";
import { BricolageGrotesque_800ExtraBold } from "@expo-google-fonts/bricolage-grotesque/800ExtraBold";
import { ChivoMono_500Medium } from "@expo-google-fonts/chivo-mono/500Medium";
import { ChivoMono_700Bold } from "@expo-google-fonts/chivo-mono/700Bold";
import { useFonts } from "expo-font";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import * as SystemUI from "expo-system-ui";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AccessibilityInfo, AppState, StyleSheet, View, useColorScheme, useWindowDimensions } from "react-native";
import { SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context";
import { Half } from "./src/components/Half";
import type { Rotation } from "./src/components/Half";
import { Rail } from "./src/components/Rail";
import { Settings } from "./src/components/Settings";
import { createEffects } from "./src/effects";
import { ClockEngine, hintFor, viewFor } from "./src/engine";
import type { Config, Layout, Prefs, Preset, Side, Theme } from "./src/engine";
import { autosaveGame, loadGame, loadSettings, saveConfig, savePrefs, savePresets } from "./src/storage";
import { paletteFor } from "./src/themes";

SplashScreen.preventAutoHideAsync().catch(() => undefined);

interface Loaded { engine: ClockEngine; presets: Preset[]; saveGame: () => void }

export default function App() {
  const [fontsLoaded, fontError] = useFonts({
    BricolageGrotesque_400Regular,
    BricolageGrotesque_600SemiBold,
    BricolageGrotesque_800ExtraBold,
    ChivoMono_500Medium,
    ChivoMono_700Bold,
  });
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  useEffect(() => {
    let live = true;
    Promise.all([loadSettings(), loadGame()]).then(([{ cfg, prefs, presets }, game]) => {
      if (!live) return;
      // The engine needs the effects and the effects need the engine's tick, so the timer calls through a ref.
      const tick = { current: () => undefined as void };
      const engine = new ClockEngine(cfg, prefs, createEffects(() => tick.current()));
      tick.current = engine.tick;
      engine.restore(game);
      setLoaded({ engine, presets, saveGame: autosaveGame(engine) });
    });
    return () => { live = false; };
  }, []);

  const ready = loaded !== null && (fontsLoaded || fontError !== null);
  useEffect(() => {
    if (ready) SplashScreen.hideAsync().catch(() => undefined);
  }, [ready]);

  if (!ready) return null;
  return (
    <SafeAreaProvider>
      <Clock engine={loaded.engine} initialPresets={loaded.presets} saveGame={loaded.saveGame} />
    </SafeAreaProvider>
  );
}

function useReduceMotion(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduce).catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduce);
    return () => sub.remove();
  }, []);
  return reduce;
}

function Clock({ engine, initialPresets, saveGame }: { engine: ClockEngine; initialPresets: Preset[]; saveGame: () => void }) {
  useSyncExternalStore(engine.subscribe, engine.getVersion);
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const deviceIsDark = useColorScheme() === "dark";
  const reduceMotion = useReduceMotion();

  const [presets, setPresets] = useState(initialPresets);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [preview, setPreview] = useState<{ theme: Theme; layout: Layout } | null>(null);
  const resumeAfterSettings = useRef(false);

  const { prefs, cfg } = engine;
  const theme = preview?.theme ?? prefs.theme;
  const layout = preview?.layout ?? prefs.layout;
  const palette = paletteFor(theme, deviceIsDark);

  useEffect(() => {
    SystemUI.setBackgroundColorAsync(palette.bg).catch(() => undefined);
  }, [palette.bg]);

  // The OS suspends timers in the background. Catch the running clock up as soon as the app returns.
  useEffect(() => {
    const sub = AppState.addEventListener("change", state => {
      if (state === "active") engine.resume();
      else saveGame(); // iOS may close the app from here without further notice
    });
    return () => sub.remove();
  }, [engine, saveGame]);

  // Tall screens stack the players, with the top half turned to face the opponent. Wide screens (landscape,
  // iPad, an unfolded foldable) put them side by side, facing each other or both upright beside the board.
  const wide = width > height * 1.1;
  const facing = layout === "facing" || (layout === "auto" && !wide);
  const rotations: [Rotation, Rotation] = !facing ? [0, 0] : wide ? [90, -90] : [180, 0];

  // Both players get the same space, so the same digit size, even when the two screen edges have different
  // insets: each half's outer edge uses the larger inset of the pair.
  const verticalInset = Math.max(insets.top, insets.bottom);
  const sideInset = Math.max(16, insets.left, insets.right);
  const halfPadding = wide
    ? [
        { paddingVertical: 12 + verticalInset, paddingLeft: sideInset, paddingRight: 16 },
        { paddingVertical: 12 + verticalInset, paddingLeft: 16, paddingRight: sideInset },
      ]
    : [
        // Tall layouts ignore the side insets: nothing reaches a corner camera, and honouring one would push
        // the digits off-centre.
        { paddingHorizontal: 16, paddingTop: 12 + verticalInset, paddingBottom: 12 },
        { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 12 + verticalInset },
      ];
  const railPadding = wide
    ? { paddingHorizontal: 8, paddingTop: Math.max(12, insets.top), paddingBottom: Math.max(12, insets.bottom) }
    : { paddingHorizontal: 16, paddingVertical: 8 };

  const press = useCallback((side: Side) => engine.press(side), [engine]);
  const now = Date.now();

  const openSettings = () => {
    resumeAfterSettings.current = engine.running;
    if (engine.running) engine.togglePause();
    setSettingsOpen(true);
  };
  const closeSettings = () => {
    setSettingsOpen(false);
    setPreview(null);
  };
  const cancelSettings = () => {
    closeSettings();
    if (resumeAfterSettings.current) engine.togglePause();
  };
  const applySettings = (nextCfg: Config, nextPrefs: Prefs) => {
    engine.setPrefs(nextPrefs);
    savePrefs(nextPrefs);
    closeSettings();
    if (JSON.stringify(nextCfg) !== JSON.stringify(cfg)) {
      saveConfig(nextCfg);
      engine.setConfig(nextCfg);
    } else if (resumeAfterSettings.current) {
      engine.togglePause();
    }
  };
  const changePresets = (next: Preset[]) => {
    setPresets(next);
    savePresets(next);
  };

  return (
    <View style={[styles.app, wide && styles.appWide, { backgroundColor: palette.bg }]}>
      <StatusBar hidden style={palette.dark ? "light" : "dark"} />
      <Half side={0} view={viewFor(engine, 0, now)} palette={palette} rotation={rotations[0]} reduceMotion={reduceMotion} padding={halfPadding[0]} onPress={press} />
      <Rail
        palette={palette}
        vertical={wide}
        running={engine.running}
        canUndo={engine.canUndo}
        fresh={engine.fresh}
        hint={hintFor(engine)}
        padding={railPadding}
        onPlay={() => engine.togglePause()}
        onUndo={() => engine.undo()}
        onReset={() => engine.reset()}
        onArmReset={() => { if (engine.running) engine.togglePause(); }}
        onSettings={openSettings}
      />
      <Half side={1} view={viewFor(engine, 1, now)} palette={palette} rotation={rotations[1]} reduceMotion={reduceMotion} padding={halfPadding[1]} onPress={press} />
      {settingsOpen && (
        <Settings
          palette={palette}
          cfg={cfg}
          prefs={prefs}
          presets={presets}
          onCancel={cancelSettings}
          onApply={applySettings}
          onPresetsChange={changePresets}
          onPreview={(t, l) => setPreview({ theme: t, layout: l })}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  app: { flex: 1 },
  appWide: { flexDirection: "row" },
});
