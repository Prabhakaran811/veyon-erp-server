import { createHash, timingSafeEqual } from "node:crypto";
import { Router, type ErrorRequestHandler, type RequestHandler } from "express";
import { listEmployeeTasks } from "../controllers/employeeTask.controller";

const router = Router();
const digest = (value: string) => createHash("sha256").update(value).digest();
const requireTaskAdmin: RequestHandler = (req, res, next) => {
  res.set("Cache-Control", "no-store");
  const key = process.env.EMPLOYEE_TASK_ADMIN_KEY;
  if (!key || key.length < 32) {
    res.status(503).json({ message: "Employee Tasks access has not been configured." });
    return;
  }
  if (!timingSafeEqual(digest(req.get("X-Employee-Task-Admin-Key") ?? ""), digest(key))) {
    res.status(403).json({ message: "A valid employee task admin key is required." });
    return;
  }
  next();
};

router.get("/", requireTaskAdmin, listEmployeeTasks);

const handleError: ErrorRequestHandler = (_error, _req, res, _next) => {
  res.status(500).json({ message: "Could not load employee tasks." });
};
router.use(handleError);

export default router;
