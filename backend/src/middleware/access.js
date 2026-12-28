import { routeAccess } from "../routes/policy.js";

export function workspaceAccess(platform, requestScope) {
  return (req, _res, next) => {
    if (!platform) return next();
    const access = routeAccess(req.method, req.originalUrl.split("?")[0]);
    if (access === "public") return next();
    try {
      if (access === "mcp") {
        const identity = platform.auth.access(req);
        req.user = identity.user;
      } else {
        const publicRead =
          access === "guest-read" && req.query.view !== "watchlist";
        const publicScan =
          access === "guest-scan" &&
          (req.body?.scope === undefined || req.body.scope === "all");
        if ((publicRead || publicScan) && !platform.auth.session(req)) {
          platform.auth.rate("guest-market:" + req.ip, 900);
          return next();
        }
        platform.auth.requireUser(req);
      }
      platform.auth.rate("api:" + req.user.id, 900);
      const workspace = platform.workspaces.get(req.user);
      req.workspace = workspace;
      return requestScope.run(workspace, next);
    } catch (error) {
      next(error);
    }
  };
}
