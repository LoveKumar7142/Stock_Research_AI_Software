import path from "node:path";
import {
  legacyOwner,
  openWorkspaceStore,
  migrateWorkspaceReplay,
} from "./workspace-storage.js";
import { Market } from "../market/service.js";
import { Automation } from "../brokers/automation.js";
import { Brokers } from "../brokers/service.js";
import { AI } from "../ai/research.js";
import { Replay } from "../replay/service.js";
import { ROOT } from "../infrastructure/environment.js";

export class Workspaces {
  constructor(globalMarket, auth, options = {}) {
    this.global = globalMarket;
    this.auth = auth;
    this.options = options;
    this.entries = new Map();
    this.directory =
      options.workspaceRoot ||
      process.env.DESK_WORKSPACE_ROOT ||
      path.join(
        path.dirname(
          globalMarket.store.filename === ":memory:"
            ? path.join(ROOT, "var", "markets.sqlite3")
            : path.resolve(globalMarket.store.filename),
        ),
        "workspaces",
      );
  }
  get(user) {
    if (this.entries.has(user.id)) return this.entries.get(user.id);
    if (!/^[a-f0-9-]{36}$/.test(user.id))
      throw new Error("Invalid authenticated workspace identity.");
    if (this.global.store.filename === ":memory:")
      throw new Error(
        "Authenticated workspaces require a file-backed market database.",
      );
    const owner = legacyOwner(this.global.store);
    const db = openWorkspaceStore(
      path.join(this.directory, user.id + ".sqlite3"),
      this.global.store.filename,
      owner === user.id,
    );
    const market = new Market(db);
    market.replayEnabled = this.global.replayEnabled;
    const status = market.status.bind(market);
    market.status = () => ({ ...status(), job: { ...this.global.job } });
    // Broker environment credentials belong only to the original administrator.
    const automation = new Automation(market);
    const tokenFor = automation.tokenFor.bind(automation);
    automation.tokenFor = (broker) =>
      automation.tokens.get(broker) ||
      (owner === user.id ? tokenFor(broker) : null);
    const brokers = new Brokers(market, automation.accountTokens),
      ai = new AI(market, this.options.fetcher);
    ai.reserve = (kind) => this.auth.reserve(user.id, kind);
    ai.recordUsage = (usage) => this.auth.usage(user.id, usage);
    const workspace = { user, db, market, automation, brokers, ai };
    Object.defineProperty(workspace, "replay", {
      get: () => this.getReplay(user),
    });
    this.entries.set(user.id, workspace);
    return workspace;
  }
  getReplay(user) {
    if (!this.globalReplay) return undefined;
    const workspace = this.entries.get(user.id);
    if (workspace._replay) return workspace._replay;
    const replay = new Replay(
      path.join(this.directory, user.id + ".replay.sqlite3"),
    );
    migrateWorkspaceReplay(
      workspace.db,
      replay.db,
      this.globalReplay.db,
      legacyOwner(this.global.store) === user.id,
    );
    workspace._replay = replay;
    return replay;
  }
  tickReplay() {
    for (const entry of this.entries.values()) entry._replay?.tick();
  }
  monitor() {
    if (this.monitorPending) return this.monitorPending;
    this.monitorPending = this.monitorAll().finally(() => {
      this.monitorPending = null;
    });
    return this.monitorPending;
  }
  async monitorAll() {
    const users = this.global.store.all(
      "SELECT id,name,email,role,active FROM users WHERE active=1",
    );
    for (const user of users) {
      if (this.stopped) break;
      await this.get(user).automation.monitor();
      if (this.globalReplay) this.getReplay(user);
    }
  }
  async close() {
    this.stopped = true;
    await this.monitorPending;
    for (const entry of this.entries.values()) {
      await entry.automation.pending;
      entry._replay?.db.close();
      entry.db.close();
    }
    this.entries.clear();
  }
}
