import mongoose, { Schema } from "mongoose";

const schema = new Schema({
  sku: { type: String, required: true, unique: true, trim: true, uppercase: true },
  name: { type: String, required: true, trim: true },
  category: { type: String, enum: ["Product", "Material"], required: true },
  unit: { type: String, required: true, trim: true },
  stockMilli: { type: Number, required: true, default: 0, min: 0 },
}, { timestamps: true });

export default mongoose.model("InventoryItem", schema);
