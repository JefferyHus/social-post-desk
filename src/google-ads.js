import { StoreError } from "./store.js";
import { csvCell } from "../public/report-csv.js";

export function createAds(env, fetchImpl = fetch) {
  const auth = [
    env.GOOGLE_ADS_CLIENT_ID,
    env.GOOGLE_ADS_CLIENT_SECRET,
    env.GOOGLE_ADS_REFRESH_TOKEN,
  ];
  if (!auth.some(Boolean)) return null;
  if (!auth.every(Boolean))
    throw new Error("Set all three Google Ads OAuth credentials.");
  const manager = env.GOOGLE_ADS_MANAGER_ID;
  if (manager && !/^\d{10}$/.test(manager))
    throw new Error("Use ten digits for the Ads manager ID.");
  async function request(url, options) {
    try {
      const response = await fetchImpl(url, {
        ...options,
        redirect: "error",
        signal: AbortSignal.timeout(15000),
      });
      if (response.status === 429)
        throw new StoreError(429, "Google Ads quota reached. Retry later.");
      if (!response.ok)
        throw new StoreError(
          502,
          "Google Ads denied the request. Check customer access, OAuth and Cloud project approval.",
        );
      return await response.json();
    } catch (e) {
      if (e instanceof StoreError) throw e;
      throw new StoreError(502, "Google Ads is unavailable. Retry later.");
    }
  }
  async function search(customer) {
    if (typeof customer !== "string" || !/^\d{10}$/.test(customer))
      throw new StoreError(400, "Use a ten-digit customer ID.");
    const token = await request("https://oauth2.googleapis.com/token", {
      method: "POST",
      body: new URLSearchParams({
        client_id: auth[0],
        client_secret: auth[1],
        refresh_token: auth[2],
        grant_type: "refresh_token",
      }),
    });
    if (!token.access_token)
      throw new StoreError(502, "Renew Google Ads authorization.");
    const headers = {
      authorization: "Bearer " + token.access_token,
      "content-type": "application/json",
    };
    if (manager) headers["login-customer-id"] = manager;
    return (query, pageToken) =>
      request(
        "https://googleads.googleapis.com/v26/customers/" +
          customer +
          "/googleAds:search",
        { method: "POST", headers, body: JSON.stringify({ query, pageToken }) },
      );
  }
  async function account(customer, run) {
    const data = await run(
      "SELECT customer.id, customer.currency_code, customer.time_zone, customer.manager FROM customer LIMIT 1",
    );
    const item = data.results?.[0]?.customer;
    if (
      String(item?.id) !== customer ||
      item.manager ||
      !item.currencyCode ||
      !item.timeZone
    )
      throw new StoreError(
        409,
        "Choose an accessible individual Ads customer.",
      );
    return { customer, currency: item.currencyCode, timezone: item.timeZone };
  }
  return {
    async verify(customer) {
      return account(customer, await search(customer));
    },
    async report(customer, start, end) {
      function valid(date) {
        return (
          typeof date === "string" &&
          /^\d{4}-\d\d-\d\d$/.test(date) &&
          Number.isFinite(Date.parse(date)) &&
          new Date(date).toISOString().slice(0, 10) === date
        );
      }
      if (
        !valid(start) ||
        !valid(end) ||
        start > end ||
        Date.parse(end) - Date.parse(start) >= 366 * 86400000
      )
        throw new StoreError(400, "Choose a date range of up to 366 days.");
      const run = await search(customer),
        meta = await account(customer, run);
      const query =
        "SELECT campaign.id, campaign.name, metrics.cost_micros, metrics.impressions, metrics.clicks, metrics.ctr, metrics.average_cpc, metrics.conversions FROM campaign WHERE segments.date BETWEEN '" +
        start +
        "' AND '" +
        end +
        "' ORDER BY campaign.id";
      const rows = [],
        warnings = [],
        seen = new Set();
      let page;
      do {
        const data = await run(query, page);
        if (data.results != null && !Array.isArray(data.results))
          throw new StoreError(
            502,
            "Google Ads returned an incomplete report.",
          );
        for (const item of data.results || []) {
          const metric = (key, scale = 1) => {
            const raw = item.metrics?.[key];
            if (
              (typeof raw !== "string" && typeof raw !== "number") ||
              raw === "" ||
              !Number.isFinite(Number(raw))
            )
              return null;
            return Number(raw) / scale;
          };
          rows.push([
            item.campaign?.id,
            item.campaign?.name,
            metric("costMicros", 1e6),
            metric("impressions"),
            metric("clicks"),
            metric("ctr"),
            metric("averageCpc", 1e6),
            metric("conversions"),
          ]);
        }
        page = data.nextPageToken;
        if (
          page &&
          (seen.has(page) || rows.length >= 50000 || seen.size >= 10)
        ) {
          warnings.push("Additional campaign rows were omitted.");
          break;
        }
        seen.add(page);
      } while (page);
      if (rows.some((row) => row.some((v) => v == null)))
        warnings.push("Google omitted some campaign metrics.");
      const headers = [
        "Campaign ID",
        "Campaign",
        "Spend",
        "Impressions",
        "Clicks",
        "CTR (ratio)",
        "Average CPC",
        "Conversions",
      ];
      const csvRows = [
        [
          "Customer",
          "Currency",
          "Timezone",
          "Start",
          "End",
          "Warnings",
          ...headers,
        ],
        ...(rows.length ? rows : [[]]).map((r) => [
          customer,
          meta.currency,
          meta.timezone,
          start,
          end,
          warnings.join(" "),
          ...r,
        ]),
      ];
      return {
        ...meta,
        start,
        end,
        headers,
        rows,
        warnings,
        csv:
          "\uFEFF" +
          csvRows.map((r) => r.map(csvCell).join(",")).join("\r\n") +
          "\r\n",
      };
    },
  };
}
