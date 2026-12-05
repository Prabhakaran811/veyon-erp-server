import type { RequestHandler } from "express";
import { z } from "zod";
import EmployeeTask, { TASK_STATUSES } from "../models/employeeTask.model";

const PAGE_SIZE = 25;
const filters = z.object({
  status: z.enum(TASK_STATUSES).optional(),
  page: z.string().regex(/^[1-9][0-9]{0,5}$/).default("1").transform(Number),
});

export const listEmployeeTasks: RequestHandler = async (req, res) => {
  const parsed = filters.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ message: "Provide a valid task status and page number." });
    return;
  }

  const { status, page } = parsed.data;
  const query = status ? { status } : {};
  const [tasks, total] = await Promise.all([
    EmployeeTask.find(query)
      .select("title description assignee assignedBy status scheduledAt createdAt updatedAt")
      .sort({ updatedAt: -1, _id: -1 })
      .skip((page - 1) * PAGE_SIZE)
      .limit(PAGE_SIZE)
      .populate("assignee assignedBy", "employeeCode employeeName")
      .lean(),
    EmployeeTask.countDocuments(query),
  ]);

  res.json({ data: { tasks, page, pageSize: PAGE_SIZE, total } });
};
