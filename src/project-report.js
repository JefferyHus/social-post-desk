import { csvCell } from "../public/report-csv.js";

export const sources = ["ga4", "gsc", "linkedin"];
const metrics = {
  ga4: ["activeUsers", "sessions", "screenPageViews", "keyEvents"],
  gsc: ["clicks", "impressions", "ctr", "position"],
  linkedin: ["impressions", "clicks", "reactions", "comments", "shares"],
};

export async function projectReport(project, days, selected, loaders) {
  const sections = await Promise.all(
    selected.map(async (source) => {
      const account = {
        ga4: project.ga4?.propertyId,
        gsc: project.gsc?.siteUrl,
        linkedin: project.organizationName,
      }[source];
      const section = {
        source,
        account,
        rows: [],
        warnings: [],
        timezone: null,
        start: null,
        end: null,
      };
      try {
        const report = await loaders[source]();
        section.warnings = report.warnings || [];
        section.timezone = source === "linkedin" ? "UTC" : report.timezone;
        section.start =
          report.from ??
          report.startDate ??
          (section.timezone ? report.daily?.[0]?.date : null);
        section.end =
          report.to ??
          report.endDate ??
          (section.timezone ? report.daily?.at(-1)?.date : null);
        section.endExclusive = source === "linkedin";
        function add(scope, dimension, values, keys) {
          for (const metric of keys)
            section.rows.push({
              scope,
              dimension,
              metric,
              value: values?.[metric] ?? null,
            });
        }
        add("Period total", "", report.totals, metrics[source]);
        for (const day of report.daily || [])
          add(
            "Daily",
            day.date,
            day,
            source === "ga4" ? ["sessions"] : metrics[source],
          );
        for (const post of report.posts || [])
          add(
            "Post lifetime",
            post.url || post.urn,
            post.metrics,
            metrics.linkedin,
          );
        section.status =
          section.warnings.length ||
          section.rows.some((row) => row.value == null)
            ? "partial"
            : "available";
      } catch (error) {
        section.status = "unavailable";
        section.warnings = [
          error.status === 429
            ? "Rate limit reached. Try again later."
            : "Check the source connection, account permissions and API quota.",
        ];
      }
      return section;
    }),
  );
  return { project: project.name, days, sections };
}

export function projectCsv(report) {
  const rows = [
    [
      "project",
      "days",
      "source",
      "account",
      "scope",
      "dimension",
      "metric",
      "value",
      "start",
      "end",
      "end_exclusive",
      "timezone",
      "status",
      "warnings",
    ],
  ];
  for (const section of report.sections) {
    for (const row of section.rows.length ? section.rows : [{}]) {
      const period = row.scope !== "Post lifetime";
      rows.push([
        report.project,
        report.days,
        section.source,
        section.account,
        row.scope,
        row.dimension,
        row.metric,
        row.value,
        period ? section.start : null,
        period ? section.end : null,
        period ? section.endExclusive : null,
        period ? section.timezone : null,
        section.status,
        section.warnings.join("\n"),
      ]);
    }
  }
  return (
    "\uFEFF" +
    rows.map((row) => row.map(csvCell).join(",")).join("\r\n") +
    "\r\n"
  );
}
