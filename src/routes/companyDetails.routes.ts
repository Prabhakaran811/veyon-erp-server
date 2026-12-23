import { createHash, timingSafeEqual } from "node:crypto";
import { Router, type ErrorRequestHandler, type RequestHandler } from "express";
import { z } from "zod";
import CompanyDetails from "../models/companyDetails.model";

const router = Router();
const profileId = "billing";
const field = (max: number) => z.string().trim().max(max);
const profile = z.strictObject({
  name: field(150).min(1),
  address: field(400).min(1),
  pincode: field(12),
  phone: field(40),
  email: field(150).refine((value) => !value || z.email().safeParse(value).success, "Enter a valid email"),
  gstin: field(24),
  pan: field(20),
  cin: field(32),
  state: field(100),
  stateCode: field(8),
  jurisdiction: field(100),
  bank: z.strictObject({
    accountName: field(150),
    name: field(150),
    accountNo: field(40),
    branch: field(150),
    ifsc: field(24),
    upi: field(150),
  }),
});

const digest = (value: string) => createHash("sha256").update(value).digest();
export const requireCompanyAdmin: RequestHandler = (req, res, next) => {
  const key = process.env.COMPANY_DETAILS_ADMIN_KEY;
  if (!key || key.length < 32) {
    res.status(503).json({ success: false, message: "Company details editing is unavailable. Configure the server admin key." });
    return;
  }
  if (!timingSafeEqual(digest(req.get("X-Company-Admin-Key") ?? ""), digest(key))) {
    res.status(403).json({ success: false, message: "A valid company details admin key is required." });
    return;
  }
  next();
};

router.get("/", async (_req, res) => {
  const data = await CompanyDetails.findById(profileId).select("-_id -__v -createdAt -updatedAt").lean();
  res.set("Cache-Control", "no-store").json({ success: true, data });
});

router.put("/", requireCompanyAdmin, async (req, res) => {
  const parsed = profile.safeParse(req.body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    res.status(400).json({ success: false, message: `${issue.path.join(".") || "Company details"}: ${issue.message}` });
    return;
  }
  await CompanyDetails.findOneAndUpdate(
    { _id: profileId },
    { $set: parsed.data },
    { upsert: true, runValidators: true },
  );
  res.json({ success: true, data: parsed.data });
});

router.delete("/", requireCompanyAdmin, async (_req, res) => {
  await CompanyDetails.deleteOne({ _id: profileId });
  res.json({ success: true, data: null });
});

const handleError: ErrorRequestHandler = (_error, _req, res, _next) => {
  res.status(500).json({ success: false, message: "Could not access company details." });
};
router.use(handleError);

export default router;
