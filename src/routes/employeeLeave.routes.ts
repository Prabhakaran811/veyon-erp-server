
import { Router } from "express";

import {
  createEmployeeLeave,
  getAllEmployeeLeaves,
  getEmployeeLeaveById,
  getEmployeeLeaveHistory,
  getMonthlyEmployeeLeaveReport,
  updateEmployeeLeave,
  deleteEmployeeLeave,
  markAttendance,
  getTodayAttendance,
} from "../controllers/employeeLeave.controller";

const router = Router();

// Create leave record
router.post("/", createEmployeeLeave);

// Monthly report
router.get("/monthly", getMonthlyEmployeeLeaveReport);

// Employee leave history
router.get("/employee/:employeeId", getEmployeeLeaveHistory);

// Get all leave records
router.get("/", getAllEmployeeLeaves);

// Get leave by ID
router.get("/:id", getEmployeeLeaveById);

// Update leave
router.put("/:id", updateEmployeeLeave);

// Permanently delete leave
router.delete("/:id", deleteEmployeeLeave);


router.post("/attendance/mark", markAttendance);

router.get("/attendance/today", getTodayAttendance);

export default router;
