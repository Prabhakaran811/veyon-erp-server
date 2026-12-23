import jwt from "jsonwebtoken";
import bcrypt from "bcrypt";
import { randomBytes } from "node:crypto";
import { Router, type ErrorRequestHandler, type RequestHandler } from "express";
import { Types } from "mongoose";
import { z } from "zod";
import Employee from "../models/employee.model";
import EmployeeSession from "../models/employeeSession.model";
import EmployeeTask, { TASK_STATUSES } from "../models/employeeTask.model";
import { markAttendance } from "../controllers/employeeLeave.controller";
import { applyShiftAction, getWorkShift, SHIFT_ACTIONS, ShiftConflict } from "../services/workShift.service";
import { mobilePassword, mobileUsername } from "../services/employeeCredentials.service";
import { employeeTravelRoutes } from "./travelVisit.routes";
import { employeeInventoryRoutes } from "./inventory.routes";

const router = Router();
const objectId = z.string().regex(/^[a-f\d]{24}$/i);
const loginSchema = z.object({
  username: mobileUsername,
  password: mobilePassword,
});
const taskSchema = z.object({
  title: z.string().trim().min(1).max(120),
  description: z.string().trim().max(2000).default(""),
  assignee: objectId.optional(),
  scheduledAt: z.iso.datetime().optional(),
});
const audience = "veyon-employee-workspace";
const employeeFields = "employeeCode employeeName department designation";
const choices = "_id employeeCode employeeName";
const dummyHash = bcrypt.hashSync(randomBytes(32).toString("hex"), 12);
const loginWindows = new Map<string, { count: number; expires: number }>();
const windowMs = 15 * 60_000;

function allowLogin(ip: string, username: string) {
  const now = Date.now();
  for (const [key, value] of loginWindows) {
    if (value.expires <= now) loginWindows.delete(key);
  }
  const keys = [{ key: `ip:${ip}`, limit: 60 }, { key: `username:${username}`, limit: 10 }];
  if (loginWindows.size >= 10_000 || keys.some(({ key, limit }) => (loginWindows.get(key)?.count ?? 0) >= limit)) {
    return false;
  }
  for (const { key } of keys) {
    const entry = loginWindows.get(key) ?? { count: 0, expires: now + windowMs };
    entry.count++;
    loginWindows.set(key, entry);
  }
  return true;
}

const sessionSecret = () => {
  const secret = process.env.EMPLOYEE_SESSION_SECRET;
  return secret && secret.length >= 32 ? secret : undefined;
};

router.post("/login", async (req, res) => {
  res.set("Cache-Control", "no-store");
  const secret = sessionSecret();
  if (!secret) {
    res.status(503).json({ message: "Employee sign-in is unavailable." });
    return;
  }
  const input = loginSchema.safeParse(req.body);
  if (!input.success) {
    res.status(400).json({ message: "Enter your employee username and password." });
    return;
  }
  const { username, password } = input.data;
  if (!allowLogin(req.ip ?? "unknown", username)) {
    res.status(429).json({ message: "Too many sign-in attempts. Try again in 15 minutes." });
    return;
  }
  const employee = await Employee.findOne({ mobileUsername: username, employmentStatus: "Active" })
    .select(`${employeeFields} +mobilePasswordHash +mobileSessionVersion`).lean();
  const matches = await bcrypt.compare(password, employee?.mobilePasswordHash ?? dummyHash);
  if (!employee?.mobilePasswordHash || !employee.mobileSessionVersion || !matches) {
    res.status(401).json({ message: "Invalid username or password." });
    return;
  }
  const session = await EmployeeSession.create({ employee: employee._id });
  const token = jwt.sign({ version: employee.mobileSessionVersion }, secret, {
    algorithm: "HS256", subject: String(employee._id), audience, jwtid: String(session._id),
  });
  const { _id, employeeCode, employeeName, department, designation } = employee;
  res.json({ data: { token, employee: { _id, employeeCode, employeeName, department, designation } } });
});

