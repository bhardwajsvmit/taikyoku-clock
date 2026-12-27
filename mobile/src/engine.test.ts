import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BUILTIN, ClockEngine, DEFAULT_CONFIG, DEFAULT_PREFS, cleanStages, configFrom, draftFrom, fmt, parseConfig, parsePrefs,
  parsePresets, viewFor,
} from "./engine.ts";
import type { Config, Effects, Prefs, Side } from "./engine.ts";

const cfg = (c: Partial<Config>): Config => ({ ...DEFAULT_CONFIG, ...c });

function setup(c: Partial<Config>, p: Partial<Prefs> = {}) {
  let time = 1_000_000;
  const log = { spoken: [] as string[], tones: [] as number[], haptics: [] as string[], awake: false, loop: false };
  const fx: Effects = {
    speak: t => { log.spoken.push(t); },
    stopSpeech: () => undefined,
    tone: f => { log.tones.push(f); },
    haptic: k => { log.haptics.push(k); },
    keepAwake: on => { log.awake = on; },
    setLoop: on => { log.loop = on; },
  };
  const e = new ClockEngine(cfg(c), { ...DEFAULT_PREFS, ...p }, fx, () => time);
  return {
    e, log,
    /** Advances the wall clock without a tick, as if the timer had not fired yet. */
    wait(ms: number) { time += ms; },
    /** Advances the wall clock and ticks. */
    run(ms: number) { time += ms; e.tick(); },
  };
}
/** Starts a game with `side` on move. */
function start(t: ReturnType<typeof setup>, side: Side) {
  t.e.press(side === 0 ? 1 : 0);
  assert.equal(t.e.active, side);
}

test("first press starts the opponent's clock and uses no time", () => {
  const t = setup({ mode: "absolute", mainSec: 60 });
  t.e.press(1);
  assert.equal(t.e.active, 0);
  assert.equal(t.e.running, true);
  assert.equal(t.e.players[1].main, 60_000);
  assert.equal(t.e.players[1].moves, 0);
  assert.equal(t.log.awake, true);
});

test("only the player on move can end the turn", () => {
  const t = setup({ mode: "absolute", mainSec: 60 });
  start(t, 0);
  t.run(1000);
  t.e.press(1);
  assert.equal(t.e.active, 0);
  assert.equal(t.e.players[0].moves, 0);
});

test("a press charges the time since the last tick", () => {
  const t = setup({ mode: "absolute", mainSec: 60 });
  start(t, 0);
  t.run(1000);
  t.wait(90); // the player taps between two ticks
  t.e.press(0);
  assert.equal(t.e.players[0].main, 60_000 - 1090);
  assert.equal(t.e.players[0].lastMoveMs, 1090);
});

test("a pause charges the time since the last tick, and paused time is free", () => {
  const t = setup({ mode: "absolute", mainSec: 60 });
  start(t, 0);
  t.wait(70);
  t.e.togglePause();
  assert.equal(t.e.players[0].main, 60_000 - 70);
  t.wait(30_000);
  t.e.togglePause();
  t.run(100);
  assert.equal(t.e.players[0].main, 60_000 - 170);
});

test("a press after the time ran out between ticks flags instead of saving the player", () => {
  const t = setup({ mode: "absolute", mainSec: 1 });
  start(t, 0);
  t.wait(1050);
  t.e.press(0);
  assert.equal(t.e.players[0].flagged, true);
  assert.equal(t.e.players[0].moves, 0);
  assert.equal(t.e.active, 0);
  assert.equal(t.e.running, false);
});

test("the clock catches up on wall-clock time after a suspension", () => {
  const t = setup({ mode: "absolute", mainSec: 300 });
  start(t, 0);
  t.wait(120_000);
  t.e.resume();
  assert.equal(t.e.players[0].main, 180_000);
  assert.equal(t.e.running, true);
});

