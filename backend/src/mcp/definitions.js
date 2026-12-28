import { z } from "zod";
import { Scan } from "../market/service.js";
import { Plan } from "../brokers/automation-schemas.js";
import { JobInput } from "../reports/schemas.js";
import { DocumentSearch } from "../rag/schemas.js";

export const tools = {
  search_stocks: {
    description: "Search public NSE equities by company, symbol or ISIN.",
    schema: z.strictObject({
      query: z.string().max(100),
      size: z.number().int().min(1).max(20).default(8),
    }),
    scope: "read",
  },
  get_watchlist: {
    description: "Read only the authenticated user watchlist.",
    schema: z.strictObject({}),
    scope: "read",
  },
  run_screen: {
    description:
      "Run an existing deterministic stock screen. Scores are percentile ranks, not predictions.",
    schema: Scan,
    scope: "read",
  },
  search_documents: {
    description:
      "Retrieve cited passages only from the authenticated user document library.",
    schema: DocumentSearch,
    scope: "read",
  },
  preview_plan: {
    description:
      "Calculate a paper-funded allocation without saving or submitting orders.",
    schema: z.strictObject({
      plan: Plan.refine(
        (p) => p.funds === "paper",
        "Tool previews use paper funds only.",
      ),
    }),
    scope: "read",
  },
  update_watchlist: {
    description:
      "Propose adding/removing one stock. Requires review and confirmation in the web application.",
    schema: z.strictObject({
      isin: z.string().regex(/^INE[A-Z0-9]{9}$/),
      enabled: z.boolean(),
    }),
    scope: "propose",
  },
  create_plan: {
    description:
      "Propose saving a paper allocation. The user must confirm the preview in the web application.",
    schema: z.strictObject({
      plan: Plan.refine(
        (p) => p.funds === "paper",
        "AI-created plans use paper funds only.",
      ),
    }),
    scope: "propose",
  },
  schedule_report: {
    description:
      "Propose a recurring research report. User approval in the web application is required.",
    schema: JobInput,
    scope: "schedule",
  },
};
