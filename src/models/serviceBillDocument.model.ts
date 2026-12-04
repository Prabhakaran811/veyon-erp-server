import mongoose, { Schema } from "mongoose";

const customerSnapshot = new Schema({
  customerLegalName: { type: String, required: true },
  billingAddress: String,
  gstin: String,
  gstState: String,
  stateCode: String,
}, { _id: false });

const item = new Schema({
  description: { type: String, required: true },
  sac: String,
  quantity: { type: String, required: true },
  unit: { type: String, required: true },
  rate: { type: String, required: true },
  amountPaise: { type: Number, required: true },
}, { _id: false });

const charges = new Schema({
  discountPaise: { type: Number, required: true },
  gstRate: { type: Number, required: true },
  taxablePaise: { type: Number, required: true },
  cgstPaise: { type: Number, required: true },
  sgstPaise: { type: Number, required: true },
  roundOffPaise: { type: Number, required: true },
  grandTotalPaise: { type: Number, required: true },
}, { _id: false });

const schema = new Schema({
  number: { type: String, required: true, unique: true },
  financialYear: { type: String, required: true },
  billDate: { type: String, required: true },
  dueDate: String,
  terms: String,
  references: {
    Project: String,
    "Delivery challan": String,
    "Customer PO": String,
    "Service report": String,
  },
  notes: String,
  customer: { type: Schema.Types.ObjectId, ref: "Customer", required: true },
  project: { type: Schema.Types.ObjectId, ref: "Project" },
  deliveryChallan: { type: Schema.Types.ObjectId, ref: "DeliveryChallan" },
  serviceReport: { type: Schema.Types.ObjectId, ref: "ServiceReport" },
  customerSnapshot: { type: customerSnapshot, required: true },
  items: [item],
  subtotalPaise: { type: Number, required: true },
  charges,
  status: { type: String, enum: ["Draft"], default: "Draft" },
}, { timestamps: true });

const sequenceSchema = new Schema({
  _id: { type: String, required: true },
  value: { type: Number, required: true },
}, { versionKey: false });

export const ServiceBillSequence = mongoose.model("ServiceBillSequence", sequenceSchema);
export default mongoose.model("ServiceBillDocument", schema);