const requireEmployee: RequestHandler = async (req, res, next) => {
  const secret = sessionSecret();
  const authorization = req.get("Authorization");
  if (!secret || !authorization?.startsWith("Bearer ")) {
    res.status(401).json({ message: "Sign in to continue." });
    return;
  }
  let employeeId: string;
  let version: string;
  let sessionId: string | undefined;
  try {
    const claims = jwt.verify(authorization.slice(7), secret, { audience, algorithms: ["HS256"] });
    if (typeof claims === "string" || !claims.sub || !objectId.safeParse(claims.sub).success ||
        typeof claims.version !== "string" ||
        (claims.jti ? !objectId.safeParse(claims.jti).success : typeof claims.exp !== "number")) {
      throw new Error("Invalid employee session");
    }
    employeeId = claims.sub;
    version = claims.version;
    sessionId = claims.jti;
  } catch {
    res.status(401).json({ message: "Your session has expired. Sign in again." });
    return;
  }
  const [employee, activeSession] = await Promise.all([
    Employee.exists({ _id: employeeId, employmentStatus: "Active", mobileSessionVersion: version }),
    sessionId ? EmployeeSession.exists({ _id: sessionId, employee: employeeId }) : true,
  ]);
  if (!employee || !activeSession) {
    res.status(401).json({ message: "Your session has expired. Sign in again." });
    return;
  }
  res.locals.employeeId = employee._id;
  res.locals.employeeSessionId = sessionId;
  next();
};

router.use(requireEmployee);
router.use("/travel-visits", employeeTravelRoutes);
router.use("/inventory", employeeInventoryRoutes);

router.post("/logout", async (_req, res) => {
  const sessionId = res.locals.employeeSessionId as string | undefined;
  if (sessionId) {
    await EmployeeSession.deleteOne({ _id: sessionId, employee: res.locals.employeeId });
  }
  res.sendStatus(204);
});

router.post("/attendance", (req, res) => {
  req.body = { employeeId: String(res.locals.employeeId) };
  return markAttendance(req, res);
});

router.get("/shift", async (_req, res) => {
  res.set("Cache-Control", "no-store").json({
    data: await getWorkShift(res.locals.employeeId as Types.ObjectId, new Date()),
  });
});

router.post("/shift", async (req, res) => {
  const action = z.enum(SHIFT_ACTIONS).safeParse(req.body?.action);
  if (!action.success) {
    res.status(400).json({ message: "Choose a valid shift action." });
    return;
  }
  const employee = res.locals.employeeId as Types.ObjectId;
  try {
    await applyShiftAction(employee, action.data, new Date());
  } catch (error) {
    if (!(error instanceof ShiftConflict)) throw error;
    res.status(409).json({ message: error.message, data: await getWorkShift(employee, new Date()) });
    return;
  }
  res.json({ data: await getWorkShift(employee, new Date()) });
});

router.get("/tasks", async (_req, res) => {
  const employeeId = res.locals.employeeId as Types.ObjectId;
  const reports = await Employee.find({ reportingManager: employeeId, employmentStatus: "Active" })
    .select(choices).sort({ employeeName: 1 }).lean();
  const tasks = await EmployeeTask.find({
    assignee: { $in: [employeeId, ...reports.map((report) => report._id)] },
  }).sort({ updatedAt: -1 }).populate("assignee assignedBy", choices).lean();
  res.json({ data: { reports, tasks } });
});

router.post("/tasks", async (req, res) => {
  const employeeId = res.locals.employeeId as Types.ObjectId;
  const input = taskSchema.safeParse(req.body);
  if (!input.success) {
    res.status(400).json({ message: "Enter a task title and a valid assignee." });
    return;
  }
  const assignee = input.data.assignee ?? String(employeeId);
  if (input.data.scheduledAt && assignee !== String(employeeId)) {
    res.status(400).json({ message: "Use personal scheduling for your own tasks." });
    return;
  }
  if (assignee !== String(employeeId) && !await Employee.exists({
    _id: assignee, reportingManager: employeeId, employmentStatus: "Active",
  })) {
    res.status(403).json({ message: "You can assign tasks to your active direct reports only." });
    return;
  }
  const task = await EmployeeTask.create({
    title: input.data.title, description: input.data.description, assignee, assignedBy: employeeId,
    scheduledAt: input.data.scheduledAt,
  });
  await task.populate("assignee assignedBy", choices);
  res.status(201).json({ data: task });
});

router.patch("/tasks/:id/status", async (req, res) => {
  const id = objectId.safeParse(req.params.id);
  const status = z.enum(TASK_STATUSES).safeParse(req.body?.status);
  if (!id.success || !status.success) {
    res.status(400).json({ message: "Provide a valid task and status." });
    return;
  }
  const task = await EmployeeTask.findOneAndUpdate(
    { _id: id.data, assignee: res.locals.employeeId }, { $set: { status: status.data } },
    { new: true, runValidators: true },
  ).populate("assignee assignedBy", choices);
  if (!task) {
    res.status(404).json({ message: "Task not found." });
    return;
  }
  res.json({ data: task });
});

const handleError: ErrorRequestHandler = (_error, _req, res, _next) => {
  res.status(500).json({ message: "Could not complete the employee request." });
};
router.use(handleError);

export default router;
