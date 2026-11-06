import { useEffect, useMemo, useState } from "react";
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import type { ReactNode } from "react";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BUILTIN, NOTES, configFrom, draftFrom, modeLabel, newStageId } from "../engine";
import type { AlertMethod, Config, ConfigDraft, Layout, Mode, Prefs, Preset, Side, Theme } from "../engine";
import { availableLanguages } from "../effects";
import { FONT } from "../themes";
import type { Palette } from "../themes";

const MODE_OPTIONS: { value: Mode; label: string }[] = [
  { value: "japanese", label: "Japanese byo-yomi" },
  { value: "canadian", label: "Canadian byo-yomi" },
  { value: "fischer", label: "Fischer increment" },
  { value: "bronstein", label: "Bronstein delay" },
  { value: "delay", label: "Simple delay (US)" },
  { value: "absolute", label: "Sudden death" },
  { value: "hourglass", label: "Hourglass" },
];
const ALERT_OPTIONS: { value: AlertMethod; label: string }[] = [
  { value: "voice", label: "Spoken countdown" },
  { value: "beep", label: "Beeps" },
  { value: "off", label: "Silent" },
];
const THEME_OPTIONS: { value: Theme; label: string }[] = [
  { value: "auto", label: "Match device" },
  { value: "wood", label: "Kaya wood" },
  { value: "sakura", label: "Cherry blossom" },
  { value: "ocean", label: "Ocean" },
  { value: "contrast", label: "High contrast" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];
const LAYOUT_OPTIONS: { value: Layout; label: string }[] = [
  { value: "auto", label: "Automatic" },
  { value: "facing", label: "Facing each other" },
  { value: "upright", label: "Both upright (clock beside the board)" },
];
const HC_OPTIONS: { value: "1" | "0"; label: string }[] = [
  { value: "1", label: "Bottom player" },
  { value: "0", label: "Top player" },
];

function languageLabel(code: string): string {
  try {
    const name = new Intl.DisplayNames(undefined, { type: "language" }).of(code);
    return name ? `${name} (${code})` : code;
  } catch {
    return code;
  }
}

type Styles = ReturnType<typeof makeStyles>;

interface NumProps { value: number; max: number; label: string; s: Styles; palette: Palette; testID?: string; onChange: (v: number) => void }

/** A whole-number field. Keeps its own text so it can be empty while the player is typing. */
function NumField({ value, max, label, s, palette, testID, onChange }: NumProps) {
  const [text, setText] = useState(String(value));
  useEffect(() => {
    setText(t => (Number(t || 0) === value ? t : String(value)));
  }, [value]);
  return (
    <TextInput
      testID={testID}
      accessibilityLabel={label}
      style={s.num}
      value={text}
      keyboardType="number-pad"
      selectTextOnFocus
      maxLength={String(max).length}
      placeholderTextColor={palette.muted}
      onChangeText={t => {
        const digits = t.replace(/\D/g, "");
        setText(digits);
        onChange(Math.min(max, Number(digits || 0)));
      }}
      onBlur={() => setText(String(value))}
    />
  );
}

interface SelectProps<T extends string> {
  label: string;
  note?: string;
  value: T;
  options: { value: T; label: string }[];
  s: Styles;
  testID?: string;
  onChange: (v: T) => void;
}

/** A row that opens its choices in place. Works the same on both platforms and needs no nested dialog. */
function Select<T extends string>({ label, note, value, options, s, testID, onChange }: SelectProps<T>) {
  const [open, setOpen] = useState(false);
  const current = options.find(o => o.value === value)?.label ?? value;
  return (
    <View>
      <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={`${label}: ${current}`} accessibilityState={{ expanded: open }} style={s.row} onPress={() => setOpen(o => !o)}>
        <View style={s.rowText}>
          <Text style={s.label}>{label}</Text>
          {note ? <Text style={s.note}>{note}</Text> : null}
        </View>
        <Text style={s.selectValue} numberOfLines={2}>{current} {open ? "▴" : "▾"}</Text>
      </Pressable>
      {open && options.map(o => (
        <Pressable
          key={o.value}
          testID={testID ? `${testID}-${o.value}` : undefined}
          accessibilityRole="radio"
          accessibilityState={{ selected: o.value === value }}
          style={s.option}
          onPress={() => { onChange(o.value); setOpen(false); }}
        >
          <Text style={[s.optionText, o.value === value && s.optionOn]}>{o.label}</Text>
          {o.value === value ? <Text style={s.optionOn}>✓</Text> : null}
        </Pressable>
      ))}
    </View>
  );
}

const Row = ({ s, children }: { s: Styles; children: ReactNode }) => <View style={s.row}>{children}</View>;
const Dur = ({ s, children }: { s: Styles; children: ReactNode }) => <View style={s.dur}>{children}</View>;

interface Props {
  palette: Palette;
  cfg: Config;
  prefs: Prefs;
  presets: Preset[];
  onCancel: () => void;
  onApply: (cfg: Config, prefs: Prefs) => void;
  onPresetsChange: (presets: Preset[]) => void;
  /** The theme and layout preview behind the sheet as they are picked; Cancel takes them back. */
  onPreview: (theme: Theme, layout: Layout) => void;
}

export function Settings({ palette, cfg, prefs, presets, onCancel, onApply, onPresetsChange, onPreview }: Props) {
  const insets = useSafeAreaInsets();
  const s = useMemo(() => makeStyles(palette), [palette]);
  const [d, setD] = useState<ConfigDraft>(() => draftFrom(cfg));
  const [p, setP] = useState<Prefs>(prefs);
  const [presetName, setPresetName] = useState("");
  const [langs, setLangs] = useState<string[]>([]);

  useEffect(() => {
    let live = true;
    availableLanguages().then(l => { if (live) setLangs(l); });
    return () => { live = false; };
  }, []);

  const patch = (x: Partial<ConfigDraft>) => setD(o => ({ ...o, ...x }));
  const patchPrefs = (x: Partial<Prefs>) => {
    setP(o => {
      const next = { ...o, ...x };
      if (x.theme !== undefined || x.layout !== undefined) onPreview(next.theme, next.layout);
      return next;
    });
  };

  const usesExtra = d.mode === "fischer" || d.mode === "bronstein" || d.mode === "delay";
  const usesPeriod = d.mode === "japanese" || d.mode === "canadian";
  const usesStages = d.mode !== "hourglass";

  const firstStage = useMemo(() => {
    const moves = d.stages.map(st => st.afterMoves).filter(m => m > 0);
    return moves.length ? Math.min(...moves) : 0;
  }, [d.stages]);

  const langOptions = useMemo(() => {
    const list = p.lang && !langs.includes(p.lang) ? [p.lang, ...langs] : langs;
    return [{ value: "", label: "Device default" }, ...list.map(l => ({ value: l, label: languageLabel(l) }))];
  }, [langs, p.lang]);

  const addStage = () => {
    const last = d.stages[d.stages.length - 1];
    const next = last ? { afterMoves: last.afterMoves + 20, addMin: 15 } : { afterMoves: 40, addMin: 30 };
    patch({ stages: [...d.stages, { id: newStageId(), ...next }] });
  };

  const savePreset = () => {
    const c = configFrom(d);
    onPresetsChange([...presets, { name: presetName.trim() || modeLabel(c), cfg: c }]);
    setPresetName("");
  };

  const chip = (preset: Preset, onDelete?: () => void, key?: string) => (
    <View key={key} style={s.chip}>
      <Pressable accessibilityRole="button" onPress={() => setD(draftFrom(preset.cfg))} style={s.chipMain}>
        <Text style={s.chipText}>{preset.name}</Text>
      </Pressable>
      {onDelete ? (
        <Pressable accessibilityRole="button" accessibilityLabel={`Delete preset ${preset.name}`} onPress={onDelete} hitSlop={6} style={s.chipX}>
          <Text style={s.chipXText}>×</Text>
        </Pressable>
      ) : null}
    </View>
  );

  return (
    <Modal
      visible
      transparent
      // No fade: the clock underneath can't receive touches until the sheet is gone, and Cancel resumes a running game.
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent
      supportedOrientations={["portrait", "portrait-upside-down", "landscape", "landscape-left", "landscape-right"]}
      onRequestClose={onCancel}
    >
      <View style={s.scrim}>
        <Pressable accessibilityLabel="Close settings" style={StyleSheet.absoluteFill} onPress={onCancel} />
        <KeyboardAvoidingView behavior="padding" style={s.panel}>
          <View style={[s.head, { paddingTop: insets.top + 12, paddingLeft: Math.max(16, insets.left), paddingRight: Math.max(16, insets.right) }]}>
            <Text accessibilityRole="header" style={s.title}>Settings</Text>
            <View style={s.headButtons}>
              <Pressable testID="btn-cancel" accessibilityRole="button" style={s.btn} onPress={onCancel}><Text style={s.btnText}>Cancel</Text></Pressable>
              <Pressable testID="btn-apply" accessibilityRole="button" style={[s.btn, s.btnPrimary]} onPress={() => onApply(configFrom(d), p)}><Text style={[s.btnText, s.btnPrimaryText]}>Apply</Text></Pressable>
            </View>
          </View>
          <ScrollView
            testID="settings-scroll"
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            contentContainerStyle={{ paddingBottom: insets.bottom + 32, paddingLeft: Math.max(16, insets.left), paddingRight: Math.max(16, insets.right) }}
          >
            <Text style={s.h2}>PRESETS</Text>
            <View style={s.presets}>
              {BUILTIN.map(pr => chip(pr, undefined, `b-${pr.name}`))}
              {presets.map((pr, idx) => chip(pr, () => onPresetsChange(presets.filter((_, k) => k !== idx)), `c-${idx}-${pr.name}`))}
            </View>

            <Text style={s.h2}>TIME CONTROL</Text>
            <View style={s.card}>
              <Select label="System" testID="sel-mode" value={d.mode} options={MODE_OPTIONS} s={s} onChange={mode => patch({ mode })} />
              <Row s={s}>
                <Text style={s.label}>Main time</Text>
                <Dur s={s}>
                  <NumField testID="main-min" label="Main time minutes" value={d.mainMin} max={600} s={s} palette={palette} onChange={mainMin => patch({ mainMin })} />
                  <Text style={s.unit}>min</Text>
                  <NumField label="Main time seconds" value={d.mainSec} max={59} s={s} palette={palette} onChange={mainSec => patch({ mainSec })} />
                  <Text style={s.unit}>s</Text>
                </Dur>
              </Row>
              {usesExtra && (
                <Row s={s}>
                  <Text style={s.label}>{d.mode === "fischer" ? "Increment" : "Delay"}</Text>
                  <Dur s={s}>
                    <NumField label={d.mode === "fischer" ? "Increment seconds" : "Delay seconds"} value={d.extra} max={600} s={s} palette={palette} onChange={extra => patch({ extra })} />
                    <Text style={s.unit}>s per move</Text>
                  </Dur>
                </Row>
              )}
              {d.mode === "japanese" && (
                <Row s={s}>
                  <Text style={s.label}>Periods</Text>
                  <NumField label="Periods" value={d.periods} max={30} s={s} palette={palette} onChange={periods => patch({ periods })} />
                </Row>
              )}
              {d.mode === "canadian" && (
                <Row s={s}>
                  <Text style={s.label}>Stones per period</Text>
                  <NumField label="Stones per period" value={d.stones} max={100} s={s} palette={palette} onChange={stones => patch({ stones })} />
                </Row>
              )}
              {usesPeriod && (
                <Row s={s}>
                  <Text style={s.label}>Period length</Text>
                  <Dur s={s}>
                    <NumField label="Period minutes" value={d.perMin} max={60} s={s} palette={palette} onChange={perMin => patch({ perMin })} />
                    <Text style={s.unit}>min</Text>
                    <NumField label="Period seconds" value={d.perSec} max={59} s={s} palette={palette} onChange={perSec => patch({ perSec })} />
                    <Text style={s.unit}>s</Text>
                  </Dur>
                </Row>
              )}
            </View>
            <Text style={s.foot}>{NOTES[d.mode]}</Text>

            {usesStages && (
              <>
                <Text style={s.h2}>TIME STAGES</Text>
                <View style={s.card}>
                  {d.stages.length > 0 && (
                    <Row s={s}>
                      <Text style={s.label}>Stage 1</Text>
                      <Text style={s.unit}>{firstStage ? `Main time covers moves 1–${firstStage}` : ""}</Text>
                    </Row>
                  )}
                  {d.stages.map((st, k) => (
                    <Row s={s} key={st.id}>
                      <Text style={s.label}>Stage {k + 2}</Text>
                      <Dur s={s}>
                        <Text style={s.unit}>at move</Text>
                        <NumField label={`Stage ${k + 2} starts after move`} value={st.afterMoves} max={500} s={s} palette={palette}
                          onChange={afterMoves => patch({ stages: d.stages.map(o => (o.id === st.id ? { ...o, afterMoves } : o)) })} />
                        <Text style={s.unit}>+</Text>
                        <NumField label={`Stage ${k + 2} minutes added`} value={st.addMin} max={600} s={s} palette={palette}
                          onChange={addMin => patch({ stages: d.stages.map(o => (o.id === st.id ? { ...o, addMin } : o)) })} />
                        <Text style={s.unit}>min</Text>
                        <Pressable accessibilityRole="button" accessibilityLabel={`Remove stage ${k + 2}`} hitSlop={8} onPress={() => patch({ stages: d.stages.filter(o => o.id !== st.id) })}>
                          <Text style={s.del}>×</Text>
                        </Pressable>
                      </Dur>
                    </Row>
                  ))}
                  <Row s={s}>
                    <Pressable accessibilityRole="button" style={s.btn} onPress={addStage}><Text style={s.btnText}>Add stage</Text></Pressable>
                  </Row>
                </View>
                <Text style={s.foot}>Add time after a move count, as in classical chess (90 min for 40 moves, then 30 more). The main time above is stage 1. Increments and delays apply in every stage. A player who runs out before reaching the move count loses.</Text>
              </>
            )}

            <Text style={s.h2}>TIME HANDICAP</Text>
            <View style={s.card}>
              <Row s={s}>
                <Text style={s.label}>Give extra main time</Text>
                <Switch accessibilityLabel="Give extra main time" value={d.hcOn} onValueChange={hcOn => patch({ hcOn })} trackColor={{ true: palette.accent, false: palette.line }} />
              </Row>
              {d.hcOn && (
                <>
                  <Select label="To" value={String(d.hcPlayer) as "0" | "1"} options={HC_OPTIONS} s={s} onChange={v => patch({ hcPlayer: Number(v) as Side })} />
                  <Row s={s}>
                    <Text style={s.label}>Extra time</Text>
                    <Dur s={s}>
                      <NumField label="Handicap minutes" value={d.hcMin} max={600} s={s} palette={palette} onChange={hcMin => patch({ hcMin })} />
                      <Text style={s.unit}>min</Text>
                    </Dur>
                  </Row>
                </>
              )}
            </View>

            <Text style={s.h2}>ALERTS</Text>
            <View style={s.card}>
              <Row s={s}>
                <View style={s.rowText}>
                  <Text style={s.label}>Countdown from</Text>
                  <Text style={s.note}>
                    {d.mode === "canadian"
                      ? `Last ${p.threshold}s, plus a warning when time drops below stones left × ${p.threshold}s`
                      : `Alerts during the last ${p.threshold} seconds`}
                  </Text>
                </View>
                <View style={s.stepper}>
                  <Pressable accessibilityRole="button" accessibilityLabel="Fewer seconds" style={s.stepBtn} onPress={() => patchPrefs({ threshold: Math.max(0, p.threshold - 1) })}><Text style={s.stepText}>−</Text></Pressable>
                  <Text style={s.stepValue}>{p.threshold}</Text>
                  <Pressable accessibilityRole="button" accessibilityLabel="More seconds" style={s.stepBtn} onPress={() => patchPrefs({ threshold: Math.min(60, p.threshold + 1) })}><Text style={s.stepText}>+</Text></Pressable>
                </View>
              </Row>
              <Select label="Alert" value={p.alert} options={ALERT_OPTIONS} s={s} onChange={alert => patchPrefs({ alert })} />
              <Select label="Voice language" value={p.lang} options={langOptions} s={s} onChange={lang => patchPrefs({ lang })} />
              <Row s={s}>
                <Text style={s.label}>Vibration</Text>
                <Switch accessibilityLabel="Vibration" value={p.vibrate} onValueChange={vibrate => patchPrefs({ vibrate })} trackColor={{ true: palette.accent, false: palette.line }} />
              </Row>
              <Row s={s}>
                <Text style={s.label}>Haptic tap on move</Text>
                <Switch accessibilityLabel="Haptic tap on move" value={p.tapHaptic} onValueChange={tapHaptic => patchPrefs({ tapHaptic })} trackColor={{ true: palette.accent, false: palette.line }} />
              </Row>
            </View>

            <Text style={s.h2}>APPEARANCE</Text>
            <View style={s.card}>
              <Select label="Theme" testID="sel-theme" value={p.theme} options={THEME_OPTIONS} s={s} onChange={theme => patchPrefs({ theme })} />
              <Select label="Layout" note="Wide screens show the players side by side" value={p.layout} options={LAYOUT_OPTIONS} s={s} onChange={layout => patchPrefs({ layout })} />
            </View>

            <Text style={s.h2}>SAVE AS PRESET</Text>
            <View style={s.card}>
              <Row s={s}>
                <TextInput
                  accessibilityLabel="Preset name"
                  style={s.text}
                  value={presetName}
                  onChangeText={setPresetName}
                  maxLength={40}
                  placeholder="e.g. Club night 20m + 5×20s"
                  placeholderTextColor={palette.muted}
                />
                <Pressable accessibilityRole="button" style={s.btn} onPress={savePreset}><Text style={s.btnText}>Save</Text></Pressable>
              </Row>
            </View>
            <Text style={s.foot}>Apply resets both clocks to the new time control. Theme and alert changes take effect without a reset.</Text>
          </ScrollView>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

function makeStyles(t: Palette) {
  return StyleSheet.create({
    scrim: { flex: 1, backgroundColor: t.scrim, alignItems: "center" },
    panel: { flex: 1, width: "100%", maxWidth: 560, backgroundColor: t.sheet },
    head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, paddingBottom: 10, backgroundColor: t.sheet },
    title: { fontFamily: FONT.uiBold, fontSize: 26, color: t.sheetInk },
    headButtons: { flexDirection: "row", gap: 8 },
    h2: { fontFamily: FONT.uiSemi, fontSize: 11, letterSpacing: 1.1, color: t.muted, marginTop: 22, marginBottom: 8, marginHorizontal: 4 },
    card: { backgroundColor: t.field, borderWidth: 1, borderColor: t.line, borderRadius: 12, overflow: "hidden" },
    row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12, paddingHorizontal: 14, paddingVertical: 11, minHeight: 48, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.line },
    rowText: { flex: 1, minWidth: 120 },
    label: { fontFamily: FONT.ui, fontSize: 15, color: t.sheetInk },
    note: { fontFamily: FONT.ui, fontSize: 12, color: t.muted, marginTop: 2 },
    selectValue: { fontFamily: FONT.ui, fontSize: 15, color: t.accent, flexShrink: 1, textAlign: "right" },
    option: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, paddingHorizontal: 22, paddingVertical: 12, minHeight: 44, backgroundColor: t.sheet, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.line },
    optionText: { fontFamily: FONT.ui, fontSize: 15, color: t.sheetInk, flexShrink: 1 },
    optionOn: { fontFamily: FONT.uiSemi, color: t.accent },
    dur: { flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" },
    unit: { fontFamily: FONT.ui, fontSize: 13, color: t.muted },
    num: { fontFamily: FONT.ui, fontSize: 15, color: t.sheetInk, backgroundColor: t.sheet, borderWidth: 1, borderColor: t.line, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 6, width: 58, textAlign: "right", fontVariant: ["tabular-nums"] },
    text: { flex: 1, minWidth: 150, fontFamily: FONT.ui, fontSize: 15, color: t.sheetInk, backgroundColor: t.sheet, borderWidth: 1, borderColor: t.line, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 6 },
    del: { fontFamily: FONT.ui, fontSize: 22, lineHeight: 24, color: t.muted, paddingLeft: 6, paddingRight: 2 },
    stepper: { flexDirection: "row", alignItems: "center", gap: 10 },
    stepBtn: { width: 40, height: 36, borderRadius: 8, borderWidth: 1, borderColor: t.line, backgroundColor: t.sheet, alignItems: "center", justifyContent: "center" },
    stepText: { fontFamily: FONT.ui, fontSize: 18, color: t.sheetInk },
    stepValue: { fontFamily: FONT.ui, fontSize: 15, minWidth: 22, textAlign: "center", color: t.sheetInk, fontVariant: ["tabular-nums"] },
    btn: { borderRadius: 10, paddingHorizontal: 16, paddingVertical: 9, borderWidth: 1, borderColor: t.line, backgroundColor: t.sheet },
    btnText: { fontFamily: FONT.uiSemi, fontSize: 15, color: t.sheetInk },
    btnPrimary: { backgroundColor: t.accent, borderColor: t.accent },
    btnPrimaryText: { color: t.sheet },
    presets: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    chip: { flexDirection: "row", alignItems: "center", borderWidth: 1, borderColor: t.line, backgroundColor: t.field, borderRadius: 999, overflow: "hidden" },
    chipMain: { paddingHorizontal: 12, paddingVertical: 8 },
    chipText: { fontFamily: FONT.ui, fontSize: 14, color: t.sheetInk },
    chipX: { paddingLeft: 2, paddingRight: 10, paddingVertical: 8 },
    chipXText: { fontFamily: FONT.ui, fontSize: 14, color: t.muted },
    foot: { fontFamily: FONT.ui, fontSize: 13, color: t.muted, marginTop: 10, marginHorizontal: 4 },
  });
}
