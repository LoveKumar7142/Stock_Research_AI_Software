import { z } from "zod";
import { BY_KEY } from "../market/indicators.js";

export const JobInput = z
  .strictObject({
    name: z.string().trim().min(1).max(100),
    trigger: z.enum(["daily", "market_import"]).default("daily"),
    time_ist: z
      .string()
      .regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/)
      .default("18:00"),
    algorithm: z
      .string()
      .refine((k) => k === "best" || !!BY_KEY[k])
      .default("best"),
    scope: z.enum(["all", "watchlist"]).default("watchlist"),
    minimum: z.number().min(0).max(10000000).nullable().default(null),
    maximum: z.number().min(0).max(10000000).nullable().default(null),
    question: z
      .string()
      .max(2000)
      .default("Explain the shortlist, risks and relevant document evidence."),
    document_ids: z.array(z.string().uuid()).max(20).default([]),
    include_ai: z.boolean().default(false),
  })
  .refine(
    (p) => p.minimum === null || p.maximum === null || p.minimum <= p.maximum,
    "Minimum price exceeds maximum.",
  );
