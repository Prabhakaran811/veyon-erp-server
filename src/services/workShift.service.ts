import { createHash } from "node:crypto";
import { Types } from "mongoose";
import EmployeeLeave, { type IEmployeeLeave, type WorkShift } from "../models/employeeLeave.model";
import { indiaDateKey } from "./attendanceAbsence.service";

export const SHIFT_ACTIONS = ["clock-in", "start-break", "start-lunch", "resume", "clock-out"] as const;
type ShiftAction = typeof SHIFT_ACTIONS[number];

export class ShiftConflict extends Error {}

export function automaticClockOutAt(dateKey: string) {
  const next = new Date(dateKey);
  next.setUTCDate(next.getUTCDate() + 1);
  return new Date(`${next.toISOString().slice(0, 10)}T01:00:00+05:30`);
}

export async function closeOverdueShifts(now: Date, employee?: Types.ObjectId) {
  await EmployeeLeave.updateMany({
    ...(employee ? { employee } : {}),
    "shift.open": true,
    "shift.autoOutAt": { $lte: now },
  }, [{
    $set: {
      "shift.open": false,
      "shift.endedAt": "$shift.autoOutAt",
      "shift.closedAutomatically": true,
      "shift.revision": { $add: ["$shift.revision", 1] },
      "shift.pauses": {
        $map: {
          input: "$shift.pauses",
          as: "pause",
          in: { $mergeObjects: ["$$pause", { endedAt: { $ifNull: ["$$pause.endedAt", "$shift.autoOutAt"] } }] },
        },
      },
    },
  }], { updatePipeline: true });
}

export function startAutomaticClockOut() {
  const run = () => {
    void closeOverdueShifts(new Date()).catch((error: unknown) => {
      console.error("Automatic clock-out failed:", error);
    });
  };
  run();
  setInterval(run, 60_000).unref();
}

export function summarizeShift(shift: WorkShift, now: Date) {
  const until = shift.endedAt ?? new Date(Math.min(now.getTime(), shift.autoOutAt.getTime()));
  let breakMs = 0;
  let lunchMs = 0;
  for (const pause of shift.pauses) {
    const end = Math.min(until.getTime(), pause.endedAt?.getTime() ?? until.getTime());
    const duration = Math.max(0, end - pause.startedAt.getTime());
    if (pause.kind === "Lunch") lunchMs += duration;
    else breakMs += duration;
  }
  return {
    startedAt: shift.startedAt,
    endedAt: shift.endedAt ?? null,
    autoOutAt: shift.autoOutAt,
    closedAutomatically: Boolean(shift.closedAutomatically),
    pausedFor: shift.open ? shift.pauses.find((pause) => !pause.endedAt)?.kind ?? null : null,
    pauses: shift.pauses.map((pause) => ({
      kind: pause.kind, startedAt: pause.startedAt, endedAt: pause.endedAt ?? null,
    })),
    workedSeconds: Math.floor(Math.max(0, until.getTime() - shift.startedAt.getTime() - breakMs - lunchMs) / 1000),
    breakSeconds: Math.floor(breakMs / 1000),
    lunchSeconds: Math.floor(lunchMs / 1000),
  };
}

export async function getWorkShift(employee: Types.ObjectId, now: Date) {
  await closeOverdueShifts(now, employee);
  const dateKey = indiaDateKey(now);
  const today = new Date(dateKey);
  const yesterday = new Date(today);
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  const record = await EmployeeLeave.findOne({
    employee, "shift.startedAt": { $exists: true },
    $or: [{ "shift.open": true }, { fromDate: { $gte: yesterday, $lte: today } }],
  }).sort({ "shift.open": -1, fromDate: -1 }).select("fromDate shift").lean();
  return {
    canClockIn: !record?.shift?.open && record?.fromDate.getTime() !== today.getTime(),
    shift: record?.shift ? summarizeShift(record.shift, now) : null,
    asOf: now,
  };
}

function nextShift(shift: WorkShift, action: Exclude<ShiftAction, "clock-in">, now: Date): WorkShift {
  const pauses = shift.pauses.map((pause) => ({ kind: pause.kind, startedAt: pause.startedAt, endedAt: pause.endedAt }));
  const openPause = pauses.find((pause) => !pause.endedAt);
  if (action === "start-break" || action === "start-lunch") {
    if (openPause) throw new ShiftConflict("Resume work before starting another pause.");
    pauses.push({ kind: action === "start-lunch" ? "Lunch" : "Break", startedAt: now, endedAt: undefined });
  }
  if (action === "resume" && !openPause) throw new ShiftConflict("There is no break or lunch to end.");
  if ((action === "resume" || action === "clock-out") && openPause) openPause.endedAt = now;
  return {
    startedAt: shift.startedAt,
    autoOutAt: shift.autoOutAt,
    pauses,
    open: action !== "clock-out",
    endedAt: action === "clock-out" ? now : undefined,
    revision: shift.revision + 1,
  };
}

export async function applyShiftAction(employee: Types.ObjectId, action: ShiftAction, now: Date) {
  await closeOverdueShifts(now, employee);
  const openRecord = await EmployeeLeave.findOne({ employee, "shift.open": true }).select("shift").lean();
  if (action !== "clock-in") {
    if (!openRecord?.shift) throw new ShiftConflict("There is no open shift.");
    const shift = nextShift(openRecord.shift, action, now);
    const result = await EmployeeLeave.updateOne({
      _id: openRecord._id, "shift.open": true, "shift.revision": openRecord.shift.revision,
    }, { $set: { shift } }, { runValidators: true });
    if (!result.modifiedCount) throw new ShiftConflict("Your shift changed. Refresh and try again.");
    return;
  }
  if (openRecord) throw new ShiftConflict("You already have an open shift.");
  const dateKey = indiaDateKey(now);
  const date = new Date(dateKey);
  const [leave, existing] = await Promise.all([
    EmployeeLeave.exists({
      employee, recordType: "Leave", fromDate: { $lte: date }, toDate: { $gte: date },
    }),
    EmployeeLeave.findOne({ employee, recordType: "Attendance", fromDate: date })
      .sort({ "shift.startedAt": -1 }).select("shift status").lean(),
  ]);
  if (leave) throw new ShiftConflict("You have a leave record for today.");
  if (existing?.shift || existing?.status === "Absent") throw new ShiftConflict("Today's attendance is already recorded.");
  const shift: WorkShift = { startedAt: now, autoOutAt: automaticClockOutAt(dateKey), open: true, revision: 0, pauses: [] };
  try {
    if (existing) {
      const result = await EmployeeLeave.updateOne({ _id: existing._id, shift: { $exists: false } }, {
        $set: { shift },
      }, { runValidators: true });
      if (!result.modifiedCount) throw new ShiftConflict("You already clocked in today.");
    } else {
      const id = new Types.ObjectId(createHash("sha256").update(`work-shift:${employee}:${dateKey}`).digest("hex").slice(0, 24));
      const record: Partial<IEmployeeLeave> = {
        _id: id, employee, recordType: "Attendance", status: "Present",
        fromDate: date, toDate: date, markedAt: now, totalDays: 1, shift,
      };
      await EmployeeLeave.create(record);
    }
  } catch (error) {
    if (typeof error === "object" && error && "code" in error && error.code === 11000) {
      throw new ShiftConflict("You already clocked in today.");
    }
    throw error;
  }
}
