import mongoose, { Schema } from "mongoose";

export const TASK_STATUSES = ["Pending", "In progress", "Completed"] as const;

const schema = new Schema({
  title: { type: String, required: true, trim: true, maxlength: 120 },
  description: { type: String, trim: true, maxlength: 2000, default: "" },
  assignee: { type: Schema.Types.ObjectId, ref: "Employee", required: true },
  assignedBy: { type: Schema.Types.ObjectId, ref: "Employee", required: true },
  status: { type: String, enum: TASK_STATUSES, default: "Pending", required: true },
  scheduledAt: Date,
}, { timestamps: true });

schema.index({ assignee: 1, updatedAt: -1 });
schema.index({ assignedBy: 1, updatedAt: -1 });

export default mongoose.model("EmployeeTask", schema);
