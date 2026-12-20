import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import { once } from "node:events";
import assert from "node:assert/strict";

// End-to-end check of the whole local platform with three isolated browsers:
// ride lifecycle, GPS, pairwise distances, alerts, demo scenarios and layout width.
const server = spawn(process.execPath, ["dist/local.cjs"], {
  cwd: process.env.FOG_SITE || process.cwd(),
  env: {
    ...process.env,
    FOG_DB: ":memory:",
    PORT: "0",
    FOG_CERT: "",
    FOG_KEY: "",
    GOOGLE_MAPS_API_KEY: "",
  },
  stdio: ["ignore", "pipe", "inherit"],
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let browser;
try {
  const [line] = await once(server.stdout, "data", {
    signal: AbortSignal.timeout(10000),
  });
  const url = String(line).match(/http:\/\/127\.0\.0\.1:\d+/)[0];
  const health = await fetch(url + "/api/health");
  assert.equal((await health.json()).status, "UP");
  browser = await chromium.launch(
    process.env.CHROMIUM_PATH
      ? { executablePath: process.env.CHROMIUM_PATH }
      : { channel: "chrome" },
  );
  const errors = [];
  const fix = (latitude) => ({ latitude, longitude: 76.64, accuracy: 6 });
  const ctxs = [];
  for (let i = 0; i < 3; i++) {
    const ctx = await browser.newContext({
      permissions: ["geolocation"],
      geolocation: fix([12.31, 12.311, 12.312][i]),
      viewport: [
        { width: 1366, height: 820 },
        { width: 390, height: 844 },
        { width: 360, height: 780 },
      ][i],
    });
    await ctx.route(/tile\.openstreetmap\.org/, (r) => r.abort());
    ctxs.push(ctx);
  }
  const pages = [];
  for (const ctx of ctxs) {
    const p = await ctx.newPage();
    p.setDefaultTimeout(15000);
    p.on("dialog", (d) => d.accept());
    p.on("pageerror", (e) => {
      errors.push(String(e));
      console.error(e.message);
    });
    pages.push(p);
  }
  const [owner, ravi, surya] = pages;
  const all = async (fn) => Promise.all(pages.map((p) => fn(p)));
  const button = (p, name, exact = true) =>
    p.getByRole("button", { name, exact });
  const visible = (p, text, exact = true) =>
    p.getByText(text, { exact }).first().waitFor();
  async function until(fn, what, timeout = 15000) {
    const end = Date.now() + timeout;
    for (;;) {
      const v = await fn();
      if (v) return v;
      if (Date.now() > end) throw new Error("Timed out waiting for " + what);
      await sleep(100);
    }
  }
  async function checkWidths(page) {
    const initial = page.viewportSize();
    for (const width of [320, 360, 390, 480, 768, 1366]) {
      await page.setViewportSize({ width, height: 820 });
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        `Horizontal overflow at ${width}px`,
      );
    }
    await page.setViewportSize(initial);
  }
  const pins = (p, n) =>
    p.waitForFunction((c) => document.querySelectorAll(".pin").length === c, n);
  const tags = (p, n) =>
    p.waitForFunction((c) => document.querySelectorAll(".pair-tag").length === c, n);

  // Home and ride creation.
  await owner.goto(url);
  await checkWidths(owner);
  const created = owner.waitForResponse(
    (r) => r.url().endsWith("/api/v1/trips") && r.request().method() === "POST",
  );
  await owner.getByLabel("Ride name").fill("Morning ride");
  await owner.getByLabel("Your name").fill("Nikhil");
  await button(owner, "Create ride and get link").click();
  const { tripId, token, inviteCode } = await (await created).json();
  const link = `${url}/join/${inviteCode}`;
  await owner.getByRole("heading", { name: "Invite your group" }).waitFor();
  const snap = async () =>
    (
      await fetch(`${url}/api/v1/trips/${tripId}`, {
        headers: { authorization: `Bearer ${token}` },
      })
    ).json();

  // Two riders join through the invite link.
  for (const [p, name] of [
    [ravi, "Ravi"],
    [surya, "Surya"],
  ]) {
    await p.goto(link);
    await p.getByLabel("Your name, as the group knows you").fill(name);
    await button(p, "Join ride").click();
    await p.getByRole("heading", { name: "Invite your group" }).waitFor();
  }
  await all((p) =>
    p.waitForFunction(() => document.querySelectorAll(".members li").length === 3),
  );
  assert.equal(await button(surya, "Start ride").count(), 0);
  await surya
    .getByText("Waiting for the organizer to start the ride", { exact: false })
    .waitFor();
  await button(ravi, "I'm ready", false).click();
  await owner.getByText(/1 of 3 ready/).waitFor();
  await button(owner, "Start ride", false).click();

  // Every rider starts sharing from the start gate.
  for (const p of pages)
    await button(p, "Start").click();
  await all((p) => pins(p, 3));
  await all((p) => tags(p, 3));
  console.log("Three browsers joined, started and showed all markers and rider pairs.");

  // Backend intel matches the UI: GPS accuracy and pairwise distances.
  const s1 = await until(async () => {
    const s = await snap();
    const shared = s.riders.filter((r) => r.fix);
    return shared.length === 3 && s.intel?.pairs?.length === 3 ? s : null;
  }, "three shared fixes and three rider pairs");
  assert.equal(s1.intel.riders.length, 3);
  const nikhil = s1.riders.find((r) => r.name === "Nikhil");
  const raviState = s1.riders.find((r) => r.name === "Ravi");
  const ownPair = s1.intel.pairs.find(
    (x) => [x.from, x.to].includes(nikhil.participantId) && [x.from, x.to].includes(raviState.participantId),
  );
  assert.ok(ownPair && ownPair.metres > 100 && ownPair.metres < 125, "pair distance is about 111 m");
  const tagsText = await owner.locator(".pair-tag").allTextContents();
  assert.ok(tagsText.some((t) => /^1[01]\d m$/.test(t)), "map shows a pair label near 111 m");
  await all((p) => p.waitForFunction(() => document.querySelectorAll(".gps-acc").length === 3));
  await all((p) => p.getByText("GPS ±6 m", { exact: true }).first().waitFor());
  await all((p) =>
    p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  console.log("Pairwise distance lines, labels and GPS accuracy are shown from backend intel.");

  // A new GPS fix updates the backend and the map labels.
  const beforeTags = await owner.locator(".pair-tag").allTextContents();
  await sleep(1200);
  await ravi.context().setGeolocation(fix(12.3113));
  await until(async () => {
    const s = await snap();
    const r = s.riders.find((x) => x.name === "Ravi");
    return r.fix && Math.abs(r.fix.latitude - 12.3113) < 1e-6;
  }, "Ravi's new GPS fix");
  await until(async () => {
    const now = await owner.locator(".pair-tag").allTextContents();
    return now.join() !== beforeTags.join();
  }, "map distance labels to change");

  // Planned fuel stop and resume.
  await button(ravi, "Fuel").click();
  await all((p) => p.locator(".convoy").getByText("Fuel stop").waitFor());
  await button(ravi, "Resume").click();
  await all((p) =>
    p.locator(".convoy").getByText("Fuel stop").waitFor({ state: "detached" }),
  );
  console.log("GPS update, fuel stop and resume propagated.");

  // Organizer picks a fuel stop on the map; every rider sees the pin.
  await button(owner, "Fuel stop").click();
  await owner.getByText("Tap the map to place the fuel stop").waitFor();
  const mapBox = await owner.locator(".map").boundingBox();
  await owner.mouse.click(mapBox.x + mapBox.width / 2, mapBox.y + mapBox.height / 2);
  await until(async () => (await snap()).stops?.length === 1, "organizer fuel stop");
  await all((p) => p.locator(".stop-pin", { hasText: "Fuel stop" }).waitFor());
  await button(owner, "Ride menu").click();
  await button(owner, "Remove Fuel stop").click();
  await all((p) =>
    p.locator(".stop-pin").waitFor({ state: "detached" }),
  );
  await button(owner, "Ride menu").click();
  console.log("Organizer placed and removed a fuel stop on the map for the group.");

  // Press and hold Help, then cancel it.
  const hold = ravi.locator("button.hold.help");
  const box = await hold.boundingBox();
  await ravi.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await ravi.mouse.down();
  await sleep(1800);
  await ravi.mouse.up();
  await Promise.all([
    visible(owner, "Ravi needs help."),
    visible(surya, "Ravi needs help."),
  ]);
  await button(ravi, "Cancel help").waitFor();
  assert.equal(await button(owner, "Cancel help").count(), 0);
  await button(ravi, "Cancel help").click();
  await Promise.all([
    visible(owner, "Ravi says they're OK."),
    visible(surya, "Ravi says they're OK."),
  ]);
  console.log("Help hold and rider check-in propagated.");

  // Reload, stop sharing, resume, leave.
  await surya.reload();
  await button(surya, "Start").click();
  await all((p) => pins(p, 3));
  await button(surya, "Ride menu").click();
  await button(surya, "Stop sharing my location").click();
  await Promise.all([pins(owner, 2), pins(ravi, 2)]);
  await button(surya, "Start").waitFor();
  await button(surya, "Start").click();
  await all((p) => pins(p, 3));
  await button(surya, "Ride menu").click();
  await button(surya, "Leave ride").click();
  await visible(surya, "You left this ride.");
  await all((p) => (p === surya ? Promise.resolve() : pins(p, 2)));
  const s2 = await snap();
  assert.deepEqual(
    s2.riders.map((r) => r.name).sort(),
    ["Nikhil", "Ravi"],
  );

  // Organizer ends the ride for everyone; invite closes.
  await button(owner, "Ride menu").click();
  await button(owner, "End ride for everyone").click();
  await visible(owner, "Ride ended");
  await visible(ravi, "Ride ended");
  assert.equal(
    (await fetch(`${url}/api/v1/invitations/${inviteCode}`)).status,
    404,
  );
  console.log("Reload, withdrawal, leave, end and invite revocation passed.");

  // Demo ride: all scenarios on the new UI.
  await button(surya, "Go to FogSaathi").click();
  await surya.getByRole("button", { name: /Watch a demo ride/ }).click();
  await button(surya, "Start").click();
  await pins(surya, 3);
  await tags(surya, 3);
  await checkWidths(surya);
  const scenes = [
    ["Ravi stops", "Ravi has stopped. Checking if they are OK."],
    ["Ravi taps I'm OK", "Ravi says they're OK."],
    ["Ravi loses signal", "Lost contact with Ravi."],
    ["Ravi falls behind", "Ravi is falling behind."],
    ["Ravi in traffic", "Ravi is stuck in traffic."],
    ["Possible crash", "Ravi may have had a crash. Check on them."],
    ["Possible skid", "Ravi's vehicle may have skidded."],
    ["Ravi asks for help", "Ravi needs help."],
    ["Ravi leaves route", "Ravi has left the route."],
    ["Everyone offline", "Lost contact with the whole group."],
  ];
  for (const [name, text] of scenes) {
    await button(surya, name).click();
    await visible(surya, text);
  }
  // The simulated outage also makes the demo rider's own phone ask "Are you OK?".
  await surya.locator(".ok-btn").waitFor();
  await surya.locator(".ok-btn").click();
  await button(surya, "Group break").click();
  await visible(surya, "Group is on a break");
  await surya.getByText("On a break").first().waitFor();
  await button(surya, "All moving").click();
  await visible(surya, "All 3 bikes together");
  await surya.locator(".stats.four").getByText("Distance left").waitFor();
  const left = await surya
    .locator(".stats.four div", { hasText: "Distance left" })
    .locator("b")
    .textContent();
  assert.match(left, /\d/, "demo shows distance left to destination");
  await surya.locator(".stats.four").getByText("Bikes").waitFor();
  assert.deepEqual(errors, []);
  console.log("All demo scenarios passed with no uncaught browser errors.");
} finally {
  await browser?.close();
  server.kill();
}
