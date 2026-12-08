import mongoose, { Schema } from "mongoose";

const expense = new Schema({
  category: { type: String, required: true },
  description: { type: String, required: true },
  amountPaise: { type: Number, required: true },
  receiptReference: String,
}, { _id: false });
const transfer = new Schema({
  amountPaise: { type: Number, required: true },
  date: { type: String, required: true },
  reference: String,
  recordedAt: { type: Date, required: true },
}, { _id: false });

const schema = new Schema({
  employee: { type: Schema.Types.ObjectId, ref: "Employee", required: true },
  destination: { type: String, required: true },
  purpose: { type: String, required: true },
  project: { type: Schema.Types.ObjectId, ref: "Project" },
  projectCode: String,
  fromDate: { type: String, required: true },
  toDate: { type: String, required: true },
  status: { type: String, enum: ["Draft", "Submitted", "Approved", "Settled"], required: true, default: "Draft" },
  expenses: { type: [expense], default: [] },
  advances: { type: [transfer], default: [] },
  expensePaise: { type: Number, default: 0, required: true },
  advancePaise: { type: Number, default: 0, required: true },
  submittedAt: Date,
  approvedAt: Date,
  reviewNote: String,
  settlement: transfer,
}, { timestamps: true });

schema.index({ employee: 1, createdAt: -1, _id: -1 });
schema.index({ createdAt: -1, _id: -1 });

export default mongoose.model("TravelVisit", schema);
