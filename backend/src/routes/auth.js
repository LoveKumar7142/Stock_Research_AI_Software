import { z } from "zod";

const Password = z.string().min(12, "Use at least 12 characters.").max(128);
const Email = z.string().trim().toLowerCase().email().max(254);
const Credentials = z.strictObject({
  email: Email,
  password: z.string().min(1).max(128),
});
const Registration = z.strictObject({
  email: Email,
  password: Password,
  name: z.string().trim().min(1).max(100),
  bootstrap_token: z.string().max(200).optional(),
});
const ChangePassword = z.strictObject({
  current_password: z.string().min(1).max(128),
  password: Password,
});

export function registerAuth(add, auth) {
  const prefix = "/api/v1/market/auth";
  add("get", prefix + "/session", (req) => {
    const identity = auth.session(req);
    return {
      user: identity?.user || null,
      csrf: identity?.csrf || null,
      needs_setup: auth.db.get("SELECT COUNT(*) AS n FROM users").n === 0,
      owner_setup_available:
        Boolean(process.env.DESK_BOOTSTRAP_TOKEN) && auth.ownerSetupAvailable(),
    };
  });
  add(
    "post",
    prefix + "/register",
    (req, b, res) => auth.register(req, b, res),
    Registration,
  );
  add(
    "post",
    prefix + "/login",
    (req, b, res) => auth.login(req, b, res),
    Credentials,
  );
  add("post", prefix + "/logout", (req, _, res) => auth.logout(req, res));
  add(
    "post",
    prefix + "/password",
    (req, b, res) => {
      auth.rate("password-change:" + req.user.id, 8);
      return auth.bounded(() => auth.change(req.user, b, res));
    },
    ChangePassword,
  );
  add(
    "post",
    prefix + "/forgot",
    (req, b) => auth.forgot(req, b.email),
    z.strictObject({ email: Email }),
  );
  add(
    "post",
    prefix + "/reset",
    (req, b) => {
      auth.rate("reset:" + req.ip, 12);
      return auth.bounded(() => auth.reset(b.token, b.password));
    },
    z.strictObject({
      token: z.string().regex(/^[a-f0-9]{64}$/),
      password: Password,
    }),
  );
}