test("Fischer adds the increment after each move", () => {
  const t = setup({ mode: "fischer", mainSec: 60, extraSec: 5 });
  start(t, 0);
  t.run(2000);
  t.e.press(0);
  assert.equal(t.e.players[0].main, 63_000);
});

test("Bronstein refunds the time used, up to the delay", () => {
  const t = setup({ mode: "bronstein", mainSec: 60, extraSec: 3 });
  start(t, 0);
  t.run(2000);
  t.e.press(0);
  assert.equal(t.e.players[0].main, 60_000);
  t.run(5000); // player 1 on move
  t.e.press(1);
  assert.equal(t.e.players[1].main, 58_000);
});

test("simple delay runs before main time and unused delay is lost", () => {
  const t = setup({ mode: "delay", mainSec: 60, extraSec: 5 });
  start(t, 0);
  t.run(3000);
  assert.equal(t.e.players[0].main, 60_000);
  t.run(3000);
  assert.equal(t.e.players[0].main, 59_000);
  t.e.press(0);
  assert.equal(t.e.players[0].delay, 0);
});

test("Japanese byo-yomi: moving in time keeps the period, overrunning uses one up, the last one flags", () => {
  const t = setup({ mode: "japanese", mainSec: 10, periods: 2, periodSec: 30 });
  start(t, 0);
  t.run(10_000);
  const p = t.e.players[0];
  assert.equal(p.overtime, true);
  assert.equal(p.periodsLeft, 2);
  assert.ok(t.log.spoken.includes("Byo-yomi, 2"));
  t.run(20_000);
  t.e.press(0);
  assert.equal(t.e.players[0].period, 30_000);
  assert.equal(t.e.players[0].periodsLeft, 2);
  t.e.press(1);
  t.run(31_000);
  assert.equal(t.e.players[0].periodsLeft, 1);
  assert.ok(t.log.spoken.includes("Last period"));
  t.run(30_000);
  assert.equal(t.e.players[0].flagged, true);
});

test("Japanese byo-yomi: one tick that crosses main time into overtime carries the remainder", () => {
  const t = setup({ mode: "japanese", mainSec: 10, periods: 3, periodSec: 30 });
  start(t, 0);
  t.run(15_000);
  assert.equal(t.e.players[0].period, 25_000);
});

test("Canadian byo-yomi: playing all the stones starts a fresh period, running out flags", () => {
  const t = setup({ mode: "canadian", mainSec: 0, stones: 2, periodSec: 60 }, { threshold: 0 });
  start(t, 0);
  t.run(10_000);
  t.e.press(0);
  assert.equal(t.e.players[0].stonesLeft, 1);
  assert.equal(t.e.players[0].period, 50_000);
  t.e.press(1);
  t.run(10_000);
  t.e.press(0);
  assert.equal(t.e.players[0].stonesLeft, 2);
  assert.equal(t.e.players[0].period, 60_000);
  t.e.press(1);
  t.run(60_000);
  assert.equal(t.e.players[0].flagged, true);
});

test("Canadian byo-yomi warns once when time falls below stones left × threshold", () => {
  const t = setup({ mode: "canadian", mainSec: 0, stones: 5, periodSec: 60 }, { threshold: 10, alert: "beep" });
  start(t, 0);
  t.run(5000);
  assert.equal(t.log.tones.filter(f => f === 660).length, 0);
  t.run(6000);
  t.run(100);
  assert.equal(t.log.tones.filter(f => f === 660).length, 1);
});

test("hourglass moves the time to the opponent", () => {
  const t = setup({ mode: "hourglass", mainSec: 60 });
  start(t, 0);
  t.run(10_000);
  assert.equal(t.e.players[0].main, 50_000);
  assert.equal(t.e.players[1].main, 70_000);
  t.run(50_000);
  assert.equal(t.e.players[0].flagged, true);
});

