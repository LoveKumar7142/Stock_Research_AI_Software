import { readFileSync } from "node:fs";
import { Auth } from "../auth/service.js";
import { Workspaces } from "./workspaces.js";
import { RAG } from "../rag/service.js";
import { Jobs } from "../reports/service.js";
import { Tools } from "../mcp/service.js";
import { registerDocuments } from "../routes/documents.js";
import { registerMCP } from "../routes/mcp.js";
import { registerReports } from "../routes/reports.js";
import { registerAccount } from "../routes/account.js";
import { registerAdmin } from "../routes/admin.js";
import { registerAuth } from "../routes/auth.js";

export class Platform {
  constructor(globalMarket, options = {}) {
    this.db = globalMarket.store;
    this.db.db.exec(
      readFileSync(new URL("../data/platform.sql", import.meta.url), "utf8"),
    );
    this.auth = new Auth(this.db);
    this.workspaces = new Workspaces(globalMarket, this.auth, options);
    this.rag = new RAG(this.db, this.auth, this.workspaces, options.fetcher);
    this.jobs = new Jobs(
      this.db,
      this.auth,
      this.workspaces,
      this.rag,
      globalMarket,
    );
    this.tools = new Tools(
      this.db,
      this.auth,
      this.workspaces,
      this.rag,
      this.jobs,
    );
    if (options.recoverIndexing !== false)
      this.db.run(
        "UPDATE documents SET status='keyword_ready',issue='Indexing was interrupted. Retry semantic indexing.' WHERE status='indexing'",
      );
  }
  register(add) {
    registerAuth(add, this.auth);
    registerDocuments(add, this);
    registerMCP(add, this);
    registerReports(add, this);
    registerAccount(add, this);
    registerAdmin(add, this);
  }
  async close() {
    this.jobs.stopped = true;
    await this.jobs.pending;
    await this.workspaces.close();
  }
}
