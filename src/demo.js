import { createAds } from "./google-ads.js";
import { resolveDates, validateSpec } from "./ga4-builder.js";
import { randomBytes } from "node:crypto";
import { loadConfig } from "./config.js";
import { LinkedInError } from "./linkedin.js";
import { createApp } from "./server.js";
import { openStore } from "./store.js";

const password = "social-desk-demo";
const config = {
  ...loadConfig({
    SOCIAL_DESK_PASSWORD: password,
    SOCIAL_DESK_ENCRYPTION_KEY: randomBytes(32).toString("hex"),
    APP_ORIGIN: "http://127.0.0.1:3010",
    MCP_REPORT_PORT: process.env.SOCIAL_DESK_DEMO_MCP_REPORT_PORT || "",
  }),
  demo: true,
};
const store = openStore({ filename: ":memory:", key: config.key });
const projects = [
  ["Example Studio", "10001"],
  ["Example Workshop", "10002"],
];

for (const [name, organizationId] of projects) {
  const project = store.createProject({ name, organizationId });
  store.connect(project.id, {
    id: organizationId,
    name,
    pageUrl: "https://example.com/company/",
    accessToken: "synthetic-demo-token",
    expiresAt: new Date(Date.now() + 24 * 60 * 60_000).toISOString(),
  });
}

const exampleStudio = store.listProjects()[0];
store.createDraft(exampleStudio.id, {
  body: "We made a checklist to help teams prepare their first community workshop. What would you add to it?",
  linkUrl: "https://example.com/workshop-checklist/",
  linkTitle: "Community workshop checklist",
});

const totals = { impressions: 2170, clicks: 114, reactions: 29, comments: 5, shares: 8 };
const posts = new Map([
  [
    "10001",
    [
      {
        urn: "urn:li:share:1",
        url: "https://example.com/posts/1/",
        body: "A few things we learned while planning our first community workshop.",
        linkUrl: null,
        publishedAt: new Date(Date.now() - 2 * 86_400_000).toISOString(),
        metrics: { impressions: 608, clicks: 36, reactions: 12, comments: 2, shares: 3 },
      },
    ],
  ],
]);
let publicationCount = 1;

function demoUnavailable() {
  throw new LinkedInError("Demo connections are simulated", { status: 403 });
}

const provider = {
  authorizeUrl: demoUnavailable,
  exchangeCode: demoUnavailable,
  verifyOrganization: demoUnavailable,
  async aggregateReport(token, organizationId, days) {
    const { from, to, totals, warnings } = await provider.report(token, organizationId, days);
    return { from, to, totals, warnings };
  },
  async listPosts(_token, organizationId) {
    return posts.get(organizationId) ?? [];
  },
  async publish(_token, organizationId, draft) {
    const id = ++publicationCount;
    const post = {
      urn: `urn:li:share:${id}`,
      url: `https://example.com/posts/${id}/`,
      body: draft.body,
      linkUrl: draft.linkUrl,
      publishedAt: new Date().toISOString(),
      metrics: { impressions: 0, clicks: 0, reactions: 0, comments: 0, shares: 0 },
    };
    posts.set(organizationId, [post, ...(posts.get(organizationId) ?? [])]);
    return post;
  },
  async report(token, organizationId, days) {
    const date = new Date();
    const end = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
    const scale = days / 28;
    return {
      from: new Date(end - days * 86_400_000).toISOString(),
      to: new Date(end).toISOString(),
      totals: Object.fromEntries(
        Object.entries(totals).map(([key, value]) => [
          key, Math.round(value * scale / (organizationId === "10001" ? 1 : 3)),
        ]),
      ),
      posts: await provider.listPosts(token, organizationId),
      warnings: [],
    };
  },
};

const demoPropertyId = "4242001";
const demoGoogleTokens = {
  accessToken: "fictional-ga4-access",
  refreshToken: "fictional-ga4-refresh",
};
const demoGoogleExpiry = () => new Date(Date.now() + 60 * 60_000).toISOString();
store.setGa4Connection(exampleStudio.id, {
  propertyId: demoPropertyId,
  refreshToken: demoGoogleTokens.refreshToken,
});

