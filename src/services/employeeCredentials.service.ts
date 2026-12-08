import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import bcrypt from "bcrypt";
import type { Request, Response } from "express";
import { z } from "zod";

export const mobileUsername = z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9._-]{2,49}$/);
export const mobilePassword = z.string().min(8).max(72).refine((value) => Buffer.byteLength(value) <= 72);
const credentialsSchema = z.strictObject({ username: mobileUsername, password: mobilePassword });
const digest = (value: string) => createHash("sha256").update(value).digest();

export async function prepareEmployeeCredentials(req: Request, res: Response) {
  if (req.body.mobileCredentials === undefined) return {};
  const key = process.env.EMPLOYEE_PIN_ADMIN_KEY;
  if (!key || key.length < 32) {
    res.status(503).json({ message: "Employee credential management is not configured." });
    return null;
  }
  if (!timingSafeEqual(digest(req.get("X-Employee-Credentials-Admin-Key") ?? ""), digest(key))) {
    res.status(403).json({ message: "A valid employee credentials admin key is required." });
    return null;
  }
  const result = credentialsSchema.safeParse(req.body.mobileCredentials);
  if (!result.success) {
    res.status(400).json({ message: "Use a username of 3–50 letters, digits, dots, underscores or hyphens, and a password of at least 8 characters and at most 72 bytes." });
    return null;
  }
  return {
    mobileUsername: result.data.username,
    mobilePasswordHash: await bcrypt.hash(result.data.password, 12),
    mobileSessionVersion: randomUUID(),
  };
}
