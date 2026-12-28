import "../src/infrastructure/environment.js";
import path from "node:path";
import { connect } from "../src/infrastructure/sqlite.js";
import { ROOT } from "../src/infrastructure/environment.js";
import { Auth } from "../src/auth/service.js";

const email = (process.argv[2] || "").trim().toLowerCase();
if (!email || email.length > 254 || !email.includes("@")) {
  console.error(
    "Usage: npm --prefix backend run recover-account -- owner@example.com",
  );
  process.exitCode = 1;
} else {
  const db = connect(
    process.env.DESK_MARKET_DB || path.join(ROOT, "var", "markets.sqlite3"),
  );
  try {
    const user = db.get(
      "SELECT id FROM users WHERE email=? AND active=1",
      email,
    );
    if (!user) throw new Error("Active account not found.");
    const auth = new Auth(db),
      url = auth.resetLink(user.id);
    auth.audit(user.id, "auth.local_recovery_created");
    console.log(
      "Local account recovery link (single use; expires in 20 minutes):",
    );
    console.log(url);
    console.log(
      "Keep this link private. Open it in your browser to set a new password.",
    );
  } catch (error) {
    console.error(
      error.message === "Active account not found."
        ? error.message
        : "Recovery could not start. Create the account first and check the database path.",
    );
    process.exitCode = 1;
  } finally {
    db.close();
  }
}
