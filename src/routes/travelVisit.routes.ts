import { createHash, timingSafeEqual } from "node:crypto";
import { Router, type ErrorRequestHandler, type RequestHandler } from "express";
import { z } from "zod";
import TravelVisit from "../models/travelVisit.model";
import Project from "../models/project.model";
import { indiaDateKey } from "../services/attendanceAbsence.service";

export const employeeTravelRoutes = Router();
export const adminTravelRoutes = Router();
const pageSize = 20;
const text = (max: number) => z.string().trim().min(1).max(max);
const money = z.string().regex(/^\d{1,7}(?:\.\d{1,2})?$/).transform((value) => {
  const [rupees, paise = ""] = value.split(".");
  return Number(rupees) * 100 + Number(paise.padEnd(2, "0"));
}).refine((value) => value > 0);
const date = z.iso.date();
const paymentDate = date.refine((value) => value <= indiaDateKey(new Date()));
const visitSchema = z.object({ destination: text(150), purpose: text(500), fromDate: date, toDate: date, projectCode: z.string().trim().toUpperCase().max(50).optional() })
  .refine(({ fromDate, toDate }) => fromDate <= toDate);
const claimSchema = z.object({ expenses: z.array(z.object({
  category: z.enum(["Travel", "Fuel", "Toll", "Meals", "Stay", "Other"]),
  description: text(300),
  amount: money,
  receiptReference: z.string().trim().max(150).optional(),
})).max(30) });
const transferSchema = z.object({ date: paymentDate, reference: text(150) });
const advanceSchema = transferSchema.extend({ amount: money });
const settlementSchema = z.object({ date: paymentDate, reference: text(150).optional(), expectedBalancePaise: z.number().int() });
const pageSchema = z.string().regex(/^[1-9]\d{0,5}$/).default("1").transform(Number);
const objectId = z.string().regex(/^[a-f\d]{24}$/i);
const digest = (value: string) => createHash("sha256").update(value).digest();

adminTravelRoutes.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  const key = process.env.TRAVEL_EXPENSE_ADMIN_KEY;
  if (!key || key.length < 32) {
    res.status(503).json({ message: "Travel expense administration is not configured." });
    return;
  }
  if (!timingSafeEqual(digest(req.get("X-Travel-Admin-Key") ?? ""), digest(key))) {
    res.status(403).json({ message: "A valid travel expense admin key is required." });
    return;
  }
  next();
});

function listVisits(admin: boolean): RequestHandler {
  return async (req, res) => {
    const page = pageSchema.safeParse(req.query.page);
    if (!page.success) {
      res.status(400).json({ message: "Invalid page." });
      return;
    }
    const filter = admin ? {} : { employee: res.locals.employeeId };
    const query = TravelVisit.find(filter).sort({ createdAt: -1, _id: -1 })
      .skip((page.data - 1) * pageSize).limit(pageSize + 1);
    if (admin) query.populate("employee", "employeeCode employeeName");
    const rows = await query.lean();
    res.set("Cache-Control", "no-store").json({ data: rows.slice(0, pageSize), hasMore: rows.length > pageSize });
  };
}

employeeTravelRoutes.get("/", listVisits(false));
adminTravelRoutes.get("/", listVisits(true));

employeeTravelRoutes.post("/", async (req, res) => {
  const input = visitSchema.safeParse(req.body);
  if (!input.success) {
    res.status(400).json({ message: "Enter a destination, purpose, and valid visit dates." });
    return;
  }
  const project = input.data.projectCode ? await Project.exists({ projectCode: input.data.projectCode }) : null;
  if (input.data.projectCode && !project) {
    res.status(400).json({ message: "Enter an existing project code or leave the project field blank." });
    return;
  }
  const visit = await TravelVisit.create({ ...input.data, project: project?._id, employee: res.locals.employeeId });
  res.status(201).json({ data: visit });
});

