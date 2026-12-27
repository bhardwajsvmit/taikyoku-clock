// Clock rules for Taikyoku Clock. Pure TypeScript with no React Native imports, so the timing rules
// run under `npm test` without a device. Everything the outside world does (sound, speech, haptics,
// the screen staying on, the tick timer) goes through the Effects interface.

export type Mode = "absolute" | "fischer" | "bronstein" | "delay" | "japanese" | "canadian" | "hourglass";
export type AlertMethod = "off" | "beep" | "voice";
export type Theme = "auto" | "wood" | "sakura" | "ocean" | "contrast" | "light" | "dark";
export type Layout = "auto" | "facing" | "upright";
export type Haptic = "tap" | "tick" | "warn" | "period" | "flag";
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

export interface Prefs {
  threshold: number;
  alert: AlertMethod;
  lang: string;
  vibrate: boolean;
  tapHaptic: boolean;
  theme: Theme;
  layout: Layout;
}

export interface Preset { name: string; cfg: Config; builtin?: boolean }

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

export interface Effects {
  speak(text: string, lang: string): void;
  stopSpeech(): void;
  tone(freq: ToneFreq, durSec: number): void;
  haptic(kind: Haptic): void;
  keepAwake(on: boolean): void;
  /** Start or stop calling tick() about 10 times a second. */
  setLoop(on: boolean): void;
}

export type ToneFreq = 440 | 660 | 880 | 1046;

export const DEFAULT_PREFS: Prefs = { threshold: 10, alert: "voice", lang: "", vibrate: true, tapHaptic: true, theme: "auto", layout: "auto" };

const BASE: Config = { mode: "fischer", mainSec: 300, extraSec: 3, periods: 5, stones: 25, periodSec: 30, hcOn: false, hcPlayer: 1, hcSec: 300, stages: [] };
const mk = (c: Partial<Config>): Config => ({ ...BASE, ...c });

export const BUILTIN: Preset[] = [
  { name: "Go · 30m + 5×30s", cfg: mk({ mode: "japanese", mainSec: 1800, periods: 5, periodSec: 30 }), builtin: true },
  { name: "Go · 10m + 3×30s", cfg: mk({ mode: "japanese", mainSec: 600, periods: 3, periodSec: 30 }), builtin: true },
  { name: "Go · 20m + 25/5m Canadian", cfg: mk({ mode: "canadian", mainSec: 1200, stones: 25, periodSec: 300 }), builtin: true },
  { name: "Blitz 3+2", cfg: mk({ mode: "fischer", mainSec: 180, extraSec: 2 }), builtin: true },
  { name: "Blitz 5+3", cfg: mk({ mode: "fischer", mainSec: 300, extraSec: 3 }), builtin: true },
  { name: "Rapid 15+10", cfg: mk({ mode: "fischer", mainSec: 900, extraSec: 10 }), builtin: true },
  { name: "Classical 90+30", cfg: mk({ mode: "fischer", mainSec: 5400, extraSec: 30 }), builtin: true },
  { name: "FIDE 90/40 + 30m, +30s", cfg: mk({ mode: "fischer", mainSec: 5400, extraSec: 30, stages: [{ afterMoves: 40, addSec: 1800 }] }), builtin: true },
  { name: "Classical 2h/40 + 1h/20 + 30m", cfg: mk({ mode: "absolute", mainSec: 7200, stages: [{ afterMoves: 40, addSec: 3600 }, { afterMoves: 60, addSec: 1800 }] }), builtin: true },
  { name: "US 40/120, G/60 d5", cfg: mk({ mode: "delay", mainSec: 7200, extraSec: 5, stages: [{ afterMoves: 40, addSec: 3600 }] }), builtin: true },
  { name: "Shogi 10m + 30s", cfg: mk({ mode: "japanese", mainSec: 600, periods: 1, periodSec: 30 }), builtin: true },
  { name: "Bronstein 5|3", cfg: mk({ mode: "bronstein", mainSec: 300, extraSec: 3 }), builtin: true },
  { name: "US delay G/30 d5", cfg: mk({ mode: "delay", mainSec: 1800, extraSec: 5 }), builtin: true },
  { name: "Hourglass 1m", cfg: mk({ mode: "hourglass", mainSec: 60 }), builtin: true },
  { name: "Sudden death 5m", cfg: mk({ mode: "absolute", mainSec: 300 }), builtin: true },
];

