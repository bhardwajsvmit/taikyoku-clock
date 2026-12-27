import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { ClockEngine } from "../src/engine.ts";
import type { Config, Side } from "../src/engine.ts";

const BASE: Config = { mode: "absolute", mainSec: 60, extraSec: 0, periods: 3, stones: 3, periodSec: 10, hcOn: false, hcPlayer: 1, hcSec: 0, stages: [] };

/** A game on a hand-driven clock, with side 0 on move. No ticks happen unless a test asks for them. */
function setup(cfg: Partial<Config>) {
  let now = 1_000_000;
  const log: string[] = [];
  const game = new ClockEngine({ ...BASE, ...cfg }, {
    overtime: () => log.push("overtime"),
    period: left => log.push(`period ${left}`),
    stage: () => log.push("stage"),
    flag: () => log.push("flag"),
  }, () => now);
  const wait = (ms: number) => { now += ms; };
  /** The player on move thinks for `ms`, then taps. */
  const move = (ms: number) => { wait(ms); return game.press(game.active as Side); };
  assert.equal(game.press(1), "started");
  return { game, log, wait, move, p0: () => game.players[0], p1: () => game.players[1] };
}

describe("no thinking time is lost", () => {
  test("40 quick turns between updates charge every millisecond", () => {
    const { move, p0, p1 } = setup({});
    for (let k = 0; k < 40; k++) move(80);
    assert.equal(p0().main, 60_000 - 20 * 80);
    assert.equal(p1().main, 60_000 - 20 * 80);
    assert.equal(p0().moves, 20);
    assert.equal(p0().lastMoveMs, 80);
  });

  test("updates during a turn do not change the total", () => {
    const { game, wait, move, p0 } = setup({});
    for (let k = 0; k < 3; k++) { wait(100); game.charge(); }
    move(70);
    assert.equal(p0().main, 60_000 - 370);
    assert.equal(p0().lastMoveMs, 370);
  });

  test("pausing charges the time before the pause and none during it", () => {
    const { game, wait, p0, p1 } = setup({});
    for (let k = 0; k < 20; k++) {
      wait(80);
      assert.equal(game.togglePause(), true);
      assert.equal(game.running, false);
      wait(5_000);
      game.charge();
      assert.equal(game.togglePause(), true);
    }
    assert.equal(p0().main, 60_000 - 20 * 80);
    assert.equal(p1().main, 60_000);
  });

  test("a tap after time is up loses instead of passing the turn", () => {
    const { game, log, move, p0, p1 } = setup({ mainSec: 1 });
    assert.equal(move(1_050), "flagged");
    assert.equal(p0().flagged, true);
    assert.equal(p0().moves, 0);
    assert.equal(game.active, 0);
    assert.equal(game.running, false);
    assert.equal(p1().main, 1_000);
    assert.equal(game.undoStack.length, 0);
    assert.deepEqual(log, ["flag"]);
    assert.equal(game.press(0), "ignored");
  });

  test("a pause after time is up loses instead of pausing", () => {
    const { game, log, wait, p0 } = setup({ mainSec: 1 });
    wait(1_050);
    assert.equal(game.togglePause(), false);
    assert.equal(p0().flagged, true);
    assert.deepEqual(log, ["flag"]);
    assert.equal(game.togglePause(), false);
  });

  test("taps by the waiting player, or while paused, do nothing", () => {
    const { game, wait, p0, p1 } = setup({});
    wait(50);
    assert.equal(game.press(1), "ignored");
    game.togglePause();
    assert.equal(game.press(0), "ignored");
    assert.equal(p0().main, 60_000 - 50);
    assert.equal(p1().main, 60_000);
  });

  test("undo restores the clocks as they were at the tap", () => {
    const { game, wait, move, p0, p1 } = setup({ mode: "fischer", extraSec: 5 });
    move(80);
    wait(3_000);
    assert.equal(game.undo(), true);
    assert.equal(game.active, 0);
    assert.equal(game.running, false);
    assert.equal(p0().main, 60_000 - 80);
    assert.equal(p0().moves, 0);
    assert.equal(p1().main, 60_000);
    assert.equal(game.undo(), false);
  });
});

