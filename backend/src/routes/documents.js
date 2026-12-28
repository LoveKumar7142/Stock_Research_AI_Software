import { z } from "zod";
import {
  UploadDocument,
  DocumentSearch,
  DocumentChat,
} from "../rag/schemas.js";

export function registerDocuments(add, { rag }) {
  const p = "/api/v1/market";
  add("get", p + "/documents", (req) => ({ items: rag.list(req.user) }));
  add(
    "post",
    p + "/documents",
    (req, b) => rag.upload(req.user, b),
    UploadDocument,
  );
  add("get", p + "/documents/:document_id", (req) =>
    rag.documentPreview(
      req.user,
      z.string().uuid().parse(req.params.document_id),
    ),
  );
  add("delete", p + "/documents/:document_id", (req) =>
    rag.remove(req.user, z.string().uuid().parse(req.params.document_id)),
  );
  add("post", p + "/documents/:document_id/index", (req) =>
    rag.index(req.user, z.string().uuid().parse(req.params.document_id)),
  );
  add(
    "post",
    p + "/documents/search",
    (req, b) => rag.search(req.user, b),
    DocumentSearch,
  );
  add(
    "post",
    p + "/documents/chat",
    (req, b) => rag.chat(req.user, b),
    DocumentChat,
  );
  add("get", p + "/conversations", (req) => ({
    items: rag.listConversations(req.user),
  }));
  add("get", p + "/conversations/:conversation_id", (req) => ({
    messages: rag.messages(
      req.user,
      z.string().uuid().parse(req.params.conversation_id),
    ),
  }));
  add("delete", p + "/conversations/:conversation_id", (req) =>
    rag.deleteConversation(
      req.user,
      z.string().uuid().parse(req.params.conversation_id),
    ),
  );
}