export const DEFAULT_CONFIG: Config = BUILTIN[0].cfg;

const other = (i: Side): Side => (i === 0 ? 1 : 0);

interface Snapshot { players: [Player, Player]; active: Side | -1 }

/** A game in progress as plain data, ready for JSON. */
export interface SavedGame extends Snapshot { v: 1; cfg: Config; undo: Snapshot[] }

export class ClockEngine {
  cfg: Config;
  prefs: Prefs;
  players: [Player, Player];
  active: Side | -1 = -1; // whose clock is running (or paused on)
  running = false;

  private lastTs = 0;
  private undoStack: Snapshot[] = [];
  private version = 0;
  private listeners = new Set<() => void>();
  private fx: Effects;
  private now: () => number;

  constructor(cfg: Config, prefs: Prefs, fx: Effects, now: () => number = Date.now) {
    this.cfg = cfg;
    this.prefs = prefs;
    this.fx = fx;
    this.now = now;
    this.players = [this.newPlayer(0), this.newPlayer(1)];
  }

  // ----- store interface for useSyncExternalStore -----
  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  };
  getVersion = (): number => this.version;
  private changed(): void {
    this.version++;
    this.listeners.forEach(fn => fn());
  }

  get canUndo(): boolean { return this.undoStack.length > 0; }
  get someoneFlagged(): boolean { return this.players[0].flagged || this.players[1].flagged; }
  /** True before anyone has played: nothing would be lost by resetting. */
  get fresh(): boolean { return this.active === -1 && this.players.every(p => p.moves === 0); }

  private isByoyomi(): boolean { return this.cfg.mode === "japanese" || this.cfg.mode === "canadian"; }

  private newPlayer(i: Side): Player {
    const c = this.cfg;
    const main = c.mainSec * 1000 + (c.hcOn && c.hcPlayer === i ? c.hcSec * 1000 : 0);
    const p: Player = {
      main, delay: 0, usedThisTurn: 0, overtime: false, periodsLeft: c.periods, period: c.periodSec * 1000,
      stonesLeft: c.stones, moves: 0, flagged: false, lastSpoken: Infinity, warned: false, turnMs: 0, lastMoveMs: -1, stageIdx: 0,
    };
    if (main <= 0 && this.isByoyomi()) this.enterOvertime(p);
    return p;
  }

  private enterOvertime(p: Player): void {
    p.overtime = true;
    p.main = 0;
    p.periodsLeft = this.cfg.periods;
    p.stonesLeft = this.cfg.stones;
    p.period = this.cfg.periodSec * 1000;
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

  private consume(i: Side, dtIn: number): void {
    let dt = dtIn;
    const p = this.players[i];
    if (p.flagged) return;
    p.turnMs += dt;
    if (this.cfg.mode === "hourglass") {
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
        if (!this.isByoyomi()) { this.flag(i); return; }
        this.enterOvertime(p);
        this.announce(this.cfg.mode === "japanese" ? `Byo-yomi, ${this.cfg.periods}` : "Overtime");
      }
    }
    if (!p.overtime || dt <= 0) return;
    p.period -= dt;
    if (this.cfg.mode === "japanese") {
      while (p.period <= 0 && p.periodsLeft > 1) {
        p.periodsLeft--;
        p.period += this.cfg.periodSec * 1000;
        p.lastSpoken = Infinity;
        this.announce(p.periodsLeft === 1 ? "Last period" : String(p.periodsLeft));
        this.buzz("period");
      }
    }
    if (p.period <= 0) { p.period = 0; this.flag(i); }
  }

  private endTurn(i: Side): void {
    const p = this.players[i];
    const c = this.cfg;
    p.moves++;
    p.lastMoveMs = p.turnMs;
    const stage = c.stages[p.stageIdx];
    if (stage && c.mode !== "hourglass" && p.moves >= stage.afterMoves) {
      p.stageIdx++;
      if (!p.overtime) {
        p.main += stage.addSec * 1000;
        p.lastSpoken = Infinity;
        this.buzz("period");
      }
    }
    switch (c.mode) {
      case "fischer": p.main += c.extraSec * 1000; break;
      case "bronstein": p.main += Math.min(c.extraSec * 1000, p.usedThisTurn); break;
      case "japanese": if (p.overtime) p.period = c.periodSec * 1000; break;
      case "canadian":
        if (p.overtime) {
          p.stonesLeft--;
          if (p.stonesLeft <= 0) { p.stonesLeft = c.stones; p.period = c.periodSec * 1000; p.warned = false; }
        }
        break;
    }
    p.delay = 0;
  }

  private flag(i: Side): void {
    this.players[i].flagged = true;
    this.running = false;
    this.fx.setLoop(false);
    this.fx.keepAwake(false);
    this.announce("Time", true);
    this.buzz("flag");
    this.tone(440, 0.9);
    this.changed();
  }

  /**
   * Charges the running player for time elapsed since the last charge. Uses wall-clock time because
   * the OS suspends timers in the background, and a game clock must keep running for the player on move.
   */
  private settle(): void {
    if (!this.running || this.active === -1) return;
    const now = this.now();
    const dt = now - this.lastTs;
    this.lastTs = now;
    this.consume(this.active, dt);
  }

  tick = (): void => {
    if (!this.running || this.active === -1) return;
    const a = this.active;
    this.settle();
    if (this.running) this.checkCountdown(a);
    this.changed();
  };

  /** Call when the app returns to the foreground: catches the clock up after a suspension. */
  resume(): void {
    if (!this.running) return;
    this.tick();
    if (this.running) this.fx.keepAwake(true);
  }

  private checkCountdown(i: Side): void {
    const p = this.players[i];
    const { prefs, cfg } = this;
    if (cfg.mode === "canadian" && p.overtime && !p.warned && p.period < p.stonesLeft * prefs.threshold * 1000) {
      p.warned = true;
      this.tone(660, 0.25); this.buzz("warn");
    }
    if (p.delay > 0) return; // free delay time is not counted down
    const left = Math.ceil(phaseLeft(p) / 1000);
    if (left <= prefs.threshold && left > 0 && left < p.lastSpoken) {
      p.lastSpoken = left;
      if (prefs.alert === "voice") this.announce(String(left));
      else if (prefs.alert === "beep") this.tone(left <= 3 ? 1046 : 880, 0.09);
      this.buzz("tick");
    }
  }

  // ----- controls -----
  press(i: Side): void {
    if (this.someoneFlagged) return;
    if (this.active === -1) { this.switchTo(other(i)); return; } // first press starts the opponent's clock
    if (!this.running || this.active !== i) return;
    this.settle(); // charge the time since the last tick, or every move would get up to 100 ms free
    if (!this.running) return; // the flag fell in that remainder
    this.pushUndo();
    this.endTurn(i);
    if (this.prefs.tapHaptic) this.buzz("tap", true);
    this.switchTo(other(i));
  }

  private switchTo(next: Side): void {
    this.active = next;
    this.startTurn(next);
    this.running = true;
    this.lastTs = this.now();
    this.fx.setLoop(true);
    this.fx.keepAwake(true);
    this.changed();
  }

  togglePause(): void {
    if (this.someoneFlagged) return;
    if (this.active === -1) { this.switchTo(1); return; } // bottom player's clock starts
    if (this.running) {
      this.settle();
      if (!this.running) return; // the flag fell in that remainder
      this.running = false;
      this.fx.setLoop(false);
      this.fx.keepAwake(false);
      this.fx.stopSpeech();
    } else {
      this.running = true;
      this.lastTs = this.now();
      this.fx.setLoop(true);
      this.fx.keepAwake(true);
    }
    this.changed();
  }

  private pushUndo(): void {
    this.undoStack.push({ players: [{ ...this.players[0] }, { ...this.players[1] }], active: this.active });
    if (this.undoStack.length > 50) this.undoStack.shift();
  }

  /** Give the turn back to the player who just pressed, with clocks as they were at that press. Leaves the clock paused. */
  undo(): void {
    const s = this.undoStack.pop();
    if (!s) return;
    this.fx.setLoop(false);
    this.fx.keepAwake(false);
    this.players = [s.players[0], s.players[1]];
    this.active = s.active;
    this.running = false;
    this.changed();
  }

  reset(): void {
    this.fx.setLoop(false);
    this.fx.keepAwake(false);
    this.running = false;
    this.active = -1;
    this.players = [this.newPlayer(0), this.newPlayer(1)];
    this.undoStack.length = 0;
    this.changed();
  }

  /** The game in progress, or null if none has started. Shares its objects with the engine, so serialise it right away. */
  save(): SavedGame | null {
    return this.active === -1 ? null : { v: 1, cfg: this.cfg, players: this.players, active: this.active, undo: this.undoStack };
  }

  /**
   * Brings back a saved game, paused: time since the save is charged to nobody. Returns false, leaving the
   * current game as it was, if the save is missing or damaged.
   */
  restore(raw: unknown): boolean {
    const saved = record(raw);
    if (!saved || saved.v !== 1 || !record(saved.cfg)) return false;
    const cfg = parseConfig(saved.cfg);
    const game = parseSnapshot(saved, cfg);
    if (!game || !Array.isArray(saved.undo)) return false;
    const undo: Snapshot[] = [];
    for (const item of saved.undo) {
      const s = parseSnapshot(item, cfg);
      if (!s) return false;
      undo.push(s);
    }
    this.setConfig(cfg);
    this.players = game.players;
    this.active = game.active;
    this.undoStack = undo;
    this.changed();
    return true;
  }

  setConfig(cfg: Config): void {
    this.cfg = cfg;
    this.reset();
  }

  setPrefs(prefs: Prefs): void {
    this.prefs = prefs;
    this.changed();
  }

  // ----- gated outputs -----
  private announce(text: string, force = false): void {
    const { alert, lang } = this.prefs;
    if (alert === "off") return;
    if (alert !== "voice" && !force) return;
    this.fx.speak(text, lang);
  }
  private tone(freq: ToneFreq, dur: number): void {
    if (this.prefs.alert === "off") return;
    this.fx.tone(freq, dur);
  }
  private buzz(kind: Haptic, isTap = false): void {
    if (!isTap && !this.prefs.vibrate) return;
    this.fx.haptic(kind);
  }
}

