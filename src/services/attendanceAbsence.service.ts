import { createHash } from "node:crypto";
import { Types } from "mongoose";
import AttendanceProcessing from "../models/attendanceProcessing.model";
import Employee from "../models/employee.model";
import EmployeeLeave from "../models/employeeLeave.model";
import WorkHoliday from "../models/workHoliday.model";

const jobId = "daily-absence";
const businessDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
});

export const indiaDateKey = (date: Date) => businessDate.format(date);

const followingDate = (key: string) => {
  const date = new Date(key);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
};

export async function recordDailyAbsences(today: string) {
  const state = await AttendanceProcessing.findOneAndUpdate(
    { _id: jobId }, { $setOnInsert: { nextDate: today } },
    { new: true, upsert: true },
  );

  let key = state.nextDate;
  for (let processed = 0; key < today && processed < 31; processed++) {
    const date = new Date(key);
    if (date.getUTCDay() !== 0 && !await WorkHoliday.exists({ date: key })) {
      const excluded = await EmployeeLeave.distinct("employee", {
        fromDate: { $lte: date },
        toDate: { $gte: date },
      });
      const employees = await Employee.find({
        _id: { $nin: excluded },
        employmentStatus: "Active",
        joiningDate: { $lt: new Date(followingDate(key)) },
      }).select("_id").lean();

      if (employees.length) {
        const recordedAt = new Date();
        await EmployeeLeave.bulkWrite(employees.map(({ _id: employee }) => {
          // A stable ID makes the write safe to retry after a partial run or restart.
          const id = new Types.ObjectId(createHash("sha256")
            .update(`automatic-absence:${employee}:${key}`).digest("hex").slice(0, 24));
          return {
            updateOne: {
              filter: { _id: id },
              update: { $setOnInsert: {
                employee, recordType: "Attendance", status: "Absent",
                fromDate: date, toDate: date, totalDays: 1, markedAt: recordedAt,
                createdAt: recordedAt, updatedAt: recordedAt,
                remarks: "Automatically recorded after the working day closed.",
              } },
              upsert: true,
              timestamps: false,
            },
          };
        }), { ordered: false });
      }
    }

    key = followingDate(key);
    await AttendanceProcessing.updateOne({ _id: jobId }, { $max: { nextDate: key } });
  }
}

export function startDailyAbsenceProcessing() {
  let running = false;
  async function run() {
    if (running) return;
    running = true;
    try {
      await recordDailyAbsences(indiaDateKey(new Date()));
    } catch (error) {
      console.error("Automatic attendance absence processing failed:", error);
    } finally {
      running = false;
    }
  }
  void run();
  setInterval(() => void run(), 60_000).unref();
}
