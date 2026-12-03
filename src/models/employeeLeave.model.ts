
import mongoose, { Document, Schema } from "mongoose";

// -------------------- TYPES --------------------

export type LeaveType =
  | "Casual Leave"
  | "Sick Leave"
  | "Earned Leave"
  | "Unpaid Leave"
  | "Other";

export type LeaveDuration = "Full Day" | "Half Day";

export type RecordType = "Leave" | "Attendance";

export type AttendanceStatus = "Present" | "Absent";
export const SHIFT_PAUSE_KINDS = ["Break", "Lunch"] as const;
export type ShiftPauseKind = typeof SHIFT_PAUSE_KINDS[number];

export interface WorkShift {
  startedAt: Date;
  autoOutAt: Date;
  endedAt?: Date;
  closedAutomatically?: boolean;
  open: boolean;
  revision: number;
  pauses: { kind: ShiftPauseKind; startedAt: Date; endedAt?: Date }[];
}

const pauseSchema = new Schema({
  kind: { type: String, enum: SHIFT_PAUSE_KINDS, required: true },
  startedAt: { type: Date, required: true },
  endedAt: Date,
}, { _id: false });

const workShiftSchema = new Schema<WorkShift>({
  startedAt: { type: Date, required: true },
  autoOutAt: { type: Date, required: true },
  endedAt: Date,
  closedAutomatically: Boolean,
  open: { type: Boolean, required: true },
  revision: { type: Number, required: true },
  pauses: { type: [pauseSchema], default: [] },
}, { _id: false });

// -------------------- INTERFACE --------------------

export interface IEmployeeLeave extends Document {
  recordType: RecordType;

  employee: mongoose.Types.ObjectId;

  // Leave fields
  leaveType?: LeaveType;
  duration?: LeaveDuration;
  totalDays: number;

  // Common date fields
  fromDate: Date;
  toDate: Date;

  // Attendance fields
  status?: AttendanceStatus;
  markedAt?: Date;
  shift?: WorkShift;

  // Other fields
  reason?: string;
  remarks?: string;

  recordedBy?: mongoose.Types.ObjectId;

  createdAt?: Date;
  updatedAt?: Date;
}

// -------------------- SCHEMA --------------------

const employeeLeaveSchema = new Schema<IEmployeeLeave>(
  {
    // Record Type
    recordType: {
      type: String,
      enum: ["Leave", "Attendance"],
      default: "Leave",
      required: true,
    },

    // Employee Reference
    employee: {
      type: Schema.Types.ObjectId,
      ref: "Employee",
      required: true,
    },

    // Leave Type
    leaveType: {
      type: String,
      enum: [
        "Casual Leave",
        "Sick Leave",
        "Earned Leave",
        "Unpaid Leave",
        "Other",
      ],
      required: function (this: IEmployeeLeave): boolean {
        return this.recordType === "Leave";
      },
    },

    // From Date
    fromDate: {
      type: Date,
      required: true,
    },

    // To Date
    toDate: {
      type: Date,
      required: true,
    },

    // Leave Duration
    duration: {
      type: String,
      enum: ["Full Day", "Half Day"],
      default: "Full Day",
      required: function (this: IEmployeeLeave): boolean {
        return this.recordType === "Leave";
      },
    },

    // Total Days
    totalDays: {
      type: Number,
      min: 0.5,
      required: function (this: IEmployeeLeave): boolean {
        return (
          this.recordType === "Leave" ||
          this.recordType === "Attendance"
        );
      },
    },

    // Attendance Status
    status: {
      type: String,
      enum: ["Present", "Absent"],
      required: function (this: IEmployeeLeave): boolean {
        return this.recordType === "Attendance";
      },
    },

    // Attendance Marked Date
    markedAt: {
      type: Date,
      required: function (this: IEmployeeLeave): boolean {
        return this.recordType === "Attendance";
      },
    },
    shift: workShiftSchema,

    // Leave Reason
    reason: {
      type: String,
      trim: true,
    },

    // Remarks
    remarks: {
      type: String,
      trim: true,
    },

    // Created By
    recordedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
    },
  },
  {
    timestamps: true,
  }
);

employeeLeaveSchema.index({ employee: 1, fromDate: 1 }, {
  unique: true,
  partialFilterExpression: { "shift.startedAt": { $exists: true } },
});
employeeLeaveSchema.index({ employee: 1 }, {
  unique: true,
  partialFilterExpression: { "shift.open": true },
});
employeeLeaveSchema.index({ "shift.open": 1, "shift.autoOutAt": 1 });

// -------------------- MODEL --------------------

const EmployeeLeave = mongoose.model<IEmployeeLeave>(
  "EmployeeLeave",
  employeeLeaveSchema
);

export default EmployeeLeave;