describe("time systems", () => {
  test("sudden death: time only goes down, and the flag falls at zero", () => {
    const { log, wait, move, game, p0, p1 } = setup({ mainSec: 10 });
    move(4_000); move(1_000);
    assert.equal(p0().main, 6_000);
    assert.equal(p1().main, 9_000);
    wait(6_000); game.charge();
    assert.equal(p0().flagged, true);
    assert.deepEqual(log, ["flag"]);
  });

  test("Fischer: the full increment is added after each move", () => {
    const { move, p0, p1 } = setup({ mode: "fischer", extraSec: 3 });
    move(1_000); move(5_000);
    assert.equal(p0().main, 62_000);
    assert.equal(p1().main, 58_000);
  });

  test("Bronstein: the time used comes back, up to the limit", () => {
    const { move, p0, p1 } = setup({ mode: "bronstein", extraSec: 3 });
    move(1_050); move(5_000);
    assert.equal(p0().main, 60_000);
    assert.equal(p1().main, 58_000);
  });

  test("simple delay: main time starts after the delay, which does not carry over", () => {
    const { move, p0, p1 } = setup({ mode: "delay", extraSec: 5 });
    move(4_000); move(7_000);
    assert.equal(p0().main, 60_000);
    assert.equal(p1().main, 58_000);
    move(6_000);
    assert.equal(p0().main, 59_000);
  });

  test("Japanese: a period resets if the move is made within it, and is lost otherwise", () => {
    const { log, wait, move, game, p0 } = setup({ mode: "japanese", mainSec: 5 });
    move(12_000); // 5 s main, then 7 s of the first period
    assert.equal(p0().overtime, true);
    assert.equal(p0().periodsLeft, 3);
    assert.equal(p0().period, 10_000);
    move(0);
    move(25_000); // uses up two periods
    assert.equal(p0().periodsLeft, 1);
    assert.equal(p0().period, 10_000);
    move(0);
    wait(10_000); game.charge();
    assert.equal(p0().flagged, true);
    assert.deepEqual(log, ["overtime", "period 2", "period 1", "flag"]);
  });

  test("Japanese with no main time starts in byo-yomi", () => {
    const { p0 } = setup({ mode: "japanese", mainSec: 0 });
    assert.equal(p0().overtime, true);
    assert.equal(p0().period, 10_000);
  });

  test("Canadian: the period refills only after all its stones are played", () => {
    const { wait, move, game, p0 } = setup({ mode: "canadian", mainSec: 1 });
    move(3_000); // 1 s main, then 2 s of overtime
    assert.equal(p0().stonesLeft, 2);
    assert.equal(p0().period, 8_000);
    move(0); move(4_000);
    assert.equal(p0().stonesLeft, 1);
    assert.equal(p0().period, 4_000);
    move(0); move(3_000);
    assert.equal(p0().stonesLeft, 3);
    assert.equal(p0().period, 10_000);
    move(0);
    wait(10_000); game.charge();
    assert.equal(p0().flagged, true);
  });

  test("hourglass: time used goes to the opponent and the total never changes", () => {
    const { wait, move, game, p0, p1 } = setup({ mode: "hourglass", mainSec: 10 });
    move(3_050); move(1_000);
    assert.equal(p0().main, 7_950);
    assert.equal(p1().main, 12_050);
    wait(9_000); game.charge();
    assert.equal(p0().flagged, true);
    assert.equal(p0().main + p1().main, 20_000);
  });
});

describe("stages and handicap", () => {
  test("each stage adds its time once, on reaching its move", () => {
    const { log, move, p0, p1 } = setup({ stages: [{ afterMoves: 2, addSec: 30 }] });
    for (let k = 0; k < 3; k++) move(1_000);
    assert.equal(p0().main, 60_000 - 2_000 + 30_000);
    assert.equal(p1().main, 59_000);
    for (let k = 0; k < 3; k++) move(1_000);
    assert.equal(p0().main, 60_000 - 3_000 + 30_000);
    assert.deepEqual(log, ["stage", "stage"]);
  });

  test("handicap time goes to the chosen player only", () => {
    const { p0, p1 } = setup({ hcOn: true, hcPlayer: 1, hcSec: 20 });
    assert.equal(p0().main, 60_000);
    assert.equal(p1().main, 80_000);
  });
});

describe("saved games", () => {
  /** What a reload does to a save: Infinity turns into null and every object is a copy. */
  const viaJson = (game: ClockEngine) => JSON.parse(JSON.stringify(game.save()));

  test("nothing is saved before the first tap", () => {
    const { game } = setup({});
    game.reset(game.cfg);
    assert.equal(game.save(), null);
  });

  test("a restored game is paused, charges nothing for the gap, and plays on under its own settings", () => {
    const a = setup({ mode: "japanese", mainSec: 5 });
    a.move(17_000); a.move(1_000); a.wait(2_000); a.game.charge();
    const b = setup({});
    const saved = viaJson(a.game);
    b.game.restore(saved, saved.cfg);
    assert.equal(b.game.running, false);
    assert.deepEqual(b.game.players, a.game.players);
    b.wait(60_000);
    b.game.charge();
    assert.deepEqual(b.game.players, a.game.players);
    b.game.togglePause(); a.move(500); b.move(500);
    assert.deepEqual(b.game.players, a.game.players);
    a.game.undo(); b.game.undo();
    assert.deepEqual(b.game.players, a.game.players);
    assert.equal(b.game.active, a.game.active);
  });

  test("a damaged save is refused and leaves the current game alone", () => {
    const { game, move } = setup({});
    move(1_000);
    const before = viaJson(game);
    const hourglass = { ...game.cfg, mode: "hourglass" as const };
    for (const bad of [{ v: 2 }, { active: -1 }, { players: [{}, { main: null }] }, { undo: [{ active: 5, players: before.players }] }, { undo: null }]) {
      assert.throws(() => game.restore({ ...viaJson(game), ...bad }, hourglass));
      assert.deepEqual(viaJson(game), before);
      assert.equal(game.running, true);
    }
  });
});
