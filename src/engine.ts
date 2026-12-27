// Timing rules and game state. No DOM, sound or timers here, so the rules can be tested in Node.

export type Mode = "absolute" | "fischer" | "bronstein" | "delay" | "japanese" | "canadian" | "hourglass";
export type Side = 0 | 1; // 0 = top/left player, 1 = bottom/right player

/** One extra time stage: once a player completes `afterMoves` moves, `addSec` is added to their main time. */
export interface Stage { afterMoves: number; addSec: number }

export interface Config {
  mode: Mode;
  mainSec: number;
  extraSec: number; // increment / delay seconds
  periods: number; // Japanese byo-yomi periods
  stones: number; // Canadian stones per period
  periodSec: number; // byo-yomi period length
  hcOn: boolean;
  hcPlayer: Side;
  hcSec: number;
  stages: Stage[]; // multi-stage controls, e.g. 90 min for 40 moves then +30 min
}

export interface Player {
  main: number; // ms
  delay: number; // ms of free delay left this turn (simple delay)
  usedThisTurn: number; // ms of main time used this turn (Bronstein)
  overtime: boolean;
  periodsLeft: number;
  period: number; // ms left in current byo-yomi period
  stonesLeft: number;
  moves: number;
  flagged: boolean;
  lastSpoken: number;
  warned: boolean;
  turnMs: number; // wall time spent on the current move
  lastMoveMs: number; // how long the previous move took (-1 = none yet)
  stageIdx: number; // next entry of cfg.stages still to be reached
}

export interface Snapshot { players: [Player, Player]; active: Side | -1 }

/** A game in progress as plain data, ready for JSON. */
export interface SavedGame extends Snapshot { v: 1; cfg: Config; undo: Snapshot[] }

/** Called while time is charged or a turn ends, so the interface can announce what happened. */
export interface ClockEvents {
  overtime(): void; // main time ran out and byo-yomi began
  period(left: number): void; // a Japanese period was used up
  stage(): void; // a stage added main time
  flag(): void; // the player on move ran out of time
}

export type PressResult = "ignored" | "started" | "moved" | "flagged";

export const isByoyomi = (cfg: Config): boolean => cfg.mode === "japanese" || cfg.mode === "canadian";

/** Remaining ms in the phase that matters for the countdown. */
export function phaseLeft(p: Player): number {
  return p.overtime ? p.period : p.main + p.delay;
}

export function nextStage(cfg: Config, p: Player): Stage | undefined {
  return cfg.mode === "hourglass" || p.overtime ? undefined : cfg.stages[p.stageIdx];
}

const isSide = (v: unknown): v is Side => v === 0 || v === 1;
const other = (i: Side): Side => (i === 0 ? 1 : 0);

export class ClockEngine {
  cfg: Config;
  readonly players: [Player, Player];
  active: Side | -1 = -1; // whose clock is running (or paused on)
  running = false;
  readonly undoStack: Snapshot[] = [];
  private lastTs = 0; // the player on move has been charged up to this time
  private readonly events: ClockEvents;
  private readonly now: () => number;

  // Wall-clock time, not performance.now(): iOS freezes the latter while the app is suspended, but a
  // game clock must keep running for the player on move.
  constructor(cfg: Config, events: ClockEvents, now: () => number = () => Date.now()) {
    this.cfg = cfg;
    this.events = events;
    this.now = now;
    this.players = [this.newPlayer(0), this.newPlayer(1)];
  }

  /** Charge the player on move for all time since the last charge. */
  charge(): void {
    if (!this.running || this.active === -1) return;
    const now = this.now();
    const dt = now - this.lastTs;
    this.lastTs = now;
    this.consume(this.active, dt);
  }

  /** Side `i` taps the clock. The time up to the tap is charged first, so a tap after time is up loses. */
  press(i: Side): PressResult {
    if (this.hasFlag()) return "ignored";
    if (this.active === -1) { // first press starts the opponent's clock
      this.start(other(i));
      return "started";
    }
    if (!this.running || this.active !== i) return "ignored";
    this.charge();
    if (this.hasFlag()) return "flagged";
    this.pushUndo();
    this.endTurn(i);
    this.active = other(i);
    this.startTurn(this.active); // its time runs from the charge above, so no gap opens between turns
    return "moved";
  }

  /** Start, pause or resume. Returns false if nothing changed or the flag fell on the way. */
  togglePause(): boolean {
    if (this.hasFlag()) return false;
    if (this.active === -1) { this.start(1); return true; } // bottom (e.g. White / Black-in-Go) starts
    if (this.running) {
      this.charge();
      if (this.hasFlag()) return false;
      this.running = false;
    } else {
      this.lastTs = this.now();
      this.running = true;
    }
    return true;
  }

  /** Give the turn back to the player who just pressed, with clocks as they were at that press. Leaves the clock paused. */
  undo(): boolean {
    const s = this.undoStack.pop();
    if (!s) return false;
    [this.players[0], this.players[1]] = s.players;
    this.active = s.active;
    this.running = false;
    return true;
  }

  reset(cfg: Config): void {
    this.cfg = cfg;
    this.running = false;
    this.active = -1;
    this.players[0] = this.newPlayer(0);
    this.players[1] = this.newPlayer(1);
    this.undoStack.length = 0;
  }

  /** The game in progress, or null if none has started. Shares its objects with the engine, so store it right away. */
  save(): SavedGame | null {
    return this.active === -1 ? null : { v: 1, cfg: this.cfg, players: this.players, active: this.active, undo: this.undoStack };
  }

