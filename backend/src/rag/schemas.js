import { z } from "zod";

export const UploadDocument = z.strictObject({
  name: z.string().trim().min(1).max(150),
  content: z.string().min(1).max(3000000),
  encoding: z.enum(["utf8", "base64"]).default("utf8"),
});
export const DocumentSearch = z.strictObject({
  query: z.string().trim().min(1).max(2000),
  document_ids: z.array(z.string().uuid()).max(20).default([]),
  semantic: z.boolean().default(true),
});
export const DocumentChat = z.strictObject({
  question: z.string().trim().min(1).max(2000),
  conversation_id: z.string().uuid().optional(),
  document_ids: z.array(z.string().uuid()).max(20).default([]),
});
