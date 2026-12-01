const $ = (selector) => document.querySelector(selector);
const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const names = {
  ga4: "Google Analytics 4",
  gsc: "Search Console",
  linkedin: "LinkedIn",
};
const when = (time, zone) =>
  new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "long",
    timeZone: zone,
  }).format(time);
const dateInput = (daysAgo) =>
  new Date(Date.now() - daysAgo * 86400000).toISOString().slice(0, 10);

export function mountWorkspace({
  api,
  project,
  el,
  renderTable,
  setButton,
  message,
  showError,
  refreshProjects,
}) {
  let generation = 0,
    adsRequest = 0,
    report = null,
    adsReport = null;
  const endpoint = (tail, id = project()?.id) =>
    "/api/projects/" + encodeURIComponent(id) + "/" + tail;
  const options = (method, body) => ({ method, body: JSON.stringify(body) });
  $("#schedule-zone").value = localZone;
  $("#post-zone").value = localZone;
  $("#ads-start").value = dateInput(28);
  $("#ads-end").value = dateInput(1);
  function download(csv, name) {
    const a = el("a"),
      url = URL.createObjectURL(
        new Blob([csv], { type: "text/csv;charset=utf-8" }),
      );
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function showReport(data, box = $("#project-results")) {
    box.replaceChildren();
    for (const section of data.sections) {
      const card = el("section", "card ga-report");
      card.append(
        el("h2", "", names[section.source]),
        el(
          "p",
          "section-note",
          [section.account, section.status].filter(Boolean).join(" · "),
        ),
      );
      if (section.start)
        card.append(
          el(
            "p",
            "",
            section.start +
              " to " +
              section.end +
              (section.endExclusive ? " (end exclusive)" : "") +
              " · " +
              section.timezone,
          ),
        );
      for (const warning of section.warnings)
        card.append(el("p", "warning", warning));
      for (const scope of ["Period total", "Daily", "Post lifetime"]) {
        const rows = section.rows.filter((r) => r.scope === scope);
        if (!rows.length) continue;
        const group = el(scope === "Period total" ? "div" : "details");
        if (scope !== "Period total")
          group.append(
            el(
              "summary",
              "",
              scope === "Daily" ? "Daily trend" : "Lifetime post metrics",
            ),
          );
        const table = el("div", "ga-table-wrap");
        const byDimension = new Map(),
          keys = [...new Set(rows.map((r) => r.metric))];
        for (const row of rows) {
          if (!byDimension.has(row.dimension))
            byDimension.set(row.dimension, {});
          byDimension.get(row.dimension)[row.metric] = row.value;
        }
        const labels = {
          activeUsers: "Active users",
          screenPageViews: "Views",
          keyEvents: "Key events",
          ctr: "CTR (ratio)",
          position: "Average position",
        };
        renderTable(
          table,
          [
            scope,
            ...keys.map((k) => labels[k] || k[0].toUpperCase() + k.slice(1)),
          ],
          [...byDimension].map(([label, values]) => [
            label || "Total",
            ...keys.map((k) => values[k] ?? "—"),
          ]),
        );
        group.append(table);
        card.append(group);
      }
      box.append(card);
    }
  }
  function action(text, handler) {
    const b = el("button", "button outline small", text);
    b.type = "button";
    setButton(b, handler);
    return b;
  }
  async function mutate(path, method, body) {
    const id = project().id;
    await api(endpoint(path, id), options(method, body));
    if (project()?.id === id) await refresh();
  }
  function renderSchedules(data) {
    const box = $("#report-schedules");
    box.replaceChildren();
    for (const item of data.schedules) {
      const line = el("div", "schedule-row");
      line.append(
        el(
          "p",
          "",
          item.sources.map((s) => names[s]).join(", ") +
            " · " +
            item.days +
            " days · " +
            item.cadence +
            " · " +
            (item.paused ? "Paused" : "Next " + when(item.due, item.zone)) +
            " · " +
            item.zone,
        ),
      );
      if (item.last_at)
        line.append(
          el(
            "p",
            "section-note",
            "Last run " +
              when(item.last_at, item.zone) +
              " · " +
              item.last_status,
          ),
        );
      line.append(
        action(item.paused ? "Resume" : "Pause", () =>
          mutate("schedules/" + item.id, "PATCH", { paused: !item.paused }),
        ),
        action("Remove", () => mutate("schedules/" + item.id, "DELETE")),
      );
      box.append(line);
    }
    const history = $("#snapshot-history");
    history.replaceChildren(el("h3", "", "Saved reports"));
    if (!data.history.length)
      history.append(
        el("p", "section-note", "No reports have been saved yet."),
      );
    for (const snapshot of data.history) {
      const details = el("details"), body = el("div","stack");
      const summary = el("summary","",when(snapshot.created,localZone));
      details.append(summary,body);
      details.addEventListener("toggle",async () => {
        if (!details.open || body.childElementCount) return;
        const id = project()?.id;
        try {
          const saved = await api(endpoint("snapshots/"+snapshot.id,id));
          if (details.isConnected && project()?.id===id) showReport(saved,body);
        } catch (error) {if(details.isConnected) body.textContent=error.message;}
      });
      history.append(details,
        action("Download " + when(snapshot.created, localZone), async () => {
          const id = project().id,
            data = await api(endpoint("snapshots/" + snapshot.id, id));
          if (project()?.id === id)
            download(data.csv, "scheduled-" + snapshot.id + ".csv");
        }),
      );
    }
  }
  function renderCalendar(items) {
    const box = $("#post-calendar");
    box.replaceChildren();
    if (!items.length)
      box.append(
        el(
          "p",
          "section-note",
          "To schedule a post, open a saved draft and choose Review & publish.",
        ),
      );
    for (const job of items) {
      const line = el("article", "schedule-row");
      line.append(
        el("h3", "", when(job.due, job.zone) + " · " + job.zone),
        el("p", "", job.page + " · " + job.status.replaceAll("_", " ")),
        el("p", "", job.content.body),
      );
      if (job.detail) line.append(el("p", "warning", job.detail));
      if (job.status === "queued") {
        const zone = el("input"),
          time = el("input");
        zone.value = job.zone;
        zone.setAttribute("aria-label", "New timezone");
        time.placeholder = "YYYY-MM-DDTHH:mm+HH:mm";
        time.setAttribute("aria-label", "New local time with UTC offset");
        line.append(
          time,
          zone,
          action("Reschedule", () =>
            mutate("calendar/" + job.id, "PATCH", {
              time: time.value,
              zone: zone.value,
            }),
          ),
          action("Cancel scheduled post", () =>
            mutate("calendar/" + job.id, "DELETE"),
          ),
        );
      }
      box.append(line);
    }
  }
  function clearAds() {
    adsRequest++;
    adsReport = null;
    $("#ads-results").replaceChildren();
    $("#ads-export").disabled = true;
  }
  async function refresh() {
    const seq = ++generation,
      p = project();
    clearAds();
    report = null;
    for (const id of [
      "project-results",
      "report-schedules",
      "snapshot-history",
      "post-calendar",
    ])
      $("#" + id).replaceChildren();
    $("#project-export").disabled = true;
    $("#project-tools").hidden = !p;
    $("#reports-empty").hidden = !!p;
    if (!p || $("#reports-view").hidden) return;
    $("#ads-form").hidden = !p.ads?.enabled;
    $("#ads-status").textContent = p.ads?.customer
      ? "Customer " + p.ads.customer
      : p.ads?.enabled
        ? "Enter a customer ID to connect."
        : "Set Google Ads OAuth credentials on the server to enable reporting.";
    $("#ads-customer").value = p.ads?.customer || "";
    $("#ads-range").hidden = !p.ads?.customer;
    $("#project-results").textContent = "Loading report…";
    const current = () => seq === generation && project()?.id === p.id;
    await Promise.all(
      [
        [
          "project-report?days=" + $("#project-days").value,
          (data) => {
            report = data;
            showReport(data);
            $("#project-export").disabled = false;
          },
          "#project-results",
        ],
        ["calendar", renderCalendar, "#post-calendar"],
        ["schedules", renderSchedules, "#report-schedules"],
      ].map(async ([path, display, target]) => {
        try {
          const data = await api(endpoint(path, p.id));
          if (current()) display(data);
        } catch (e) {
          if (current()) $(target).textContent = e.message;
        }
      }),
    );
  }
  $("#project-days").addEventListener("change", refresh);
  setButton($("#workspace-refresh"), refresh);
  $("#project-export").addEventListener("click", () => {
    if (report) download(report.csv, "project-report.csv");
  });
  setButton($("#schedule-report"), async () => {
    const sources = [
      ...document.querySelectorAll("[name=report-source]:checked"),
    ].map((i) => i.value);
    await mutate("schedules", "POST", {
      sources,
      days: Number($("#project-days").value),
      cadence: $("#schedule-cadence").value,
      zone: $("#schedule-zone").value,
    });
  });
  async function connectAds(method) {
    const id = project().id;
    await api(
      endpoint("ads/connection", id),
      options(method, { customer: $("#ads-customer").value.trim() }),
    );
    if (project()?.id === id) await refreshProjects(id);
  }
  setButton($("#ads-connect"), () => connectAds("POST"));
  setButton($("#ads-disconnect"), () => connectAds("DELETE"));
  for (const id of ["ads-start", "ads-end"])
    $("#" + id).addEventListener("input", clearAds);
  setButton($("#ads-load"), async () => {
    clearAds();
    const seq = adsRequest,
      id = project().id;
    const query = new URLSearchParams({
      start: $("#ads-start").value,
      end: $("#ads-end").value,
    });
    const data = await api(endpoint("ads/report?" + query, id));
    if (seq !== adsRequest || project()?.id !== id) return;
    adsReport = data;
    const box = $("#ads-results"),
      table = el("div", "ga-table-wrap");
    box.append(
      el(
        "p",
        "section-note",
        [
          data.customer,
          data.currency,
          data.timezone,
          data.start + " to " + data.end,
        ].join(" · "),
      ),
      table,
    );
    renderTable(
      table,
      data.headers,
      data.rows.map((row) => row.map((v) => v ?? "—")),
    );
    for (const warning of data.warnings)
      box.append(el("p", "warning", warning));
    $("#ads-export").disabled = false;
  });
  $("#ads-export").addEventListener("click", () => {
    if (adsReport) download(adsReport.csv, "campaigns.csv");
  });
  return { refresh };
}
