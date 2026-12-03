import { createHash, timingSafeEqual } from "node:crypto";
import { Router, type ErrorRequestHandler, type RequestHandler } from "express";
import { z } from "zod";
import WorkHoliday from "../models/workHoliday.model";
import { indiaDateKey } from "../services/attendanceAbsence.service";

const router = Router();
const dateSchema = z.iso.date();
const holidaySchema = z.object({ name: z.string().trim().min(1).max(100) });
const digest = (value: string) => createHash("sha256").update(value).digest();

const requireCalendarAdmin: RequestHandler = (req, res, next) => {
  const key = process.env.WORK_CALENDAR_ADMIN_KEY;
  if (!key || key.length < 32) {
    res.status(503).json({ success: false, message: "Holiday editing is unavailable." });
    return;
  }
  if (!timingSafeEqual(digest(req.get("X-Calendar-Admin-Key") ?? ""), digest(key))) {
    res.status(403).json({ success: false, message: "A valid calendar admin key is required." });
    return;
  }
  next();
};

router.get("/", async (req, res) => {
  const month = req.query.month;
  if (typeof month !== "string" || !dateSchema.safeParse(`${month}-01`).success) {
    res.status(400).json({ success: false, message: "Enter a month in YYYY-MM format." });
    return;
  }
  const data = await WorkHoliday.find({ date: { $gte: `${month}-01`, $lte: `${month}-31` } })
    .select("date name -_id").sort({ date: 1 }).lean();
  res.json({ success: true, data });
});

router.put("/holidays/:date", requireCalendarAdmin, async (req, res) => {
  const date = dateSchema.safeParse(req.params.date);
  const holiday = holidaySchema.safeParse(req.body);
  if (!date.success || !holiday.success) {
    res.status(400).json({ success: false, message: "Enter a valid date and a holiday name of 1–100 characters." });
    return;
  }
  if (new Date(date.data).getUTCDay() === 0) {
    res.status(400).json({ success: false, message: "Sunday is already a weekly day off." });
    return;
  }
  if (date.data < indiaDateKey(new Date())) {
    res.status(409).json({ success: false, message: "Closed attendance days cannot be changed." });
    return;
  }
  await WorkHoliday.findOneAndUpdate({ date: date.data }, holiday.data, {
    upsert: true,
    runValidators: true,
  });
  res.json({ success: true });
});

router.delete("/holidays/:date", requireCalendarAdmin, async (req, res) => {
  const date = dateSchema.safeParse(req.params.date);
  if (!date.success) {
    res.status(400).json({ success: false, message: "Enter a valid date." });
    return;
  }
  if (date.data < indiaDateKey(new Date())) {
    res.status(409).json({ success: false, message: "Closed attendance days cannot be changed." });
    return;
  }
  await WorkHoliday.deleteOne({ date: date.data });
  res.json({ success: true });
});

const handleCalendarError: ErrorRequestHandler = (_error, _req, res, _next) => {
  res.status(500).json({ success: false, message: "Could not access the work calendar." });
};

router.use(handleCalendarError);

export default router;
