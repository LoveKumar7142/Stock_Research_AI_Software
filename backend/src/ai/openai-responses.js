import { requireThat } from "../infrastructure/errors.js";

export async function requestOpenAIResponse(fetcher, payload, rejectionDetail) {
  const response = await fetcher("https://api.openai.com/v1/responses", {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(90000),
    headers: {
      Authorization: "Bearer " + process.env.OPENAI_API_KEY,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ ...payload, max_output_tokens: 2400, store: false }),
  });
  requireThat(response.ok, 502, rejectionDetail(response.status));
  return response.json();
}
