import mongoose, { Schema } from "mongoose";

const schema = new Schema({
  requestId: { type: String, required: true, unique: true },
  item: { type: Schema.Types.ObjectId, ref: "InventoryItem", required: true },
  employee: { type: Schema.Types.ObjectId, ref: "Employee" },
  type: { type: String, required: true, enum: ["Receipt", "Issue", "Return"] },
  quantityMilli: { type: Number, required: true, min: 1 },
  stockAfterMilli: { type: Number, required: true, min: 0 },
  source: { type: String, required: true, enum: ["Admin", "Employee"] },
  note: { type: String, default: "" },
}, { timestamps: true });

schema.index({ employee: 1, item: 1, type: 1 });
schema.index({ createdAt: -1, _id: -1 });
schema.index({ employee: 1, createdAt: -1, _id: -1 });

export default mongoose.model("InventoryMovement", schema);
