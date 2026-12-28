import test from "node:test";
import assert from "node:assert/strict";
import { requestFreeAI } from "../src/ai/fallback.js";

const response = (content) =>
  Response.json({
    choices: [{ finish_reason: "stop", message: { content } }],
    usage: { prompt_tokens: 3, completion_tokens: 2 },
  });

test("guest requests can reach all five free routes, while MCP stays on Groq and preserves tool results", async (t) => {
  const keys = {
    GROQ_API_KEY: "groq-test",
    OPENROUTER_API_KEY: "router-test",
    OPENAI_API_KEY: "must-not-use",
  };
  const originals = Object.fromEntries(
    Object.keys(keys).map((key) => [key, process.env[key]]),
  );
  Object.assign(process.env, keys);
  t.after(() => {
    for (const [key, value] of Object.entries(originals)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  const attempted = [];
  let reservations = 0;
  const result = await requestFreeAI({
    audience: "public",
    instructions: "Public chat",
    input: [{ role: "user", content: "Explain a price chart." }],
    reserve: () => reservations++,
    fetcher: async (url, request) => {
      const { model, tools } = JSON.parse(request.body);
      assert.equal(tools, undefined);
      assert.match(url, /^https:\/\/(api\.groq\.com|openrouter\.ai)\//);
      attempted.push(model);
      if (attempted.length === 1)
        return new Response(null, {
          status: 429,
          headers: { "Retry-After": "60" },
        });
      if (attempted.length < 5) return new Response(null, { status: 400 });
      return response("A chart displays prices over time.");
    },
  });
  assert.equal(
    result.output[0].content[0].text,
    "A chart displays prices over time.",
  );
  assert.equal(reservations, 5);
  assert.equal(attempted.length, new Set(attempted).size);
  assert(attempted.slice(3).every((model) => model.endsWith(":free")));

  const tools = [
    {
      name: "get_watchlist",
      description: "Read saved stocks",
      parameters: { type: "object" },
    },
  ];
  const privateCalls = [];
  await requestFreeAI({
    instructions: "Private research",
    input: [
      { role: "user", content: "Show my watchlist" },
      {
        type: "function_call",
        call_id: "call_123",
        name: "get_watchlist",
        arguments: "{}",
      },
      {
        type: "function_call_output",
        call_id: "call_123",
        output: '{"items":["NIFTY"]}',
      },
    ],
    tools,
    fetcher: async (url, request) => {
      assert.match(url, /^https:\/\/api\.groq\.com\//);
      const { model, messages, tools } = JSON.parse(request.body);
      privateCalls.push(model);
      assert.equal(tools[0].function.name, "get_watchlist");
      assert.equal(messages[2].tool_calls[0].id, "call_123");
      assert.equal(messages[3].tool_call_id, "call_123");
      assert.match(messages[3].content, /NIFTY/);
      return privateCalls.length === 1
        ? new Response(null, { status: 503 })
        : response("You saved NIFTY.");
    },
  });
  assert.deepEqual(privateCalls, attempted.slice(1, 3));
});
