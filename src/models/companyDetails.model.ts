import { Schema, model } from "mongoose";

const bankSchema = new Schema({
  accountName: String,
  name: String,
  accountNo: String,
  branch: String,
  ifsc: String,
  upi: String,
}, { _id: false });

const companyDetailsSchema = new Schema({
  _id: String,
  name: { type: String, required: true },
  address: { type: String, required: true },
  pincode: String,
  phone: String,
  email: String,
  gstin: String,
  pan: String,
  cin: String,
  state: String,
  stateCode: String,
  jurisdiction: String,
  bank: { type: bankSchema, required: true },
}, { timestamps: true });

export default model("CompanyDetails", companyDetailsSchema);
