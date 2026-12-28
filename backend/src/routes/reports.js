import { z } from "zod";
import { JobInput } from "../reports/schemas.js";

export function registerReports(add, { jobs }) {
  const p = "/api/v1/market";
  add("get", p + "/jobs", (req) => ({ items: jobs.list(req.user) }));
  add("post", p + "/jobs", (req, b) => jobs.create(req.user, b), JobInput);
  add(
    "patch",
    p + "/jobs/:job_id",
    (req, b) =>
      jobs.toggle(
        req.user,
        z.string().uuid().parse(req.params.job_id),
        b.enabled,
      ),
    z.strictObject({ enabled: z.boolean() }),
  );
  add("delete", p + "/jobs/:job_id", (req) =>
    jobs.remove(req.user, z.string().uuid().parse(req.params.job_id)),
  );
  add(
    "post",
    p + "/jobs/:job_id/run",
    (req, b) =>
      jobs.enqueue(
        req.user,
        z.string().uuid().parse(req.params.job_id),
        b.request_id,
      ),
    z.strictObject({ request_id: z.string().uuid() }),
    { status: 202 },
  );
  add("get", p + "/reports", (req) => ({
    items: jobs.reports(req.user),
  }));
}
