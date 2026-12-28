import { randomUUID } from "node:crypto";
import { HttpError, requireThat } from "../infrastructure/errors.js";
import { nextDaily } from "./schedule.js";
import { generateReport } from "./generate.js";

export class Jobs {
  constructor(db, auth, workspaces, rag, globalMarket) {
    this.db = db;
    this.auth = auth;
    this.workspaces = workspaces;
    this.rag = rag;
    this.globalMarket = globalMarket;
    this.busy = false;
    this.pending = Promise.resolve();
    this.stopped = false;
  }
  get(user, id) {
    const row = this.db.get(
      "SELECT * FROM research_jobs WHERE id=? AND user_id=?",
      id,
      user.id,
    );
    requireThat(row, 404, "Report schedule not found.");
    return row;
  }
  list(user) {
    return this.db
      .all(
        "SELECT * FROM research_jobs WHERE user_id=? ORDER BY created_at DESC",
        user.id,
      )
      .map((row) => ({
        ...row,
        enabled: !!row.enabled,
        config: JSON.parse(row.config),
      }));
  }
  reports(user) {
    return this.db
      .all(
        "SELECT r.*,j.name FROM research_runs r JOIN research_jobs j ON j.id=r.job_id WHERE r.user_id=? ORDER BY r.created_at DESC LIMIT 50",
        user.id,
      )
      .map((r) => ({ ...r, report: r.report ? JSON.parse(r.report) : null }));
  }
  create(user, body) {
    requireThat(
      this.db.get(
        "SELECT COUNT(*) AS n FROM research_jobs WHERE user_id=?",
        user.id,
      ).n < 10,
      409,
      "Up to ten schedules are supported per user.",
    );
    for (const id of body.document_ids) this.rag.document(user, id);
    const id = randomUUID();
    this.db.run(
      "INSERT INTO research_jobs(id,user_id,name,config,trigger,time_ist,next_at,created_at) VALUES(?,?,?,?,?,?,?,?)",
      id,
      user.id,
      body.name,
      JSON.stringify(body),
      body.trigger,
      body.time_ist,
      nextDaily(body.time_ist),
      Date.now(),
    );
    this.auth.audit(user.id, "job.created", { id, trigger: body.trigger });
    return { id };
  }
  toggle(user, id, enabled) {
    this.get(user, id);
    this.db.run(
      "UPDATE research_jobs SET enabled=?,next_at=? WHERE id=? AND user_id=?",
      Number(enabled),
      nextDaily(this.get(user, id).time_ist),
      id,
      user.id,
    );
    this.auth.audit(user.id, enabled ? "job.resumed" : "job.paused", { id });
    return { enabled };
  }
  remove(user, id) {
    this.get(user, id);
    requireThat(
      !this.db.get(
        "SELECT id FROM research_runs WHERE job_id=? AND user_id=? AND state='running'",
        id,
        user.id,
      ),
      409,
      "Wait for the running report before deleting its schedule.",
    );
    this.db.run(
      "DELETE FROM research_jobs WHERE id=? AND user_id=?",
      id,
      user.id,
    );
    return { deleted: true };
  }
  enqueue(user, id, runKey) {
    this.get(user, id);
    const key = "manual:" + runKey;
    const old = this.db.get(
      "SELECT id FROM research_runs WHERE job_id=? AND user_id=? AND run_key=?",
      id,
      user.id,
      key,
    );
    if (old) return old;
    const queued = this.db.get(
      "SELECT COUNT(*) AS n FROM research_runs WHERE user_id=? AND state IN ('queued','running')",
      user.id,
    ).n;
    requireThat(queued < 3, 429, "Wait for your queued reports to finish.");
    const runId = randomUUID();
    this.db.run(
      "INSERT INTO research_runs(id,job_id,user_id,run_key,state,available_at,created_at) VALUES(?,?,?,?,'queued',?,?)",
      runId,
      id,
      user.id,
      key,
      Date.now(),
      Date.now(),
    );
    this.auth.audit(user.id, "job.queued", { id, run_id: runId });
    return { id: runId };
  }
  schedule() {
    const now = Date.now(),
      revision = this.globalMarket.status().revision;
    for (const job of this.db.all(
      "SELECT j.* FROM research_jobs j JOIN users u ON u.id=j.user_id WHERE j.enabled=1 AND u.active=1",
    )) {
      const due =
        job.trigger === "daily"
          ? job.next_at <= now
          : job.last_revision !== revision;
      if (!due) continue;
      if (
        this.db.get(
          "SELECT COUNT(*) AS n FROM research_runs WHERE user_id=? AND state IN ('queued','running')",
          job.user_id,
        ).n >= 3
      )
        continue;
      const key =
        job.trigger === "daily"
          ? "daily:" + job.next_at
          : "revision:" + revision;
      this.db.transaction(() => {
        this.db.run(
          "INSERT OR IGNORE INTO research_runs(id,job_id,user_id,run_key,state,available_at,created_at) VALUES(?,?,?,?,'queued',?,?)",
          randomUUID(),
          job.id,
          job.user_id,
          key,
          now,
          now,
        );
        this.db.run(
          "UPDATE research_jobs SET next_at=?,last_revision=? WHERE id=?",
          nextDaily(job.time_ist, now),
          revision,
          job.id,
        );
      });
    }
  }
  async tick() {
    if (this.busy || this.stopped) return;
    this.busy = true;
    try {
      this.schedule();
      const now = Date.now();
      this.db.run(
        "UPDATE research_runs SET state='queued',lease_until=NULL WHERE state='running' AND lease_until<? AND attempts<3",
        now,
      );
      this.db.run(
        "UPDATE research_runs SET state='failed',issue='Worker interrupted after maximum attempts.',finished_at=? WHERE state='running' AND lease_until<? AND attempts>=3",
        now,
        now,
      );
      const rows = this.db.all(
        "SELECT * FROM research_runs WHERE state='queued' AND available_at<=? ORDER BY created_at LIMIT 5",
        now,
      );
      for (const row of rows) {
        if (this.stopped) break;
        const user = this.db.get(
          "SELECT id,name,email,role,active FROM users WHERE id=?",
          row.user_id,
        );
        const job = this.db.get(
          "SELECT * FROM research_jobs WHERE id=? AND user_id=?",
          row.job_id,
          row.user_id,
        );
        if (
          !user?.active ||
          !job ||
          (!job.enabled && !row.run_key.startsWith("manual:"))
        ) {
          this.db.run(
            "UPDATE research_runs SET state='cancelled',finished_at=? WHERE id=?",
            Date.now(),
            row.id,
          );
          continue;
        }
        if (
          !this.db.run(
            "UPDATE research_runs SET state='running',attempts=attempts+1,lease_until=? WHERE id=? AND state='queued'",
            Date.now() + 5 * 60000,
            row.id,
          ).changes
        )
          continue;
        try {
          const report = await generateReport(this, user, job.config);
          requireThat(
            this.db.get("SELECT active FROM users WHERE id=?", user.id)?.active,
            403,
            "Account disabled during the report.",
          );
          requireThat(
            report.sources.every((source) =>
              this.db.get(
                "SELECT id FROM documents WHERE id=? AND user_id=?",
                source.document_id,
                user.id,
              ),
            ),
            409,
            "A source document was removed while the report was running. Run it again with current sources.",
          );
          this.db.run(
            "UPDATE research_runs SET state='completed',report=?,issue=NULL,lease_until=NULL,finished_at=? WHERE id=? AND user_id=?",
            JSON.stringify(report),
            Date.now(),
            row.id,
            user.id,
          );
          this.auth.audit(user.id, "job.completed", { run_id: row.id });
        } catch (error) {
          const retry =
            error instanceof HttpError &&
            [502, 503].includes(error.status) &&
            row.attempts + 1 < 3;
          this.db.run(
            "UPDATE research_runs SET state=?,issue=?,lease_until=NULL,available_at=?,finished_at=? WHERE id=?",
            retry ? "queued" : "failed",
            error instanceof HttpError
              ? error.detail
              : "Report failed. Check its configuration.",
            Date.now() + 30000 * (row.attempts + 1),
            retry ? null : Date.now(),
            row.id,
          );
        }
      }
    } finally {
      this.busy = false;
    }
  }
  monitor() {
    if (this.stopped) return this.pending;
    try {
      this.db.run(
        "INSERT OR REPLACE INTO platform_settings(key,value) VALUES('report_worker_heartbeat',?)",
        String(Date.now()),
      );
    } catch (error) {
      console.error(
        JSON.stringify({
          event: "report_worker.heartbeat_failed",
          error: error.name,
        }),
      );
    }
    if (this.busy) return this.pending;
    this.pending = this.tick().catch((error) =>
      console.error(
        JSON.stringify({ event: "report_worker.failed", error: error.name }),
      ),
    );
    return this.pending;
  }
}
