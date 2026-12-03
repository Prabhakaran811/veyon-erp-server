import mongoose, { Schema } from "mongoose";

const schema = new Schema({
  _id: { type: String, required: true },
  nextDate: { type: String, required: true },
}, { versionKey: false });

export default mongoose.model("AttendanceProcessing", schema);
