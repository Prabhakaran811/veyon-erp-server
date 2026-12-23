import { Schema, model } from "mongoose";

const salesLeadSchema = new Schema({
  companyName: { type: String, required: true, trim: true, maxlength: 200 },
  contactPerson: { type: String, trim: true, maxlength: 150, default: "" },
  designation: { type: String, trim: true, maxlength: 150, default: "" },
  phoneNumber: { type: String, trim: true, maxlength: 40, default: "" },
  status: { type: String, trim: true, maxlength: 2000, default: "" },
}, { timestamps: true });

salesLeadSchema.index({ createdAt: -1, _id: -1 });

export default model("SalesLead", salesLeadSchema);