const ga4 = {
  authorizeUrl({ state }) {
    const url = new URL("/oauth/google/callback", config.origin);
    url.search = new URLSearchParams({ state, code: "fictional-ga4-code" });
    return url.href;
  },
  async exchangeCode({ code }) {
    if (code !== "fictional-ga4-code") demoUnavailable();
    return { ...demoGoogleTokens, expiresAt: demoGoogleExpiry() };
  },
  async refresh(refreshToken) {
    if (refreshToken !== demoGoogleTokens.refreshToken) demoUnavailable();
    return { accessToken: demoGoogleTokens.accessToken, expiresAt: demoGoogleExpiry() };
  },
  async customReport(_accessToken, propertyId, input) {
    if (propertyId !== demoPropertyId) demoUnavailable();
    const spec = validateSpec(input), dates = resolveDates(spec, "UTC");
    const samples = { none: [null], channel: ["Organic Search", "Direct"], sourceMedium: ["example / organic", "(direct) / (none)"], campaign: ["Fictional campaign"], page: ["/", "/workshop-checklist"] };
    return { ...dates, timezone: "UTC", breakdown: spec.breakdown, metrics: spec.metrics,
      rows: samples[spec.breakdown].map((dimension, index) => ({ dimension, metrics: Object.fromEntries(spec.metrics.map((key, i) => [key, 120 - index * 35 + i * 10])) })),
      warnings: ["Fictional demo data. No Google request was made."] };
  },
  async aggregateReport(token, propertyId, days) {
    const report = await ga4.report(token, propertyId, days);
    return { days, timezone: "UTC", startDate: report.daily[0].date, endDate: report.daily.at(-1).date, totals: report.totals, warnings: [] };
  },
  async report(_accessToken, propertyId, days) {
    if (propertyId !== demoPropertyId) demoUnavailable();
    const date = new Date();
    const end = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
    const daily = Array.from({ length: days }, (_, index) => {
      const offset = index - days;
      return {
        date: new Date(end + offset * 86_400_000).toISOString().slice(0, 10),
        sessions: 64 + ((index * 137 + (index % 4) * 19) % 103),
      };
    });
    const sessions = daily.reduce((sum, item) => sum + item.sessions, 0);
    const organic = Math.round(sessions * 0.54);
    const direct = Math.round(sessions * 0.28);
    const keyEvents = Math.round(sessions * 0.033);
    const organicEvents = Math.round(keyEvents * 0.56);
    const directEvents = Math.round(keyEvents * 0.27);
    const screenPageViews = Math.round(sessions * 1.74);
    return {
      days,
      totals: { sessions, keyEvents, screenPageViews, activeUsers: Math.round(sessions * 0.78) },
      daily,
      channels: [
        { channel: "Organic Search", sessions: organic, keyEvents: organicEvents },
        { channel: "Direct", sessions: direct, keyEvents: directEvents },
        { channel: "Organic Social", sessions: sessions - organic - direct, keyEvents: keyEvents - organicEvents - directEvents },
      ],
      pages: [
        { path: "/", screenPageViews: Math.round(screenPageViews * 0.44) },
        { path: "/workshop-checklist", screenPageViews: Math.round(screenPageViews * 0.29) },
        { path: "/resources", screenPageViews: Math.round(screenPageViews * 0.18) },
      ],
      timezone: "UTC",
      warnings: [],
    };
  },
};

