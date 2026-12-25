import test from "node:test";
import assert from "node:assert/strict";
import { request as httpRequest } from "node:http";
import { setup } from "./helpers.js";

test("local-only HTTP boundary, validation, API documentation and replay opt-in", async (t) => {
  const { origin, request } = await setup(t, { enableReplay: false });
  assert.equal((await request("GET", "/system/health")).body.runtime, "nodejs");
  assert.equal((await request("GET", "/desk")).status, 404);
  assert.equal(
    (
      await fetch(origin + "/api/v1/market/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await request(
        "POST",
        "/market/scan",
        {},
        { Origin: "https://evil.example" },
      )
    ).status,
    403,
  );
  const foreignHost = await new Promise((resolve, reject) => {
    const req = httpRequest(
      origin + "/api/v1/system/health",
      { headers: { Host: "evil.example" } },
      (res) => {
        res.resume();
        resolve(res.statusCode);
      },
    );
    req.on("error", reject);
    req.end();
  });
  assert.equal(foreignHost, 400);
  assert.equal((await request("POST", "/live-activations", {})).status, 404);
  const health = await request("GET", "/system/health");
  assert.equal(health.headers.get("cache-control"), "no-store");
  assert.equal(health.body.live_orders, false);
  const docs = await fetch(origin + "/docs/");
  assert.equal(docs.status, 200);
  assert((await docs.text()).includes("Swagger UI"));
  const spec = await (await fetch(origin + "/openapi.json")).json();
  assert.equal(spec.openapi, "3.1.0");
  assert(spec.paths["/api/v1/market/ai/research"]);
  assert.equal(
    (await request("POST", "/market/ai/research", { mode: "unknown" })).status,
    422,
  );
});