test("a stage adds its time when the move count is reached", () => {
  const t = setup({ mode: "absolute", mainSec: 60, stages: [{ afterMoves: 2, addSec: 600 }] });
  start(t, 0);
  t.e.press(0);
  t.e.press(1);
  assert.equal(t.e.players[0].main, 60_000);
  t.e.press(0);
  assert.equal(t.e.players[0].main, 660_000);
  assert.equal(t.e.players[0].stageIdx, 1);
});

test("handicap goes to the chosen player only", () => {
  const t = setup({ mode: "absolute", mainSec: 60, hcOn: true, hcPlayer: 0, hcSec: 120 });
  assert.equal(t.e.players[0].main, 180_000);
  assert.equal(t.e.players[1].main, 60_000);
});

test("undo restores the clocks at the press and leaves the clock paused on that player", () => {
  const t = setup({ mode: "fischer", mainSec: 60, extraSec: 5 });
  start(t, 0);
  t.run(2000);
  t.e.press(0);
  t.run(1000);
  assert.equal(t.e.canUndo, true);
  t.e.undo();
  assert.equal(t.e.active, 0);
  assert.equal(t.e.running, false);
  assert.equal(t.e.players[0].main, 58_000);
  assert.equal(t.e.players[0].moves, 0);
  assert.equal(t.e.players[1].main, 60_000);
  assert.equal(t.e.canUndo, false);
  assert.equal(t.log.awake, false);
});

test("a flag stops the game, fires its alerts and blocks further play", () => {
  const t = setup({ mode: "absolute", mainSec: 1 });
  start(t, 0);
  t.run(1000);
  assert.equal(t.e.players[0].flagged, true);
  assert.equal(t.e.running, false);
  assert.equal(t.log.loop, false);
  assert.equal(t.log.awake, false);
  assert.ok(t.log.spoken.includes("Time"));
  assert.ok(t.log.haptics.includes("flag"));
  assert.ok(t.log.tones.includes(440));
  t.e.press(0);
  t.e.togglePause();
  assert.equal(t.e.running, false);
});

test("the countdown fires once per second inside the threshold", () => {
  const t = setup({ mode: "absolute", mainSec: 12 }, { threshold: 3 });
  start(t, 0);
  t.run(8000);
  assert.deepEqual(t.log.spoken, []);
  t.run(1000); // 3 s left
  t.run(100);
  t.run(100);
  assert.deepEqual(t.log.spoken, ["3"]);
  t.run(800); // 2 s left
  assert.deepEqual(t.log.spoken, ["3", "2"]);
});

test("alert settings: silent stays silent, beep mode still speaks the flag", () => {
  const silent = setup({ mode: "absolute", mainSec: 2 }, { threshold: 5, alert: "off" });
  start(silent, 0);
  silent.run(1000);
  silent.run(1000);
  assert.deepEqual(silent.log.spoken, []);
  assert.deepEqual(silent.log.tones, []);

  const beep = setup({ mode: "absolute", mainSec: 2 }, { threshold: 5, alert: "beep" });
  start(beep, 0);
  beep.run(500);
  beep.run(1500);
  assert.deepEqual(beep.log.spoken, ["Time"]);
  assert.ok(beep.log.tones.includes(880) || beep.log.tones.includes(1046));
});

test("haptic settings: vibration off still allows the tap haptic, and the reverse", () => {
  const a = setup({ mode: "absolute", mainSec: 5 }, { vibrate: false, tapHaptic: true, threshold: 10 });
  start(a, 0);
  a.run(100);
  a.e.press(0);
  assert.deepEqual(a.log.haptics, ["tap"]);

  const b = setup({ mode: "absolute", mainSec: 5 }, { vibrate: true, tapHaptic: false, threshold: 10 });
  start(b, 0);
  b.run(100);
  b.e.press(0);
  assert.deepEqual(b.log.haptics, ["tick"]);
});

