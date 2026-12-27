// Reloads the built page in the middle of a game and checks that the same game comes back, in every time system.
// Run with `npm run check:reload` (after `npx playwright install chromium` the first time).
import assert from "node:assert/strict";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright";

const url = pathToFileURL(fileURLToPath(new URL("../dist/game-clock.html", import.meta.url))).href;
const base = { mode: "absolute", mainSec: 60, extraSec: 5, periods: 3, stones: 5, periodSec: 30, hcOn: false, hcPlayer: 1, hcSec: 300, stages: [] };
const cases = [
  { name: "sudden death, two stages", cfg: { stages: [{ afterMoves: 1, addSec: 60 }, { afterMoves: 9, addSec: 60 }] } },
  { name: "Fischer, time handicap", cfg: { mode: "fischer", hcOn: true } },
  { name: "Bronstein", cfg: { mode: "bronstein" } },
  { name: "simple delay, inside the delay", cfg: { mode: "delay" }, lastThink: 2 },
  { name: "Japanese byo-yomi, one period lost", cfg: { mode: "japanese", mainSec: 10 }, lastThink: 45, expect: /2 periods left/ },
  { name: "Canadian byo-yomi, one stone played", cfg: { mode: "canadian", mainSec: 10 }, expect: /4 of 5 stones/ },
  { name: "hourglass", cfg: { mode: "hourglass" } },
];

const browser = await chromium.launch();
try {
  for (const c of cases) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await context.route(/^https?:/, r => r.abort()); // web fonts are not needed here
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    await page.clock.install({ time: new Date("2026-01-01T12:00:00Z") });
    await page.goto(url);
    await page.clock.pauseAt(new Date("2026-01-01T13:00:00Z")); // from here time moves only in think()
    await page.evaluate(cfg => localStorage.setItem("tk.cfg", JSON.stringify(cfg)), { ...base, ...c.cfg });
    await page.reload();

    const think = s => page.clock.runFor(s * 1000);
    const tap = i => page.locator(`#p${i}`).dispatchEvent("pointerdown");
    const pause = () => page.locator("#btnPlay").click();
    const screen = () => page.evaluate(() => ({
      halves: ["p0", "p1"].map(id => {
        const h = document.getElementById(id);
        return { text: [...h.querySelectorAll("[data-k]")].map(e => e.textContent), live: h.classList.contains("live"), flag: h.classList.contains("flag") };
      }),
      hint: document.getElementById("hint").textContent,
      canUndo: !document.getElementById("btnUndo").disabled,
    }));

    await tap(0); // starts the bottom player
    await think(12); await tap(1);
    await think(7); await tap(0);
    await think(c.lastThink ?? 4);

    // Reload with the clock running. Fake time stands still during a reload, so the clocks must match exactly.
    const running = await screen();
    if (c.expect) assert.match(JSON.stringify(running), c.expect, c.name);
    await page.reload();
    const back = await screen();
    assert.equal(back.hint, "Paused", c.name);
    // The delay countdown is only shown while running, so compare that line once resumed.
    if (c.cfg.mode !== "delay") assert.deepEqual(back.halves, running.halves, c.name);
    await think(60);
    assert.deepEqual(await screen(), back, `${c.name}: stays paused`);
    await pause(); // resume
    assert.deepEqual(await screen(), running, `${c.name}: resumes where it was`);

    // Undo still works after a reload, and gives the same result as without one.
    await think(1);
    await pause();
    const paused = await screen();
    await page.reload();
    assert.deepEqual(await screen(), paused, `${c.name}: paused reload`);
    await page.locator("#btnUndo").click();
    assert.ok((await screen()).halves[0].live, `${c.name}: undo returns the turn`);

    // A lost game stays lost, and a reset is not brought back.
    await pause();
    await think(600);
    const lost = await screen();
    assert.ok(lost.halves[0].flag, `${c.name}: flag falls`);
    await page.reload();
    assert.deepEqual(await screen(), lost, `${c.name}: lost game`);
    await page.locator("#btnReset").click();
    await page.locator("#btnReset").click();
    const fresh = await screen();
    await page.reload();
    assert.deepEqual(await screen(), fresh, `${c.name}: reset`);
    assert.match(fresh.hint, /^Tap your side to start/, c.name);

    // A damaged save starts a new game instead of breaking the page.
    for (const bad of ["{", "7", '{"v":1,"active":0,"cfg":{"mode":"hourglass","stages":[]},"players":[{},{"main":null}],"undo":[]}']) {
      await page.addInitScript(v => { if (!sessionStorage.getItem(v)) { sessionStorage.setItem(v, "1"); localStorage.setItem("tk.game", v); } }, bad);
      await page.reload();
      assert.deepEqual(await screen(), fresh, `${c.name}: damaged save`);
    }
    assert.deepEqual(errors, [], c.name);
    await context.close();
    console.log(`ok  ${c.name}`);
  }
} finally {
  await browser.close();
}