const demoSite = "sc-domain:example.org";
const demoSearchToken = "fictional-search-refresh";
store.setGscConnection(exampleStudio.id, {
  siteUrl: demoSite,
  refreshToken: demoSearchToken,
});
const gsc = {
  authorizeUrl({ state }) {
    const u = new URL("/oauth/google/search-console/callback", config.origin);
    u.search = new URLSearchParams({ state, code: "fictional-search-code" });
    return u.href;
  },
  async exchangeCode({ code }) {
    if (code !== "fictional-search-code") demoUnavailable();
    return {
      accessToken: "fictional-search-access",
      refreshToken: demoSearchToken,
      expiresAt: demoGoogleExpiry(),
    };
  },
  async listSites() {
    return [
      { siteUrl: demoSite, permissionLevel: "siteOwner" },
      { siteUrl: "https://example.org/", permissionLevel: "siteFullUser" },
    ];
  },
  async refresh(token) {
    if (token !== demoSearchToken) demoUnavailable();
    return {
      accessToken: "fictional-search-access",
      expiresAt: demoGoogleExpiry(),
    };
  },
  async opportunities(_token, siteUrl, days) {
    if (siteUrl !== demoSite && siteUrl !== "https://example.org/") demoUnavailable();
    const end = new Date(); end.setUTCDate(end.getUTCDate() - 3);
    const start = new Date(end); start.setUTCDate(start.getUTCDate() - days + 1);
    return { days, siteUrl, startDate: start.toISOString().slice(0, 10), endDate: end.toISOString().slice(0, 10), rows: [
      { query: "how to plan a community workshop for beginners", page: "https://example.org/workshop", impressions: 145, clicks: 3, ctr: 3 / 145, position: 9.2 },
      { query: "how to plan a community workshop for beginners", page: "https://example.org/resources", impressions: 72, clicks: 0, ctr: 0, position: 12.4 },
    ], warnings: ["Fictional demo data; Google may omit rows."] };
  },
  async report(_token, siteUrl, days) {
    if (siteUrl !== demoSite && siteUrl !== "https://example.org/")
      demoUnavailable();
    const end = new Date();
    end.setUTCDate(end.getUTCDate() - 3);
    const start = new Date(end);
    start.setUTCDate(start.getUTCDate() - days + 1);
    const metrics = {
      clicks: 42,
      impressions: 950,
      ctr: 42 / 950,
      position: 8.3,
    };
    return {
      days,
      timezone: "America/Los_Angeles",
      startDate: start.toISOString().slice(0, 10),
      endDate: end.toISOString().slice(0, 10),
      totals: metrics,
      daily: [{ date: end.toISOString().slice(0, 10), ...metrics }],
      queries: [{ query: "example workshop", ...metrics }],
      pages: [{ page: "https://example.org/", ...metrics }],
      warnings: ["Fictional demo data; Google may omit rows."],
    };
  },
};
const demoCustomer = "4242001001";
store.setAdsCustomer(exampleStudio.id, demoCustomer);
const ads = createAds({
  GOOGLE_ADS_CLIENT_ID: "demo",
  GOOGLE_ADS_CLIENT_SECRET: "fictional",
  GOOGLE_ADS_REFRESH_TOKEN: "fictional",
}, async (url, options) => {
  if (url === "https://oauth2.googleapis.com/token") return Response.json({access_token:"fictional"});
  if (!url.includes("/customers/" + demoCustomer + "/")) return new Response(null, {status:403});
  if (JSON.parse(options.body).query.includes("FROM customer")) return Response.json({
    results:[{customer:{id:demoCustomer, currencyCode:"EUR", timeZone:"Europe/Paris"}}],
  });
  return Response.json({results:[{
    campaign:{id:"101", name:"Workshop registration"},
    metrics:{costMicros:"37250000", impressions:"1800", clicks:"50", ctr:50/1800, averageCpc:"745000", conversions:3.5},
  }]});
});
const server = createApp({ config, store, linkedin: provider, ga4, gsc, ads });
server.once("listening",server.startWorker);
if (config.mcpPort) server.createMcpListener().listen(config.mcpPort, "127.0.0.1");
server.listen(config.port, config.host, () => {
  console.log(`Synthetic demo: ${config.origin.origin} · password: ${password}`);
});
server.on("error", () => {
  console.error("The demo could not listen on 127.0.0.1:3010.");
  store.close();
  process.exitCode = 1;
});
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, async () => { await server.stopWorker(); server.close(() => store.close()); });
}