test("reset restores the starting state", () => {
  const t = setup({ mode: "fischer", mainSec: 60, extraSec: 5 });
  start(t, 0);
  t.run(2000);
  t.e.press(0);
  t.e.reset();
  assert.equal(t.e.active, -1);
  assert.equal(t.e.running, false);
  assert.equal(t.e.fresh, true);
  assert.equal(t.e.players[0].main, 60_000);
  assert.equal(t.e.canUndo, false);
});

test("fmt matches the clock's display rules", () => {
  assert.equal(fmt(0), "0:00");
  assert.equal(fmt(9_950), "10.0");
  assert.equal(fmt(9_900), "9.9");
  assert.equal(fmt(10_000), "0:10");
  assert.equal(fmt(61_000), "1:01");
  assert.equal(fmt(3_600_000), "1:00:00");
});

test("the view shows the flag, the low-time state and move details", () => {
  const t = setup({ mode: "absolute", mainSec: 20 }, { threshold: 10 });
  start(t, 0);
  t.run(15_000);
  const v = viewFor(t.e, 0, 0);
  assert.equal(v.live, true);
  assert.equal(v.low, true);
  assert.equal(v.time, "5.0");
  t.e.press(0);
  assert.equal(viewFor(t.e, 0, 0).moves, "Move 1 · last 15.0s");
  assert.equal(viewFor(t.e, 1, 0).info.text, "No added time");
  t.run(20_000);
  assert.equal(viewFor(t.e, 1, 0).flag, true);
  assert.equal(viewFor(t.e, 1, 0).time, "0:00");
  assert.equal(viewFor(t.e, 1, 0).info.text, "Out of time");
});

test("every builtin preset survives the settings form unchanged", () => {
  for (const p of BUILTIN) assert.deepEqual(configFrom(draftFrom(p.cfg)), p.cfg, p.name);
});

test("the form enforces minimums and clears stages for hourglass", () => {
  const d = draftFrom(cfg({ mode: "hourglass", stages: [{ afterMoves: 40, addSec: 1800 }] }));
  d.periods = 0; d.stones = 0; d.perMin = 0; d.perSec = 0; d.mainSec = 99;
  const c = configFrom(d);
  assert.equal(c.periods, 1);
  assert.equal(c.stones, 1);
  assert.equal(c.periodSec, 1);
  assert.equal(c.mainSec % 60, 59);
  assert.deepEqual(c.stages, []);
});

test("cleanStages drops empties, sorts, and removes duplicates", () => {
  assert.deepEqual(
    cleanStages([{ afterMoves: 60, addSec: 60 }, { afterMoves: 0, addSec: 60 }, { afterMoves: 40, addSec: 0 }, { afterMoves: 40, addSec: 30 }, { afterMoves: 40, addSec: 90 }]),
    [{ afterMoves: 40, addSec: 30 }, { afterMoves: 60, addSec: 60 }],
  );
});

test("stored settings are checked: bad values fall back and good ones are kept", () => {
  assert.deepEqual(parseConfig(null), DEFAULT_CONFIG);
  assert.deepEqual(parseConfig("nonsense"), DEFAULT_CONFIG);
  const c = parseConfig({ mode: "warp", mainSec: -5, periods: 0, stages: "x", extraSec: 7, hcPlayer: 0 });
  assert.equal(c.mode, DEFAULT_CONFIG.mode);
  assert.equal(c.mainSec, DEFAULT_CONFIG.mainSec);
  assert.equal(c.periods, DEFAULT_CONFIG.periods);
  assert.deepEqual(c.stages, []);
  assert.equal(c.extraSec, 7);
  assert.equal(c.hcPlayer, 0);

  assert.deepEqual(parsePrefs(undefined), DEFAULT_PREFS);
  const p = parsePrefs({ threshold: 999, alert: "scream", theme: "ocean", vibrate: false });
  assert.equal(p.threshold, 60);
  assert.equal(p.alert, DEFAULT_PREFS.alert);
  assert.equal(p.theme, "ocean");
  assert.equal(p.vibrate, false);

  assert.deepEqual(parsePresets("x"), []);
  const list = parsePresets([{ name: "Club", cfg: { mode: "fischer", mainSec: 600 } }, { cfg: {} }, 7]);
  assert.equal(list.length, 1);
  assert.equal(list[0].name, "Club");
  assert.equal(list[0].cfg.mainSec, 600);
});

