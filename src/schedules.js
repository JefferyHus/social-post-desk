import { randomUUID } from "node:crypto";
import { StoreError } from "./store.js";
import { nextRun, publishTime } from "./schedule-time.js";
import { sources } from "./project-report.js";

const grace = 15 * 60000;
export function installSchedules(db, tx) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS post_queue (
      id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id), draft_id TEXT NOT NULL REFERENCES drafts(id),
      revision INTEGER NOT NULL, page TEXT NOT NULL, content TEXT NOT NULL, due INTEGER NOT NULL, zone TEXT NOT NULL, status TEXT NOT NULL, detail TEXT
    );
    CREATE UNIQUE INDEX IF NOT EXISTS queued_draft ON post_queue(draft_id) WHERE status IN ('queued','sending');
    CREATE INDEX IF NOT EXISTS post_due ON post_queue(status,due);
    CREATE TABLE IF NOT EXISTS schedules (
      id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id), sources TEXT NOT NULL, days INTEGER NOT NULL,
      cadence TEXT NOT NULL, zone TEXT NOT NULL, due INTEGER NOT NULL, paused INTEGER NOT NULL DEFAULT 0, last_at INTEGER, last_status TEXT
    );
    CREATE TABLE IF NOT EXISTS snapshots (
      id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id), created INTEGER NOT NULL, payload TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS snapshots_project ON snapshots(project_id,created);
  `);
  const q = (sql) => db.prepare(sql);
  function changed(result) {
    if (!result.changes)
      throw new StoreError(
        409,
        "This item changed. Refresh the project and try again.",
      );
  }
  return {
    calendar(pid) {
      return q(`SELECT j.id,j.draft_id,j.page,j.content,j.due,j.zone,j.detail,d.post_url,
        CASE WHEN j.status='sending' AND d.status='published' THEN 'published'
             WHEN j.status='sending' AND d.status='needs_review' THEN 'needs_review'
             WHEN j.status='sending' AND d.status='draft' THEN 'failed'
             WHEN j.status='sending' AND d.publish_started_at < strftime('%Y-%m-%dT%H:%M:%fZ','now','-1 minute') THEN 'needs_review'
             ELSE j.status END AS status FROM post_queue j JOIN drafts d ON d.id=j.draft_id
             WHERE j.project_id=? ORDER BY j.due DESC`)
        .all(pid)
        .map((row) => ({ ...row, content: JSON.parse(row.content) }));
    },
    schedulePost(pid, draftId, input, now) {
      const due = publishTime(input.time, input.zone, now);
      return tx(() => {
        const d = q("SELECT * FROM drafts WHERE project_id=? AND id=?").get(
          pid,
          draftId,
        );
        const p = q("SELECT * FROM projects WHERE id=?").get(pid);
        if (
          !d ||
          d.status !== "draft" ||
          d.revision !== input.revision ||
          p.organization_id !== input.pageId ||
          !p.organization_name ||
          !p.token_ciphertext ||
          !(Date.parse(p.token_expires_at) > now)
        )
          throw new StoreError(
            409,
            "Save this draft and verify an active Page before scheduling.",
          );
        const content = JSON.stringify({
          body: d.body,
          linkTitle: d.link_title,
          linkUrl: d.link_url,
        });
        const id = randomUUID();
        q("INSERT INTO post_queue VALUES(?,?,?,?,?,?,?,?, 'queued',NULL)").run(
          id,
          pid,
          draftId,
          d.revision,
          p.organization_name,
          content,
          due,
          input.zone,
        );
        return { id };
      });
    },
    movePost(pid, id, input, now) {
      const due = publishTime(input.time, input.zone, now);
      changed(
        q(
          "UPDATE post_queue SET due=?,zone=? WHERE project_id=? AND id=? AND status='queued'",
        ).run(due, input.zone, pid, id),
      );
    },
    cancelPost(pid, id) {
      changed(
        q(
          "UPDATE post_queue SET status='cancelled' WHERE project_id=? AND id=? AND status='queued'",
        ).run(pid, id),
      );
    },
    claimPost(now) {
      return tx(() => {
        q(
          "UPDATE post_queue SET status='missed',detail='Outside the 15-minute grace window.' WHERE status='queued' AND due<?",
        ).run(now - grace);
        const job = q(
          "SELECT * FROM post_queue WHERE status='queued' AND due<=? ORDER BY due LIMIT 1",
        ).get(now);
        if (!job) return null;
        const p = q("SELECT * FROM projects WHERE id=?").get(job.project_id);
        if (!p.token_ciphertext || !(Date.parse(p.token_expires_at) > now)) {
          q(
            "UPDATE post_queue SET status='failed',detail='Reconnect the LinkedIn Page.' WHERE id=?",
          ).run(job.id);
          return null;
        }
        const time = new Date(now).toISOString();
        changed(
          q(
            "UPDATE drafts SET status='publishing',revision=revision+1,publish_started_at=?,updated_at=?,error=NULL WHERE id=? AND project_id=? AND revision=? AND status='draft'",
          ).run(time, time, job.draft_id, job.project_id, job.revision),
        );
        q("UPDATE post_queue SET status='sending' WHERE id=?").run(job.id);
        return { ...job, content: JSON.parse(job.content) };
      });
    },
    schedules(pid) {
      return q("SELECT * FROM schedules WHERE project_id=? ORDER BY due")
        .all(pid)
        .map((row) => ({
          ...row,
          sources: JSON.parse(row.sources),
          last_status:
            row.last_status === "Running" &&
            Date.now() - row.last_at > 15 * 60000
              ? "Interrupted or delayed. Check again after the next run."
              : row.last_status,
        }));
    },
    createSchedule(pid, input, now) {
      if (
        !Array.isArray(input.sources) ||
        !input.sources.length ||
        input.sources.length > sources.length ||
        input.sources.some((s) => !sources.includes(s)) ||
        new Set(input.sources).size !== input.sources.length ||
        ![7, 28, 90].includes(input.days)
      )
        throw new StoreError(400, "Select sources and a valid period.");
      const due = nextRun(input.cadence, input.zone, now),
        id = randomUUID();
      return tx(() => {
        if (
          q("SELECT count(*) n FROM schedules WHERE project_id=?").get(pid).n >=
          20
        )
          throw new StoreError(409, "Remove a schedule before adding another.");
        q(
          "INSERT INTO schedules(id,project_id,sources,days,cadence,zone,due) VALUES (?,?,?,?,?,?,?)",
        ).run(
          id,
          pid,
          JSON.stringify(input.sources),
          input.days,
          input.cadence,
          input.zone,
          due,
        );
        return { id };
      });
    },
    pauseSchedule(pid, id, paused, now) {
      if (typeof paused !== "boolean")
        throw new StoreError(400, "Choose pause or resume.");
      const item = q("SELECT * FROM schedules WHERE id=? AND project_id=?").get(
        id,
        pid,
      );
      if (!item) throw new StoreError(404);
      changed(
        q(
          "UPDATE schedules SET paused=?,due=? WHERE id=? AND project_id=?",
        ).run(Number(paused), nextRun(item.cadence, item.zone, now), id, pid),
      );
    },
    removeSchedule(pid, id) {
      changed(
        q("DELETE FROM schedules WHERE project_id=? AND id=?").run(pid, id),
      );
    },
    claimReport(now) {
      return tx(() => {
        const item = q(
          "SELECT * FROM schedules WHERE paused=0 AND due<=? ORDER BY due LIMIT 1",
        ).get(now);
        if (!item) return null;
        q(
          "UPDATE schedules SET due=?,last_at=?,last_status='Running' WHERE id=?",
        ).run(nextRun(item.cadence, item.zone, now), now, item.id);
        return { ...item, sources: JSON.parse(item.sources), claimed: now };
      });
    },
    finishReport(item, report) {
      return tx(() => {
        const statuses =
          report?.sections.map((s) => s.source + " " + s.status).join(", ") ||
          "Failed";
        if (
          !q("UPDATE schedules SET last_status=? WHERE id=? AND last_at=?").run(
            statuses,
            item.id,
            item.claimed,
          ).changes
        )
          return;
        if (!report || report.sections.some((s) => s.status === "unavailable"))
          return;
        q("INSERT INTO snapshots VALUES(?,?,?,?)").run(
          randomUUID(),
          item.project_id,
          item.claimed,
          JSON.stringify(report),
        );
        q(
          "DELETE FROM snapshots WHERE project_id=? AND id NOT IN (SELECT id FROM snapshots WHERE project_id=? ORDER BY created DESC,rowid DESC LIMIT 20)",
        ).run(item.project_id, item.project_id);
      });
    },
    history(pid) {
      return q(
        "SELECT id,created FROM snapshots WHERE project_id=? ORDER BY created DESC,rowid DESC",
      ).all(pid);
    },
    snapshot(pid, id) {
      const row = q(
        "SELECT payload FROM snapshots WHERE project_id=? AND id=?",
      ).get(pid, id);
      if (!row) throw new StoreError(404);
      return JSON.parse(row.payload);
    },
  };
}
