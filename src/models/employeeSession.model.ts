import mongoose, { Schema } from "mongoose";

const schema = new Schema({
  employee: { type: Schema.Types.ObjectId, ref: "Employee", required: true },
}, { timestamps: true });

export default mongoose.model("EmployeeSession", schema);