/** Remaining ms in the phase that matters for the countdown. */
export function phaseLeft(p: Player): number {
  return p.overtime ? p.period : p.main + p.delay;
}

// ---------- formatting ----------
export function fmt(ms: number): string {
  if (ms <= 0) return "0:00";
  if (ms < 10_000) return (Math.ceil(ms / 100) / 10).toFixed(1);
  const t = Math.ceil(ms / 1000);
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
  const ss = String(s).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}
export const fmtShort = (ms: number): string => (ms < 60_000 ? `${(ms / 1000).toFixed(1)}s` : fmt(ms));
export const short = (sec: number): string => (sec >= 60 ? (sec % 60 ? `${Math.floor(sec / 60)}m${sec % 60}s` : `${sec / 60}m`) : `${sec}s`);

export function modeLabel(c: Config): string {
  switch (c.mode) {
    case "japanese": return `Byo-yomi ${c.periods}×${short(c.periodSec)}`;
    case "canadian": return `Canadian ${c.stones}/${short(c.periodSec)}`;
    case "fischer": return `Fischer +${c.extraSec}s`;
    case "bronstein": return `Bronstein ${c.extraSec}s`;
    case "delay": return `Delay ${c.extraSec}s`;
    case "hourglass": return "Hourglass";
    default: return c.stages.length ? `${c.stages.length + 1} stages` : "Sudden death";
  }
}

