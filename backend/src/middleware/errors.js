import { z } from "zod";
import { HttpError } from "../infrastructure/errors.js";

export function handleError(error, req, res, _next) {
  if (error instanceof z.ZodError)
    return res.status(422).json({
      detail: error.issues.map((e) => ({
        loc: ["body", ...e.path],
        msg: e.message,
      })),
    });
  if (error instanceof HttpError)
    return res.status(error.status).json({ detail: error.detail });
  if (error.type === "entity.too.large")
    return res
      .status(413)
      .json({ detail: "Request exceeds the supported size." });
  if (error.type === "entity.parse.failed")
    return res.status(422).json({ detail: "Invalid JSON request." });
  if (error.code?.startsWith("ERR_SQLITE") && /UNIQUE/.test(error.message))
    return res
      .status(409)
      .json({ detail: "This record already exists. Use a distinct name." });
  // Never serialize provider errors, request bodies or credentials to the client/log.
  console.error(
    JSON.stringify({
      event: "request.failed",
      request_id: req.requestId,
      method: req.method,
      route: req.route?.path,
      error: error.name || "Error",
    }),
  );
  return res.status(500).json({
    detail: "The operation failed. Retry or check the backend setup.",
  });
}
