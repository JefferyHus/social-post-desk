import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "../src/store.js";
import { createApp } from "../src/server.js";
import { loadConfig } from "../src/config.js";
import { nextRun, publishTime } from "../src/schedule-time.js";
import { projectReport, projectCsv } from "../src/project-report.js";
import { createAds } from "../src/google-ads.js";

const instant = Date.parse("2027-01-04T08:59:00Z");
const config = loadConfig({
  SOCIAL_DESK_PASSWORD: "fictional test password",
  SOCIAL_DESK_ENCRYPTION_KEY: "87".repeat(32),
});
function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), "desk-queue-"));
  const opts = { filename: join(directory, "db"), key: config.key };
  const store = openStore(opts);
  const p = store.createProject({ name: "Studio", organizationId: "10001" });
  store.connect(p.id, {
    id: "10001",
    name: "Example Page",
    expiresAt: new Date(instant + 86400000).toISOString(),
    accessToken: "fictional",
  });
  const draft = store.createDraft(p.id, { body: "Confirmed text" });
  const input = {
    revision: draft.revision,
    time: "2027-01-04T09:00+00:00",
    zone: "UTC",
    pageId: "10001",
  };
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return { opts, store, p, draft, input };
}
test("calendar distinguishes both sides of DST folds and rejects missing local times", () => {
  const a = publishTime("2027-11-07T01:30-04:00", "America/New_York", instant);
  const b = publishTime("2027-11-07T01:30-05:00", "America/New_York", instant);
  assert.equal(b - a, 3600000);
  assert.throws(() =>
    publishTime("2027-03-14T02:30-05:00", "America/New_York", instant),
  );
  assert.equal(
    new Date(
      nextRun("weekly", "America/New_York", Date.parse("2027-03-12T00:00Z")),
    ).toISOString(),
    "2027-03-15T13:00:00.000Z",
  );
});
test("scheduled revision survives restart, concurrent workers deliver once and record Activity", async (t) => {
  const { store, p, draft, input, opts } = fixture(t);
  store.schedulePost(p.id, draft.id, input, instant);
  assert.throws(() => store.claimPublish(p.id, draft.id, draft.revision));
  assert.throws(() => store.updateDraft(p.id, draft.id, 1, { body: "Other" }));
  store.close();
  const a = openStore(opts),
    b = openStore(opts);
  t.after(() => {
    a.close();
    b.close();
  });
  let calls = 0;
  const linkedin = {
    async publish(token, page, post) {
      calls++;
      assert.equal(page, "10001");
      assert.equal(post.body, draft.body);
      return { url: "https://www.linkedin.com/feed/update/urn:li:share:10/" };
    },
  };
  await Promise.all(
    [a, b].map((s) =>
      createApp({
        config,
        store: s,
        linkedin,
        now: () => instant + 60000,
      }).runDue(),
    ),
  );
  assert.equal(calls, 1);
  assert.equal(b.calendar(p.id)[0].status, "published");
  assert.match(b.getDraft(p.id, draft.id).postUrl, /share:10/);
});
test("queue handles cancellation, missed windows, and uncertain delivery without retry", async (t) => {
  const { store, p, draft, input } = fixture(t);
  t.after(() => store.close());
  const { id } = store.schedulePost(p.id, draft.id, input, instant);
  store.movePost(
    p.id,
    id,
    { ...input, time: "2027-01-05T10:00+00:00" },
    instant,
  );
  store.cancelPost(p.id, id);
  store.schedulePost(p.id, draft.id, input, instant);
  assert.equal(store.claimPost(instant + 17 * 60000), null);
  assert.ok(store.calendar(p.id).some((j) => j.status === "missed"));
  store.schedulePost(p.id, draft.id, input, instant);
  let count = 0;
  const app = createApp({
    config,
    store,
    linkedin: {
      async publish() {
        count++;
        throw Error("timeout");
      },
    },
    now: () => instant + 60000,
  });
  await app.runDue();
  await app.runDue();
  assert.equal(count, 1);
  assert.equal(store.getDraft(p.id, draft.id).status, "needs_review");
});
test("report schedules advance once per slot, isolate exports and retain the last 20 across failures", (t) => {
  const { store, p, opts } = fixture(t),
    other = store.createProject({ name: "Other" });
  const { id } = store.createSchedule(
    p.id,
    { cadence: "daily", days: 7, zone: "UTC", sources: ["ga4"] },
    instant,
  );
  store.close();
  const a = openStore(opts),
    b = openStore(opts);
  t.after(() => {
    a.close();
    b.close();
  });
  let due = instant + 60000;
  for (let i = 0; i < 21; i++) {
    const item = a.claimReport(due);
    assert.ok(item);
    assert.equal(b.claimReport(due), null);
    b.finishReport(item, {
      csv: "fictional",
      sections: [{ source: "ga4", status: "available" }],
    });
    due += 86400000;
  }
  const history = a.history(p.id);
  assert.equal(history.length, 20);
  a.finishReport(b.claimReport(due), {
    sections: [{ source: "ga4", status: "unavailable" }],
  });
  assert.deepEqual(a.history(p.id), history);
  assert.deepEqual(a.history(other.id), []);
  assert.throws(() => a.snapshot(other.id, history[0].id));
  a.pauseSchedule(p.id, id, true, due);
  assert.equal(a.claimReport(due + 86400000), null);
  a.removeSchedule(p.id, id);
  assert.deepEqual(a.schedules(p.id), []);
});
test("combined report keeps source calendars, lifetime scope, rate limits, missing values and real zeroes", async () => {
  const report = await projectReport(
    { name: "=Studio", organizationName: "Page" },
    7,
    ["ga4", "gsc", "linkedin"],
    {
      ga4: () => ({
        timezone: "Asia/Tokyo",
        daily: [{ date: "2026-12-01", sessions: 0 }],
        totals: { sessions: 0 },
      }),
      gsc: () => {
        throw Object.assign(Error(), { status: 429 });
      },
      linkedin: () => ({
        from: "2026-11-24",
        to: "2026-12-01",
        totals: {},
        posts: [{ urn: "example", metrics: { clicks: 3 } }],
      }),
    },
  );
  assert.equal(report.sections[1].status, "unavailable");
  assert.match(report.sections[1].warnings[0], /Rate limit/);
  const csv = projectCsv(report);
  assert.match(csv, /"'=Studio"/);
  assert.match(csv, /"sessions","0"/);
  assert.match(csv, /"Post lifetime","example","clicks","3","","","",""/);
});
test("Ads verifies explicit customers, paginates, converts micros and exports missing data", async () => {
  assert.equal(createAds({}), null);
  const env = {
    GOOGLE_ADS_CLIENT_ID: "fake",
    GOOGLE_ADS_CLIENT_SECRET: "test",
    GOOGLE_ADS_REFRESH_TOKEN: "synthetic",
  };
  const pages = [];
  const provider = createAds(env, async (url, init) => {
    if (url.includes("oauth2."))
      return Response.json({ access_token: "synthetic" });
    const { query, pageToken } = JSON.parse(init.body);
    if (query.includes("FROM customer"))
      return Response.json({
        results: [
          {
            customer: {
              id: "1234567890",
              timeZone: "Europe/Paris",
              currencyCode: "EUR",
            },
          },
        ],
      });
    pages.push(pageToken);
    return Response.json({
      results: [
        {
          campaign: { name: "=Test" },
          metrics: {
            costMicros: "1234567",
            conversions: 0.25,
            averageCpc: 50000,
            clicks: "0",
          },
        },
      ],
      nextPageToken: pageToken ? undefined : "next",
    });
  });
  await assert.rejects(provider.verify("0000000000"));
  const result = await provider.report(
    "1234567890",
    "2026-01-01",
    "2026-01-12",
  );
  assert.deepEqual(pages, [undefined, "next"]);
  assert.deepEqual(result.rows[0].slice(2), [
    1.234567,
    null,
    0,
    null,
    0.05,
    0.25,
  ]);
  assert.match(result.csv, /"EUR","Europe\/Paris"/);
  assert.match(result.csv, /"'=Test"/);
  for (const status of [401, 403, 429])
    await assert.rejects(
      createAds(env, async () => new Response("", { status })).verify(
        "1234567890",
      ),
      status === 429 ? /quota/ : /denied/,
    );
});
