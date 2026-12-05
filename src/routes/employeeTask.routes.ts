import { Router, type ErrorRequestHandler } from "express";
import { listEmployeeTasks } from "../controllers/employeeTask.controller";
import { requireErpAdmin } from "./adminAuth.routes";

const router = Router();
router.get("/", requireErpAdmin, listEmployeeTasks);

const handleError: ErrorRequestHandler = (_error, _req, res, _next) => {
  res.status(500).json({ message: "Could not load employee tasks." });
};
router.use(handleError);

export default router;