employeeTravelRoutes.post("/:id/submit", async (req, res) => {
  const id = objectId.safeParse(req.params.id);
  const input = claimSchema.safeParse(req.body);
  if (!id.success || !input.success) {
    res.status(400).json({ message: "Check the expense categories, descriptions and rupee amounts. Add up to 30 expenses." });
    return;
  }
  const expenses = input.data.expenses.map(({ amount, ...expense }) => ({ ...expense, amountPaise: amount }));
  const expensePaise = expenses.reduce((total, expense) => total + expense.amountPaise, 0);
  const visit = await TravelVisit.findOneAndUpdate(
    { _id: id.data, employee: res.locals.employeeId, status: "Draft" },
    { $set: { status: "Submitted", expenses, expensePaise, submittedAt: new Date() }, $unset: { reviewNote: 1 } },
    { new: true },
  );
  if (!visit) {
    res.status(409).json({ message: "This visit is unavailable or has already been submitted." });
    return;
  }
  res.json({ data: visit });
});

adminTravelRoutes.post("/:id/advance", async (req, res) => {
  const id = objectId.safeParse(req.params.id);
  const input = advanceSchema.safeParse(req.body);
  if (!id.success || !input.success) {
    res.status(400).json({ message: "Enter a positive advance amount, payment date and reference." });
    return;
  }
  const { amount, date, reference } = input.data;
  const visit = await TravelVisit.findOneAndUpdate(
    { _id: id.data, status: { $in: ["Draft", "Submitted"] }, "advances.reference": { $ne: reference }, "advances.29": { $exists: false } },
    { $inc: { advancePaise: amount }, $push: { advances: { amountPaise: amount, date, reference, recordedAt: new Date() } } },
  );
  if (!visit) {
    res.status(409).json({ message: "Advance could not be recorded. The visit may be approved, the reference already used, or the 30-advance limit reached." });
    return;
  }
  res.sendStatus(204);
});

adminTravelRoutes.post("/:id/review", async (req, res) => {
  const id = objectId.safeParse(req.params.id);
  const input = z.discriminatedUnion("decision", [
    z.object({ decision: z.literal("approve") }),
    z.object({ decision: z.literal("return"), note: text(500) }),
  ]).safeParse(req.body);
  if (!id.success || !input.success) {
    res.status(400).json({ message: "Choose a review decision and add a note if returning the claim." });
    return;
  }
  const update = input.data.decision === "approve"
    ? { status: "Approved", approvedAt: new Date() }
    : { status: "Draft", reviewNote: input.data.note };
  const result = await TravelVisit.updateOne({ _id: id.data, status: "Submitted" }, { $set: update });
  if (!result.matchedCount) {
    res.status(409).json({ message: "Only a submitted visit can be reviewed." });
    return;
  }
  res.sendStatus(204);
});

adminTravelRoutes.post("/:id/settle", async (req, res) => {
  const id = objectId.safeParse(req.params.id);
  const input = settlementSchema.safeParse(req.body);
  if (!id.success || !input.success || (input.data.expectedBalancePaise && !input.data.reference)) {
    res.status(400).json({ message: "Enter a settlement date and a payment reference for any money transferred." });
    return;
  }
  const { date, reference, expectedBalancePaise } = input.data;
  const result = await TravelVisit.updateOne({
    _id: id.data, status: "Approved",
    $expr: { $eq: [{ $subtract: ["$expensePaise", "$advancePaise"] }, expectedBalancePaise] },
  }, { $set: {
    status: "Settled",
    settlement: { amountPaise: expectedBalancePaise, date, reference, recordedAt: new Date() },
  } });
  if (!result.matchedCount) {
    res.status(409).json({ message: "The visit is no longer eligible for this settlement. Refresh and check the balance." });
    return;
  }
  res.sendStatus(204);
});

const handleError: ErrorRequestHandler = (_error, _req, res, _next) => {
  res.status(500).json({ message: "Could not complete the travel expense request." });
};
adminTravelRoutes.use(handleError);
