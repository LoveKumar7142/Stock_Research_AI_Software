import { z } from "zod";

export const Account = z.strictObject({
  name: z.string().trim().min(1).max(160),
  provider: z.string().trim().max(64),
  template: z.string().trim().max(2000).default(""),
  portal: z.string().trim().max(2000).default(""),
});
export const BrokerDraft = z.strictObject({
  profile_id: z.union([z.enum(["groww", "new"]), z.number().int().positive()]),
  name: z.string().trim().max(60).default(""),
  template: z.string().trim().max(2000).default(""),
  stock_url: z.string().trim().max(2000).default(""),
});
