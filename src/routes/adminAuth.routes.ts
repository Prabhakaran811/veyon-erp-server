import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { Router, type Request, type RequestHandler } from "express";
import jwt from "jsonwebtoken";
import { z } from "zod";

const router = Router();
const audience = "veyon-erp-admin";
const loginSchema = z.object({ username: z.string().max(100), password: z.string().max(256) });
const digest = (value: string) => createHash("sha256").update(value).digest();

const localSigningSecret = randomBytes(32);
const loopbackAddresses = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
const localHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);
const localOrigins = new Set(["http://localhost:5173", "http://127.0.0.1:5173", "http://[::1]:5173"]);

function adminCredentials(req: Request) {
  const secret = process.env.ERP_ADMIN_SESSION_SECRET;
  const password = process.env.ERP_ADMIN_PASSWORD;
  if (secret || password) {
    return secret && secret.length >= 32 && password && password.length >= 16 && password.length <= 256
      ? { secret, password }
      : undefined;
  }
  const origin = req.get("Origin");
  if (process.env.NODE_ENV === "development" && localHosts.has(req.hostname) &&
      loopbackAddresses.has(req.socket.remoteAddress ?? "") &&
      (!origin || localOrigins.has(origin)) && !req.get("X-Forwarded-For")) {
    return { secret: localSigningSecret, password: "admin123" };
  }
  return undefined;
}

router.post("/login", (req, res) => {
  res.set("Cache-Control", "no-store");
  const admin = adminCredentials(req);
  if (!admin) {
    res.status(503).json({ message: "ERP admin sign-in is not configured." });
    return;
  }
  const credentials = loginSchema.safeParse(req.body);
  if (!credentials.success || credentials.data.username !== "admin" ||
      !timingSafeEqual(digest(credentials.data.password), digest(admin.password))) {
    res.status(401).json({ message: "Invalid username or password." });
    return;
  }
  const token = jwt.sign({ role: "ADMIN" }, admin.secret, {
    algorithm: "HS256", audience, subject: "erp-admin", expiresIn: "8h",
  });
  res.json({ token, user: { id: 1, username: "admin", name: "Administrator", role: "ADMIN" } });
});

export const requireErpAdmin: RequestHandler = (req, res, next) => {
  res.set("Cache-Control", "no-store");
  const admin = adminCredentials(req);
  const authorization = req.get("Authorization");
  if (admin && authorization?.startsWith("Bearer ")) {
    try {
      const claims = jwt.verify(authorization.slice(7), admin.secret, {
        audience, algorithms: ["HS256"], subject: "erp-admin",
      });
      if (typeof claims === "object" && claims.role === "ADMIN") {
        next();
        return;
      }
    } catch {
      // Invalid or expired sessions require a fresh sign-in.
    }
  }
  res.status(401).json({ message: "Sign in to the ERP as an administrator to view employee tasks." });
};

export default router;
