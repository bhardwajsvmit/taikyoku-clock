import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { ReactNode } from "react";
import type { StyleProp, ViewStyle } from "react-native";
import { FONT, withAlpha } from "../themes";
import type { Palette } from "../themes";
import { PauseIcon, PlayIcon, ResetIcon, SettingsIcon, UndoIcon } from "./Icons";

interface Props {
  palette: Palette;
  vertical: boolean;
  running: boolean;
  canUndo: boolean;
  fresh: boolean;
  hint: string;
  padding: StyleProp<ViewStyle>;
  onPlay: () => void;
  onUndo: () => void;
  onReset: () => void;
  /** Called when the first tap arms the reset, so a running clock pauses while the player decides. */
  onArmReset: () => void;
  onSettings: () => void;
}

const ARM_MS = 3000;

export function Rail({ palette, vertical, running, canUndo, fresh, hint, padding, onPlay, onUndo, onReset, onArmReset, onSettings }: Props) {
  const [armed, setArmed] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearTimer = () => { if (timer.current) { clearTimeout(timer.current); timer.current = null; } };
  useEffect(() => clearTimer, []);

  const tapReset = () => {
    if (fresh || armed) {
      clearTimer();
      setArmed(false);
      onReset();
      return;
    }
    onArmReset();
    setArmed(true);
    timer.current = setTimeout(() => { timer.current = null; setArmed(false); }, ARM_MS);
  };

  const ink = palette.railInk;
  const button = (label: string, testID: string, onPress: () => void, icon: ReactNode, disabled = false) => (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={4}
      style={({ pressed }) => [styles.icon, { borderColor: withAlpha(ink, pressed ? 1 : 0.3), opacity: disabled ? 0.35 : 1 }]}
    >
      {icon}
    </Pressable>
  );

  return (
    <View style={[styles.rail, vertical && styles.vertical, { backgroundColor: palette.rail }, padding]}>
      <View style={[styles.group, vertical && styles.groupVertical]}>
        {button(running ? "Pause" : "Start", "btn-play", onPlay, running ? <PauseIcon color={ink} /> : <PlayIcon color={ink} />)}
      </View>
      {!vertical && (
        <Text testID="hint" numberOfLines={2} maxFontSizeMultiplier={1.3} style={[styles.hint, { color: ink }]}>{armed ? "" : hint}</Text>
      )}
      <View style={[styles.group, vertical && styles.groupVertical]}>
        {button("Undo last move", "btn-undo", onUndo, <UndoIcon color={ink} />, !canUndo)}
        {armed ? (
          <Pressable
            testID="btn-reset"
            accessibilityRole="button"
            accessibilityLabel="Tap again to reset the clocks"
            onPress={tapReset}
            style={[styles.armed, vertical && styles.armedVertical, { backgroundColor: palette.danger }]}
          >
            <Text maxFontSizeMultiplier={1.2} style={[styles.armedText, { color: palette.onDanger }]}>Tap to reset</Text>
          </Pressable>
        ) : (
          button("Reset clocks", "btn-reset", tapReset, <ResetIcon color={ink} />)
        )}
        {button("Settings", "btn-settings", onSettings, <SettingsIcon color={ink} />)}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  rail: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  vertical: { flexDirection: "column" },
  group: { flexDirection: "row", alignItems: "center", gap: 10 },
  groupVertical: { flexDirection: "column" },
  hint: { flex: 1, minWidth: 0, textAlign: "center", fontFamily: FONT.ui, fontSize: 13, opacity: 0.75 },
  icon: { width: 46, height: 46, borderRadius: 23, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
  armed: { height: 46, paddingHorizontal: 14, borderRadius: 23, alignItems: "center", justifyContent: "center" },
  armedVertical: { width: 58, height: 58, paddingHorizontal: 4, borderRadius: 16 },
  armedText: { fontFamily: FONT.uiSemi, fontSize: 13, textAlign: "center" },
});
