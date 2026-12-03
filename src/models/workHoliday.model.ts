import mongoose, { Schema } from "mongoose";

const schema = new Schema({
  date: { type: String, required: true, unique: true },
  name: { type: String, required: true, trim: true, maxlength: 100 },
}, { timestamps: true });

export default mongoose.model("WorkHoliday", schema);