/** What storage gives back after the app restarts. */
const stored = (e: ClockEngine): unknown => JSON.parse(JSON.stringify(e.save()));

test("a game that has not started is not saved", () => {
  assert.equal(setup({ mode: "absolute" }).e.save(), null);
});

test("a saved game comes back paused in every time system, and plays on as before", () => {
  for (const mode of ["absolute", "fischer", "bronstein", "delay", "japanese", "canadian", "hourglass"] as const) {
    const c = { mode, mainSec: 20, extraSec: 3, periods: 3, periodSec: 30, stones: 5, stages: [] };
    const a = setup(c);
    start(a, 0);
    a.run(2000); a.e.press(0);
    a.run(5000); a.e.press(1);
    a.run(1500);
    const b = setup({ mode: "absolute", mainSec: 1 });
    assert.equal(b.e.restore(stored(a.e)), true, mode);
    assert.equal(b.e.running, false);
    assert.equal(b.log.loop, false);
    assert.deepEqual(b.e.cfg, a.e.cfg);
    assert.deepEqual(b.e.players, a.e.players);
    b.wait(3_600_000); // an hour closed costs nobody anything
    b.e.togglePause();
    for (const t of [a, b]) { t.run(1000); t.e.press(0); t.run(700); }
    assert.deepEqual(b.e.players, a.e.players, mode);
    assert.equal(b.e.active, a.e.active);
  }
});

test("byo-yomi, stages and undo survive a restart", () => {
  const a = setup({ mode: "japanese", mainSec: 10, periods: 3, periodSec: 30, stages: [{ afterMoves: 1, addSec: 5 }] });
  start(a, 0);
  a.run(1000); a.e.press(0);
  a.run(45_000); // player 1 is in the second period
  const b = setup({});
  assert.equal(b.e.restore(stored(a.e)), true);
  assert.equal(b.e.players[0].stageIdx, 1);
  assert.equal(b.e.players[1].periodsLeft, 2);
  assert.equal(b.e.players[1].period, 25_000);
  b.e.undo();
  assert.equal(b.e.active, 0);
  assert.equal(b.e.players[0].main, 9000);
});

test("a finished game comes back finished", () => {
  const a = setup({ mode: "absolute", mainSec: 5 });
  start(a, 0);
  a.run(6000);
  const b = setup({});
  assert.equal(b.e.restore(stored(a.e)), true);
  assert.equal(b.e.players[0].flagged, true);
  b.e.togglePause();
  assert.equal(b.e.running, false);
});

test("a missing or damaged save is ignored", () => {
  const a = setup({ mode: "absolute", mainSec: 60 });
  start(a, 0);
  a.run(1000); a.e.press(0);
  const edit = (f: (s: any) => void): unknown => { const s = stored(a.e) as any; f(s); return s; };
  const bad = [
    undefined, null, "x", [], {},
    edit(s => { s.v = 2; }), edit(s => { s.active = -1; }), edit(s => { delete s.cfg; }), edit(s => { s.players.pop(); }),
    edit(s => { s.players[0].main = "60"; }), edit(s => { s.players[1].main = null; }), edit(s => { s.players[1].stageIdx = 9; }),
    edit(s => { delete s.players[0].flagged; }), edit(s => { s.undo = null; }), edit(s => { s.undo[0].active = 5; }),
  ];
  for (const raw of bad) {
    const b = setup({ mode: "absolute", mainSec: 30 });
    assert.equal(b.e.restore(raw), false, JSON.stringify(raw));
    assert.equal(b.e.fresh, true);
    assert.equal(b.e.players[0].main, 30_000);
  }
});