// ---------- what each half shows ----------
export interface InfoView { text: string; dots?: { on: number; total: number }; stone?: boolean }
export interface HalfView {
  live: boolean;
  flag: boolean;
  low: boolean;
  pulse: boolean; // true during the dim half of the low-time pulse
  time: string;
  long: boolean; // h:mm:ss needs smaller digits to fit
  pill: string;
  moves: string;
  info: InfoView;
}

function nextStage(e: ClockEngine, p: Player): Stage | undefined {
  return e.cfg.mode === "hourglass" || p.overtime ? undefined : e.cfg.stages[p.stageIdx];
}

function infoFor(e: ClockEngine, i: Side): InfoView {
  const p = e.players[i];
  const c = e.cfg;
  if (p.flagged) return { text: "Out of time" };
  const next = nextStage(e, p);
  if (next) {
    const left = next.afterMoves - p.moves;
    return { text: `${left} move${left === 1 ? "" : "s"} to +${short(next.addSec)}` };
  }
  switch (c.mode) {
    case "japanese": {
      if (!p.overtime) return { text: `Main time · then ${c.periods}×${short(c.periodSec)}` };
      const text = p.periodsLeft === 1 ? "Last period" : `${p.periodsLeft} periods left`;
      return c.periods <= 10 ? { text, dots: { on: p.periodsLeft, total: c.periods } } : { text };
    }
    case "canadian":
      if (!p.overtime) return { text: `Main time · then ${c.stones} stones / ${short(c.periodSec)}` };
      return { text: `${p.stonesLeft} of ${c.stones} stones to play`, stone: true };
    case "delay":
      return { text: e.active === i && e.running && p.delay > 0 ? `Delay ${(p.delay / 1000).toFixed(1)}s` : `${c.extraSec}s delay each move` };
    case "fischer": return { text: `+${c.extraSec}s after each move` };
    case "bronstein": return { text: `Up to ${c.extraSec}s back each move` };
    case "hourglass": return { text: "Your thinking time goes to your opponent" };
    default: return { text: "No added time" };
  }
}

