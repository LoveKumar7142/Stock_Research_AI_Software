import { HttpError } from "../infrastructure/errors.js";

const models = [
  { provider: "Groq", model: "qwen/qwen3.8-27b", tools: true },
  { provider: "Groq", model: "openai/gpt-oss-20b", tools: true },
  { provider: "Groq", model: "openai/gpt-oss-120b", tools: true },
  {
    provider: "OpenRouter",
    model: "nvidia/nemotron-3.5-lightning:free",
    tools: false,
  },
  {
    provider: "OpenRouter",
    model: "nvidia/nemotron-3-ultra-550b-a55b:free",
    tools: false,
  },
];
const providers = {
  Groq: {
    key: "GROQ_API_KEY",
    url: "https://api.groq.com/openai/v1/chat/completions",
  },
  OpenRouter: {
    key: "OPENROUTER_API_KEY",
    url: "https://openrouter.ai/api/v1/chat/completions",
  },
};
const cooldown = new Map();
export const freeAIEnabled = () =>
  process.env.DESK_AI_MODE
    ? process.env.DESK_AI_MODE !== "openai"
    : !!(process.env.GROQ_API_KEY || process.env.OPENROUTER_API_KEY);

function candidates(audience) {
  return models.filter(
    ({ provider, tools }) =>
      process.env[providers[provider].key]?.trim() &&
      (audience === "public" || (provider === "Groq" && tools)),
  );
}

export function freeAIStatus(audience = "private") {
  const list = candidates(audience);
  return {
    configured: list.length > 0,
    model: list[0]?.model || "Free model pool",
    provider: list[0]?.provider || "Free model pool",
    models: list.map(({ provider, model }) => ({ provider, model })),
  };
}

// Convert the app's existing Responses transcript to Chat Completions. A
// provider switch carries forward completed tool results as data.
function messages(instructions, input) {
  const result = [{ role: "system", content: instructions }];
  for (const item of input) {
    if (item.type === "function_call") {
      let last = result.at(-1);
      if (last?.role !== "assistant" || !last.tool_calls) {
        last = { role: "assistant", content: null, tool_calls: [] };
        result.push(last);
      }
      last.tool_calls.push({
        id: item.call_id,
        type: "function",
        function: { name: item.name, arguments: item.arguments },
      });
    } else if (item.type === "function_call_output") {
      result.push({
        role: "tool",
        tool_call_id: item.call_id,
        content: item.output,
      });
    } else if (typeof item.content === "string") {
      result.push({ role: item.role, content: item.content });
    } else if (item.type === "message" && item.role === "assistant") {
      const content = item.content
        ?.filter((part) => part.type === "output_text")
        .map((part) => part.text)
        .join("\n");
      if (content) result.push({ role: "assistant", content });
    }
  }
  return result;
}

function normalize(data, tools) {
  const choice = data.choices?.[0];
  if (!["stop", "tool_calls"].includes(choice?.finish_reason)) return null;
  const message = choice.message;
  const calls = message?.tool_calls ?? [];
  if (!Array.isArray(calls) || calls.length > 8) return null;
  const names = new Set(tools.map((tool) => tool.name));
  const ids = new Set();
  const output = [];
  if (calls.length) {
    for (const call of calls) {
      if (
        call.type !== "function" ||
        typeof call.id !== "string" ||
        !call.id ||
        ids.has(call.id) ||
        !names.has(call.function?.name) ||
        typeof call.function.arguments !== "string" ||
        call.function.arguments.length > 12000
      )
        return null;
      let args;
      try {
        args = JSON.parse(call.function.arguments);
      } catch {
        return null;
      }
      if (!args || typeof args !== "object" || Array.isArray(args)) return null;
      ids.add(call.id);
      output.push({
        type: "function_call",
        call_id: call.id,
        name: call.function.name,
        arguments: call.function.arguments,
      });
    }
  } else if (typeof message?.content === "string" && message.content.trim()) {
    output.push({
      type: "message",
      role: "assistant",
      content: [{ type: "output_text", text: message.content }],
    });
  }
  return output.length
    ? { status: "completed", output, usage: data.usage || {} }
    : null;
}

function retryDelay(value) {
  const milliseconds = /^\d+(?:\.\d+)?$/.test(value || "")
    ? Number(value) * 1000
    : Date.parse(value || "") - Date.now();
  return Number.isFinite(milliseconds) && milliseconds > 0
    ? milliseconds
    : 60000;
}

export async function requestFreeAI({
  fetcher,
  instructions,
  input,
  tools = [],
  audience = "private",
  reserve,
  validate,
}) {
  const list = candidates(audience);
  if (!list.length)
    throw new HttpError(
      503,
      "No free AI provider is configured for this feature.",
    );
  const transcript = messages(instructions, input);
  const deadline = Date.now() + 35000;
  let limited = false;
  for (const candidate of list) {
    const provider = providers[candidate.provider];
    const key = candidate.provider + "/" + candidate.model;
    if ((cooldown.get(key) || 0) > Date.now()) {
      limited = true;
      continue;
    }
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    reserve?.();
    try {
      const response = await fetcher(provider.url, {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(Math.min(12000, remaining)),
        headers: {
          Authorization: "Bearer " + process.env[provider.key].trim(),
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: candidate.model,
          messages: transcript,
          ...(candidate.provider === "Groq"
            ? { max_completion_tokens: 1600 }
            : { max_tokens: 1600 }),
          ...(candidate.model.includes("gpt-oss")
            ? { reasoning_effort: "low" }
            : {}),
          ...(tools.length
            ? {
                tools: tools.map(({ name, description, parameters }) => ({
                  type: "function",
                  function: { name, description, parameters },
                })),
              }
            : {}),
        }),
      });
      if (!response.ok) {
        if (response.status === 429) {
          limited = true;
          cooldown.set(
            key,
            Date.now() + retryDelay(response.headers.get("Retry-After")),
          );
        } else if (response.status >= 500) {
          cooldown.set(key, Date.now() + 15000);
        } else if ([401, 402, 403, 404].includes(response.status)) {
          cooldown.set(key, Date.now() + 60000);
        }
        await response.body?.cancel();
        continue;
      }
      const result = normalize(await response.json(), tools);
      if (result && (!validate || validate(result))) return result;
    } catch {
      cooldown.set(key, Date.now() + 15000);
    }
  }
  throw new HttpError(
    limited ? 429 : 503,
    limited
      ? "Free AI quota is temporarily unavailable. Try again later."
      : "The free AI models are temporarily unavailable.",
  );
}
