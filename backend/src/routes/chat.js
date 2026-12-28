import { z } from "zod";
import { requireThat } from "../infrastructure/errors.js";
import { ResearchRequest } from "../ai/research.js";
import { freeAIEnabled, freeAIStatus } from "../ai/fallback.js";
import { createPublicIndexLookup, wantsNiftyQuote } from "../market/index-quotes.js";

export function registerChat(add, { ai, globalAI, platform, fetcher }) {
  const prefix = "/api/v1/market";
  let publicChatsRunning = 0;
  const lookupPublicIndex = createPublicIndexLookup(fetcher);
  add("get", prefix + "/ai/status", () => ai.status());
  add(
    "post",
    prefix + "/chat",
    async (req, body) => {
      platform?.auth.rate("public-chat-ip:" + req.ip, 8);
      if (wantsNiftyQuote(body.question))
        return { answer: await lookupPublicIndex() };
      requireThat(
        (freeAIEnabled() ? freeAIStatus("public") : globalAI.status())
          .configured,
        503,
        "Chat is unavailable until the host configures the AI provider.",
      );
      requireThat(
        publicChatsRunning < 2,
        429,
        "Chat is busy. Try again shortly.",
      );
      platform?.auth.rate("public-chat-global", 100, 24 * 60 * 60000);
      if (!freeAIEnabled()) platform?.auth.reserveProvider();
      publicChatsRunning++;
      try {
        const answer = await globalAI.complete(
          "You are the public Stock Intelligence chatbot. Help with general questions and explain market concepts. You have no tools, live quotes, or access to private accounts or documents. Do not claim to have checked them or taken actions. For account-specific requests, point users to the signed-in workspace. Keep answers concise.",
          body.question,
          body.history,
          {
            audience: "public",
            reserve: () => platform?.auth.reserveProvider(),
          },
        );
        return { answer };
      } finally {
        publicChatsRunning--;
      }
    },
    z.strictObject({
      question: z.string().trim().min(1).max(2000),
      history: z
        .array(
          z.strictObject({
            role: z.enum(["user", "assistant"]),
            content: z.string().min(1).max(4000),
          }),
        )
        .max(8)
        .default([]),
    }),
  );
  add(
    "post",
    prefix + "/ai/research",
    (_, b) => ai.research(b),
    ResearchRequest,
  );
}