export function viewFor(e: ClockEngine, i: Side, nowMs: number): HalfView {
  const p = e.players[i];
  const left = phaseLeft(p);
  const shown = p.flagged ? "0:00" : fmt(p.overtime ? p.period : p.main);
  const live = e.active === i && !p.flagged;
  const low = !p.flagged && left <= e.prefs.threshold * 1000 && left > 0 && p.delay <= 0;
  const next = nextStage(e, p);
  const mv = next ? `Move ${p.moves}/${next.afterMoves}` : `Move ${p.moves}`;
  return {
    live,
    flag: p.flagged,
    low,
    pulse: live && low && Math.floor(nowMs / 500) % 2 === 1,
    time: shown,
    long: shown.length > 5,
    pill: p.overtime ? (e.cfg.mode === "japanese" ? "Byo-yomi" : "Overtime") : modeLabel(e.cfg),
    moves: p.lastMoveMs >= 0 ? `${mv} · last ${fmtShort(p.lastMoveMs)}` : mv,
    info: infoFor(e, i),
  };
}

export function sameView(a: HalfView, b: HalfView): boolean {
  return a.live === b.live && a.flag === b.flag && a.low === b.low && a.pulse === b.pulse && a.time === b.time && a.long === b.long
    && a.pill === b.pill && a.moves === b.moves && a.info.text === b.info.text && a.info.stone === b.info.stone
    && a.info.dots?.on === b.info.dots?.on && a.info.dots?.total === b.info.dots?.total;
}