  /**
   * Bring back a saved game, paused: time since the save is charged to nobody. `cfg` is the saved config
   * with any missing fields filled in. Throws, leaving the current game as it was, if the save is damaged.
   */
  restore(saved: SavedGame, cfg: Config): void {
    if (saved.v !== 1 || !isSide(saved.active)) throw new Error("bad saved game");
    const revive = (s: Snapshot): [Player, Player] => [this.revivePlayer(cfg, 0, s.players[0]), this.revivePlayer(cfg, 1, s.players[1])];
    const players = revive(saved);
    const undos = saved.undo.map((s): Snapshot => {
      if (!isSide(s.active)) throw new Error("bad saved undo");
      return { players: revive(s), active: s.active };
    });
    this.reset(cfg);
    [this.players[0], this.players[1]] = players;
    this.active = saved.active;
    this.undoStack.push(...undos);
  }

  /** Checks a saved player field by field. JSON has no Infinity, so lastSpoken comes back as null. */
  private revivePlayer(cfg: Config, i: Side, saved: Player): Player {
    const fresh = this.newPlayer(i, cfg);
    const p: Player = { ...fresh, ...saved, lastSpoken: saved.lastSpoken ?? Infinity };
    for (const k of Object.keys(fresh) as (keyof Player)[]) {
      if (typeof p[k] !== typeof fresh[k]) throw new Error(`bad saved ${k}`);
    }
    return p;
  }

  private hasFlag(): boolean { return this.players[0].flagged || this.players[1].flagged; }

  private start(i: Side): void {
    this.active = i;
    this.startTurn(i);
    this.lastTs = this.now();
    this.running = true;
  }

  private pushUndo(): void {
    this.undoStack.push({ players: [{ ...this.players[0] }, { ...this.players[1] }], active: this.active });
    if (this.undoStack.length > 50) this.undoStack.shift();
  }

  private newPlayer(i: Side, cfg = this.cfg): Player {
    const main = cfg.mainSec * 1000 + (cfg.hcOn && cfg.hcPlayer === i ? cfg.hcSec * 1000 : 0);
    const p: Player = { main, delay: 0, usedThisTurn: 0, overtime: false, periodsLeft: cfg.periods, period: cfg.periodSec * 1000,
      stonesLeft: cfg.stones, moves: 0, flagged: false, lastSpoken: Infinity, warned: false, turnMs: 0, lastMoveMs: -1, stageIdx: 0 };
    if (main <= 0 && isByoyomi(cfg)) this.enterOvertime(p, cfg);
    return p;
  }

  private enterOvertime(p: Player, cfg = this.cfg): void {
    p.overtime = true;
    p.main = 0;
    p.periodsLeft = cfg.periods;
    p.stonesLeft = cfg.stones;
    p.period = cfg.periodSec * 1000;
    p.lastSpoken = Infinity;
    p.warned = false;
  }

  private startTurn(i: Side): void {
    const p = this.players[i];
    p.delay = this.cfg.mode === "delay" ? this.cfg.extraSec * 1000 : 0;
    p.usedThisTurn = 0;
    p.turnMs = 0;
    p.lastSpoken = Infinity;
  }

  private consume(i: Side, dt: number): void {
    const cfg = this.cfg;
    const p = this.players[i];
    if (p.flagged) return;
    p.turnMs += dt;
    if (cfg.mode === "hourglass") {
      const d = Math.min(p.main, dt);
      p.main -= d;
      this.players[other(i)].main += d; // sand flows to the opponent
      if (p.main <= 0) this.flag(i);
      return;
    }
    if (p.delay > 0) {
      const d = Math.min(p.delay, dt);
      p.delay -= d; dt -= d;
    }
    if (dt <= 0) return;
    if (!p.overtime) {
      const d = Math.min(p.main, dt);
      p.main -= d; p.usedThisTurn += d; dt -= d;
      if (p.main <= 0) {
        if (!isByoyomi(cfg)) return this.flag(i);
        this.enterOvertime(p);
        this.events.overtime();
      }
    }
    if (!p.overtime || dt <= 0) return;
    p.period -= dt;
    if (cfg.mode === "japanese") {
      while (p.period <= 0 && p.periodsLeft > 1) {
        p.periodsLeft--;
        p.period += cfg.periodSec * 1000;
        p.lastSpoken = Infinity;
        this.events.period(p.periodsLeft);
      }
    }
    if (p.period <= 0) { p.period = 0; this.flag(i); }
  }

  private endTurn(i: Side): void {
    const cfg = this.cfg;
    const p = this.players[i];
    p.moves++;
    p.lastMoveMs = p.turnMs;
    const stage = cfg.stages[p.stageIdx];
    if (stage && cfg.mode !== "hourglass" && p.moves >= stage.afterMoves) {
      p.stageIdx++;
      if (!p.overtime) {
        p.main += stage.addSec * 1000;
        p.lastSpoken = Infinity;
        this.events.stage();
      }
    }
    switch (cfg.mode) {
      case "fischer": p.main += cfg.extraSec * 1000; break;
      case "bronstein": p.main += Math.min(cfg.extraSec * 1000, p.usedThisTurn); break;
      case "japanese": if (p.overtime) p.period = cfg.periodSec * 1000; break;
      case "canadian":
        if (p.overtime) {
          p.stonesLeft--;
          if (p.stonesLeft <= 0) { p.stonesLeft = cfg.stones; p.period = cfg.periodSec * 1000; p.warned = false; }
        }
        break;
    }
    p.delay = 0;
  }

  private flag(i: Side): void {
    this.players[i].flagged = true;
    this.running = false;
    this.events.flag();
  }
}
