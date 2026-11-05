/**
 *   node --no-warnings src/app/lib/labStatus.test.mjs
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildLabTiles, findMultiPcAccounts, summarizeLab, stationConnectivity, STATION_ONLINE_MS } from "./labStatus.ts";

let passed = 0;
let failed = 0;
function test(name, fn) {
  try {
    fn();
    console.log(`  PASS  ${name}`);
    passed += 1;
  } catch (err) {
    console.log(`  FAIL  ${name}`);
    console.log(`        ${err.message}`);
    failed += 1;
  }
}

const NOW = 1_760_000_000_000;
const st = (hostname, comlabId, label, over = {}) => ({
  hostname, comlabId, workstationLabel: label, assignedAt: 1, lastSeenAt: NOW - 30_000, ...over,
});
const build = (over = {}) =>
  buildLabTiles({
    stations: [],
    comlabId: "08",
    openSessions: new Map(),
    liveEmails: new Set(),
    risk: {},
    now: NOW,
    ...over,
  });

console.log("labStatus");

test("a lab with no assigned stations has no tiles (nothing is invented)", () => {
  assert.deepEqual(build(), []);
  assert.deepEqual(build({ stations: [st("A", "08", "PC-01", { assignedAt: 0 })] }), [], "unassigned machines are not lab PCs");
});

test("only the selected lab's assigned stations appear, in label order", () => {
  const tiles = build({ stations: [st("C", "08", "PC-10"), st("A", "08", "PC-02"), st("B", "09", "PC-01")] });
  assert.deepEqual(tiles.map((t) => t.id), ["PC-02", "PC-10"]);
});

test("a powered-on PC with nobody signed in is idle; one that stopped reporting is offline", () => {
  const tiles = build({
    stations: [st("A", "08", "PC-01"), st("B", "08", "PC-02", { lastSeenAt: NOW - STATION_ONLINE_MS - 1 })],
  });
  assert.deepEqual(tiles.map((t) => t.status), ["idle", "offline"]);
});

test("a signed-in student whose machine is reporting makes the PC active", () => {
  const [t] = build({
    stations: [st("A", "08", "PC-05")],
    openSessions: new Map([["a@x.ph", "PC-05"]]),
    liveEmails: new Set(["A@X.PH"]),
  });
  assert.equal(t.status, "active");
  assert.equal(t.student, "a@x.ph");
});

test("a checked-in student with no recent heartbeat is idle, not active", () => {
  const [t] = build({ stations: [st("A", "08", "PC-05")], openSessions: new Map([["a@x.ph", "pc-05"]]) });
  assert.equal(t.status, "idle");
  assert.equal(t.student, "a@x.ph", "PC labels match case-insensitively");
});

test("a malicious model band raises an alert; suspicious and benign do not", () => {
  const mk = (band) =>
    build({
      stations: [st("A", "08", "PC-05")],
      openSessions: new Map([["a@x.ph", "PC-05"]]),
      liveEmails: new Set(["a@x.ph"]),
      risk: { "A@x.ph": { band, probability: 0.9 } },
    })[0];
  assert.equal(mk("malicious").status, "alert");
  assert.equal(mk("malicious").probability, 0.9);
  assert.equal(mk("suspicious").status, "active");
  assert.equal(mk("benign").status, "active");
});

test("a recent policy violation raises an alert without inventing a model band", () => {
  const [t] = build({
    stations: [st("A", "08", "PC-05")],
    openSessions: new Map([["a@x.ph", "PC-05"]]),
    liveEmails: new Set(["a@x.ph"]),
    flaggedEmails: new Set(["A@X.PH"]),
  });
  assert.equal(t.status, "alert");
  assert.equal(t.band, null);
  assert.equal(t.probability, null);
});

test("two check-ins on one PC prefer the student whose machine is reporting", () => {
  const [t] = build({
    stations: [st("A", "08", "PC-05")],
    openSessions: new Map([["stale@x.ph", "PC-05"], ["current@x.ph", "PC-05"]]),
    liveEmails: new Set(["current@x.ph"]),
  });
  assert.equal(t.student, "current@x.ph");
});

test("summary counts occupancy, alerts and students not on any assigned PC", () => {
  const stations = [st("A", "08", "PC-01"), st("B", "08", "PC-02"), st("C", "08", "PC-03", { lastSeenAt: 0 })];
  const openSessions = new Map([["a@x.ph", "PC-01"], ["b@x.ph", "PC-02"], ["lost@x.ph", "PC-77"]]);
  const tiles = buildLabTiles({
    stations, comlabId: "08", openSessions,
    liveEmails: new Set(["a@x.ph", "b@x.ph"]),
    risk: { "b@x.ph": { band: "malicious", probability: 0.8 } },
    now: NOW,
  });
  assert.deepEqual(summarizeLab(tiles, openSessions), { capacity: 3, occupied: 2, online: 2, alerts: 1, unplaced: 1 });
});

// Regression (pilot audit, issue C): assigning stamped last_seen_at, so a switched-off PC looked online.
test("an assignment the PC has not confirmed is pending sync, not online", () => {
  const assignedAt = NOW - 10_000;
  // The deployed Lambda writes last_seen_at equal to assigned_at when an admin assigns.
  assert.equal(stationConnectivity({ assignedAt, lastSeenAt: assignedAt }, NOW), "pending_sync");
  // A Lambda that no longer stamps it leaves the older heartbeat in place.
  assert.equal(stationConnectivity({ assignedAt, lastSeenAt: NOW - 60_000 }, NOW), "pending_sync");
});

test("a heartbeat after the assignment confirms it; online and offline follow the 5-minute window", () => {
  assert.equal(stationConnectivity({ assignedAt: NOW - 200_000, lastSeenAt: NOW - 30_000 }, NOW), "online");
  assert.equal(stationConnectivity({ assignedAt: NOW - STATION_ONLINE_MS * 3, lastSeenAt: NOW - STATION_ONLINE_MS - 1 }, NOW), "offline");
});

test("an unassigned machine is never pending; its heartbeat alone decides online or offline", () => {
  assert.equal(stationConnectivity({ assignedAt: 0, lastSeenAt: NOW - 1_000 }, NOW), "online");
  assert.equal(stationConnectivity({ assignedAt: 0, lastSeenAt: NOW - STATION_ONLINE_MS }, NOW), "offline");
});

test("source: the STATIONS Last Seen column does not show the time an assignment stamped", () => {
  const panel = readFileSync(new URL("../components/AdminStationsPanel.tsx", import.meta.url), "utf8");
  assert.match(panel, /conn === "pending_sync" \? "not confirmed" : ago\(s\.lastSeenAt, now\)/);
});

test("the monitoring grid does not show a just-assigned, never-confirmed PC as powered on", () => {
  const [t] = build({ stations: [st("A", "08", "PC-01", { assignedAt: NOW - 5_000, lastSeenAt: NOW - 5_000 })] });
  assert.equal(t.status, "offline");
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);

// A proposed block is reported only as far as it has really got.
{
  const { blockProposalState } = await import("./labStatus.ts");
  const req = (status) => ({ status, action: { payload: { domain: "harmless-test.example" } } });
  const pcs = [{ assignedAt: 1, policyCurrent: true }, { assignedAt: 1, policyCurrent: false }, { assignedAt: 0, policyCurrent: true }];
  assert.equal(blockProposalState(req("pending"), [], pcs), "Awaiting approval");
  assert.equal(blockProposalState(req("rejected"), [], pcs), "Rejected");
  assert.match(blockProposalState(req("approved"), [], pcs), /not on the blocklist/);
  assert.equal(blockProposalState(req("approved"), ["harmless-test.example"], pcs), "Saved to the cloud; received by 1 of 2 assigned PCs");
}