export function hintFor(e: ClockEngine): string {
  if (e.someoneFlagged) return "Flag fell · reset for a new game";
  if (e.active === -1) return "Tap your side to start your opponent's clock";
  return e.running ? "Tap your side after you move" : "Paused";
}

// ---------- settings form ----------
export const NOTES: Record<Mode, string> = {
  japanese: "After main time, each move must be made within one period. Moving in time keeps the period; running past it uses one up. Losing the last period loses the game.",
  canadian: "After main time, play the set number of stones within the period. When all are played, a fresh period starts.",
  fischer: "The increment is added to your clock after every move, so time can build up.",
  bronstein: "After each move you get back the time you used, up to the delay. Your clock never grows past where the move began.",
  delay: "Your clock waits for the delay before it starts counting down on each move. Unused delay is lost.",
  absolute: "One fixed amount of time for the whole game.",
  hourglass: "Time you spend thinking drains from your clock into your opponent's, like a sand timer. Run out and you lose.",
};

/** The time-control part of the settings form, in the units the form edits. */
export interface ConfigDraft {
  mode: Mode;
  mainMin: number;
  mainSec: number;
  extra: number;
  periods: number;
  stones: number;
  perMin: number;
  perSec: number;
  hcOn: boolean;
  hcPlayer: Side;
  hcMin: number;
  stages: { id: number; afterMoves: number; addMin: number }[];
}

let nextStageId = 1;
export const newStageId = (): number => nextStageId++;

export function draftFrom(c: Config): ConfigDraft {
  return {
    mode: c.mode,
    mainMin: Math.floor(c.mainSec / 60),
    mainSec: c.mainSec % 60,
    extra: c.extraSec,
    periods: c.periods,
    stones: c.stones,
    perMin: Math.floor(c.periodSec / 60),
    perSec: c.periodSec % 60,
    hcOn: c.hcOn,
    hcPlayer: c.hcPlayer,
    hcMin: Math.round(c.hcSec / 60),
    stages: c.stages.map(s => ({ id: newStageId(), afterMoves: s.afterMoves, addMin: Math.round(s.addSec / 60) })),
  };
}

/** Drops empty stages, sorts by move count and keeps the first of any duplicates. */
export function cleanStages(list: Stage[]): Stage[] {
  const seen = new Set<number>();
  return list
    .filter(s => s.afterMoves > 0 && s.addSec > 0)
    .sort((a, b) => a.afterMoves - b.afterMoves)
    .filter(s => (seen.has(s.afterMoves) ? false : (seen.add(s.afterMoves), true)));
}

export function configFrom(d: ConfigDraft): Config {
  return {
    mode: d.mode,
    mainSec: d.mainMin * 60 + Math.min(59, d.mainSec),
    extraSec: d.extra,
    periods: Math.max(1, d.periods),
    stones: Math.max(1, d.stones),
    periodSec: Math.max(1, d.perMin * 60 + Math.min(59, d.perSec)),
    hcOn: d.hcOn,
    hcPlayer: d.hcPlayer,
    hcSec: d.hcMin * 60,
    stages: d.mode === "hourglass" ? [] : cleanStages(d.stages.map(s => ({ afterMoves: s.afterMoves, addSec: s.addMin * 60 }))),
  };
}

// ---------- reading stored settings ----------
const MODES: readonly Mode[] = ["absolute", "fischer", "bronstein", "delay", "japanese", "canadian", "hourglass"];
const ALERTS: readonly AlertMethod[] = ["off", "beep", "voice"];
const THEMES: readonly Theme[] = ["auto", "wood", "sakura", "ocean", "contrast", "light", "dark"];
const LAYOUTS: readonly Layout[] = ["auto", "facing", "upright"];

