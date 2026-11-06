import { memo, useCallback, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { LayoutChangeEvent, StyleProp, ViewStyle } from "react-native";
import { sameView } from "../engine";
import type { HalfView, Side } from "../engine";
import { FONT } from "../themes";
import type { Palette } from "../themes";

/** How the player's face is turned: 0 upright, 180 for the player opposite, ±90 for side-by-side facing. */
export type Rotation = 0 | 90 | -90 | 180;

interface Props {
  side: Side;
  view: HalfView;
  palette: Palette;
  rotation: Rotation;
  reduceMotion: boolean;
  padding: StyleProp<ViewStyle>;
  onPress: (side: Side) => void;
}

function HalfImpl({ side, view, palette, rotation, reduceMotion, padding, onPress }: Props) {
  const [box, setBox] = useState({ w: 0, h: 0 });
  const onLayout = useCallback((e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setBox(b => (b.w === width && b.h === height ? b : { w: width, h: height }));
  }, []);
  const press = useCallback(() => onPress(side), [onPress, side]);

  const sideways = rotation === 90 || rotation === -90;
  // The digits fill their half on any shape of screen. Sideways, the text's width runs along the half's height.
  const across = sideways ? box.h : box.w;
  const along = sideways ? box.w : box.h;
  const fontSize = view.long ? Math.min(across * 0.2, along * 0.38) : Math.min(across * 0.3, along * 0.4);

  const background = view.flag ? palette.danger : view.live ? palette.live : palette.idle;
  const ink = view.flag ? palette.onDanger : view.live ? palette.liveInk : palette.idleInk;
  const timeColor = view.low && !view.flag ? palette.danger : ink;
  const dim = view.pulse && !reduceMotion;

  return (
    <Pressable
      testID={side === 0 ? "half-top" : "half-bottom"}
      onPressIn={press}
      accessibilityRole="button"
      accessibilityLabel={`${side === 0 ? "Top" : "Bottom"} player clock, ${view.time}`}
      accessibilityHint={view.info.text}
      accessibilityActions={[{ name: "activate" }]}
      onAccessibilityAction={press}
      style={[styles.half, { backgroundColor: background }]}
    >
      {/* Padding sits inside the half: on the half itself it would make the two sizes differ and push the rail off-centre. */}
      <View style={[styles.fill, padding]}>
      <View style={styles.fill} onLayout={onLayout}>
        {box.w > 0 && (
          <View
            style={[
              styles.face,
              {
                width: across,
                height: along,
                left: (box.w - across) / 2,
                top: (box.h - along) / 2,
                transform: rotation ? [{ rotate: `${rotation}deg` }] : undefined,
              },
            ]}
          >
            {/* Narrow halves always stack these, so the digits don't jump when "last move" first appears. */}
            <View style={[styles.meta, across < 300 && styles.metaStacked]}>
              <Text allowFontScaling={false} style={[styles.pill, { color: ink, borderColor: ink }]}>{view.pill.toUpperCase()}</Text>
              <Text allowFontScaling={false} style={[styles.moves, { color: ink }]}>{view.moves.toUpperCase()}</Text>
            </View>
            <Text
              testID={side === 0 ? "time-top" : "time-bottom"}
              allowFontScaling={false}
              numberOfLines={1}
              style={[styles.time, { color: timeColor, fontSize, lineHeight: fontSize * 1.08, letterSpacing: -0.03 * fontSize, opacity: dim ? 0.55 : 1 }]}
            >
              {view.time}
            </Text>
            <View style={styles.info}>
              {view.info.dots && (
                <View style={styles.stones}>
                  {Array.from({ length: view.info.dots.total }, (_, k) => (
                    <View key={k} style={[styles.stone, { borderColor: ink, backgroundColor: k < view.info.dots!.on ? ink : "transparent" }]} />
                  ))}
                </View>
              )}
              {view.info.stone && <View style={[styles.stone, { borderColor: ink, backgroundColor: ink }]} />}
              <Text allowFontScaling={false} style={[styles.infoText, { color: ink }]}>{view.info.text}</Text>
            </View>
          </View>
        )}
      </View>
      </View>
    </Pressable>
  );
}

// The clock updates ten times a second, but the idle half rarely changes: skip its render unless it did.
export const Half = memo(HalfImpl, (a, b) =>
  sameView(a.view, b.view) && a.palette === b.palette && a.rotation === b.rotation && a.side === b.side
  && a.reduceMotion === b.reduceMotion && a.onPress === b.onPress && JSON.stringify(a.padding) === JSON.stringify(b.padding));

const styles = StyleSheet.create({
  half: { flex: 1, minHeight: 0, minWidth: 0 },
  fill: { flex: 1 },
  face: { position: "absolute", alignItems: "center", justifyContent: "center", gap: 10 },
  meta: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "center", gap: 8 },
  metaStacked: { flexDirection: "column", flexWrap: "nowrap", gap: 4 },
  pill: { fontFamily: FONT.uiSemi, fontSize: 12, letterSpacing: 0.84, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, borderWidth: 1.5, overflow: "hidden", opacity: 0.85 },
  moves: { fontFamily: FONT.uiSemi, fontSize: 12, letterSpacing: 0.84, opacity: 0.7, fontVariant: ["tabular-nums"] },
  time: { fontFamily: FONT.digits, includeFontPadding: false, textAlign: "center" },
  info: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, minHeight: 22, paddingHorizontal: 4 },
  infoText: { fontFamily: FONT.uiSemi, fontSize: 15, textAlign: "center", fontVariant: ["tabular-nums"], flexShrink: 1 },
  stones: { flexDirection: "row", gap: 6 },
  stone: { width: 13, height: 13, borderRadius: 7, borderWidth: 2 },
});