const count = (v: unknown, fallback: number, min = 0): number =>
  typeof v === "number" && Number.isFinite(v) && v >= min ? Math.floor(v) : fallback;
const oneOf = <T,>(v: unknown, allowed: readonly T[], fallback: T): T =>
  (allowed.includes(v as T) ? (v as T) : fallback);
const record = (v: unknown): Record<string, unknown> | null =>
  (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

/** Stored settings can come from an older version, so every field is checked rather than trusted. */
export function parseConfig(raw: unknown): Config {
  const r = record(raw);
  if (!r) return DEFAULT_CONFIG;
  const d = DEFAULT_CONFIG;
  const stages = Array.isArray(r.stages)
    ? cleanStages(r.stages.map(s => {
        const o = record(s);
        return { afterMoves: count(o?.afterMoves, 0), addSec: count(o?.addSec, 0) };
      }))
    : [];
  return {
    mode: oneOf(r.mode, MODES, d.mode),
    mainSec: count(r.mainSec, d.mainSec),
    extraSec: count(r.extraSec, d.extraSec),
    periods: count(r.periods, d.periods, 1),
    stones: count(r.stones, d.stones, 1),
    periodSec: count(r.periodSec, d.periodSec, 1),
    hcOn: r.hcOn === true,
    hcPlayer: r.hcPlayer === 0 ? 0 : 1,
    hcSec: count(r.hcSec, d.hcSec),
    stages,
  };
}

function parsePlayer(raw: unknown, cfg: Config): Player | null {
  const r = record(raw);
  if (!r) return null;
  const num = (k: keyof Player, min = 0): number => {
    const v = r[k];
    return typeof v === "number" && Number.isFinite(v) && v >= min ? v : NaN;
  };
  const { overtime, flagged, warned } = r;
  if (typeof overtime !== "boolean" || typeof flagged !== "boolean" || typeof warned !== "boolean") return null;
  const p: Player = {
    main: num("main"), delay: num("delay"), usedThisTurn: num("usedThisTurn"), overtime,
    periodsLeft: num("periodsLeft"), period: num("period"), stonesLeft: num("stonesLeft"), moves: num("moves"), flagged,
    lastSpoken: r.lastSpoken === null ? Infinity : num("lastSpoken"), // JSON has no Infinity, so it is stored as null
    warned, turnMs: num("turnMs"), lastMoveMs: num("lastMoveMs", -1), stageIdx: num("stageIdx"),
  };
  if (p.stageIdx > cfg.stages.length) return null;
  return Object.values(p).some(v => Number.isNaN(v)) ? null : p;
}

function parseSnapshot(raw: unknown, cfg: Config): Snapshot | null {
  const r = record(raw);
  if (!r || (r.active !== 0 && r.active !== 1) || !Array.isArray(r.players) || r.players.length !== 2) return null;
  const a = parsePlayer(r.players[0], cfg), b = parsePlayer(r.players[1], cfg);
  return a && b ? { players: [a, b], active: r.active } : null;
}

export function parsePrefs(raw: unknown): Prefs {
  const r = record(raw);
  if (!r) return DEFAULT_PREFS;
  const d = DEFAULT_PREFS;
  return {
    threshold: Math.min(60, count(r.threshold, d.threshold)),
    alert: oneOf(r.alert, ALERTS, d.alert),
    lang: typeof r.lang === "string" ? r.lang : d.lang,
    vibrate: typeof r.vibrate === "boolean" ? r.vibrate : d.vibrate,
    tapHaptic: typeof r.tapHaptic === "boolean" ? r.tapHaptic : d.tapHaptic,
    theme: oneOf(r.theme, THEMES, d.theme),
    layout: oneOf(r.layout, LAYOUTS, d.layout),
  };
}

export function parsePresets(raw: unknown): Preset[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap(item => {
    const o = record(item);
    return o && typeof o.name === "string" ? [{ name: o.name, cfg: parseConfig(o.cfg) }] : [];
  });
}
