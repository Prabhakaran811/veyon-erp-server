import mongoose, { Types } from "mongoose";
import { Router, type ErrorRequestHandler, type RequestHandler } from "express";
import { z } from "zod";
import Employee from "../models/employee.model";
import InventoryItem from "../models/inventoryItem.model";
import InventoryMovement from "../models/inventoryMovement.model";

export const adminInventoryRoutes = Router();
export const employeeInventoryRoutes = Router();

const text = (length: number) => z.string().trim().min(1).max(length);
const id = z.string().regex(/^[a-f\d]{24}$/i);
const itemSchema = z.strictObject({
  sku: text(50).toUpperCase(),
  name: text(160),
  category: z.enum(["Product", "Material"]),
  unit: text(30),
});
const movementSchema = z.strictObject({
  itemId: id,
  employeeId: id.optional(),
  type: z.enum(["Receipt", "Issue", "Return"]),
  quantity: z.string().regex(/^\d{1,8}(?:\.\d{1,3})?$/).transform((value) => {
    const [whole, fraction = ""] = value.split(".");
    return Number(whole) * 1000 + Number(fraction.padEnd(3, "0"));
  }).refine((value) => value > 0),
  requestId: z.uuid(),
  note: z.string().trim().max(500).default(""),
});
const pageSchema = z.string().regex(/^[1-9]\d{0,5}$/).default("1").transform(Number);
const pageSize = 30;
class InventoryConflict extends Error {}

async function listItems(employeeId?: Types.ObjectId) {
  const items = await InventoryItem.find().sort({ name: 1, sku: 1 }).lean();
  if (!employeeId) return items;
  const holdings = await InventoryMovement.aggregate<{ _id: Types.ObjectId; held: number }>([
    { $match: { employee: employeeId } },
    { $group: { _id: "$item", held: { $sum: { $cond: [{ $eq: ["$type", "Issue"] }, "$quantityMilli", { $multiply: ["$quantityMilli", -1] }] } } } },
  ]);
  const amounts = new Map(holdings.map((entry) => [String(entry._id), entry.held]));
  return items.map((item) => ({ ...item, heldMilli: amounts.get(String(item._id)) ?? 0 }));
}

adminInventoryRoutes.get("/items", async (_req, res) => {
  res.set("Cache-Control", "no-store").json({ data: await listItems() });
});
employeeInventoryRoutes.get("/items", async (_req, res) => {
  res.set("Cache-Control", "no-store").json({ data: await listItems(res.locals.employeeId) });
});
adminInventoryRoutes.get("/employees", async (_req, res) => {
  const data = await Employee.find().select("employeeCode employeeName employmentStatus").sort({ employeeName: 1 }).lean();
  res.set("Cache-Control", "no-store").json({ data });
});
adminInventoryRoutes.get("/holdings", async (_req, res) => {
  const data = await InventoryMovement.aggregate([
    { $match: { employee: { $exists: true } } },
    { $group: {
      _id: { employee: "$employee", item: "$item" },
      quantityMilli: { $sum: { $cond: [{ $eq: ["$type", "Issue"] }, "$quantityMilli", { $multiply: ["$quantityMilli", -1] }] } },
    } },
    { $match: { quantityMilli: { $gt: 0 } } },
    { $lookup: { from: Employee.collection.name, localField: "_id.employee", foreignField: "_id", as: "person" } },
    { $lookup: { from: InventoryItem.collection.name, localField: "_id.item", foreignField: "_id", as: "product" } },
    { $project: {
      quantityMilli: 1,
      employee: { $ifNull: [{ $arrayElemAt: ["$person.employeeName", 0] }, "Employee unavailable"] },
      employeeCode: { $arrayElemAt: ["$person.employeeCode", 0] },
      item: { $ifNull: [{ $arrayElemAt: ["$product.name", 0] }, "Item unavailable"] },
      sku: { $arrayElemAt: ["$product.sku", 0] },
      unit: { $arrayElemAt: ["$product.unit", 0] },
    } },
    { $sort: { employee: 1, item: 1 } },
  ]);
  res.set("Cache-Control", "no-store").json({ data });
});
adminInventoryRoutes.post("/items", async (req, res) => {
  const input = itemSchema.safeParse(req.body);
  if (!input.success) {
    res.status(400).json({ message: "Enter a valid SKU, item name, category and unit." });
    return;
  }
  res.status(201).json({ data: await InventoryItem.create(input.data) });
});
adminInventoryRoutes.put("/items/:id", async (req, res) => {
  const itemId = id.safeParse(req.params.id);
  const input = itemSchema.omit({ unit: true }).safeParse(req.body);
  if (!itemId.success || !input.success) {
    res.status(400).json({ message: "Enter a valid item ID, SKU, name and category." });
    return;
  }
  const data = await InventoryItem.findByIdAndUpdate(itemId.data, { $set: input.data }, { new: true, runValidators: true });
  if (!data) {
    res.status(404).json({ message: "Inventory item not found." });
    return;
  }
  res.json({ data });
});

function recordMovement(admin: boolean): RequestHandler {
  return async (req, res, next) => {
    const parsed = movementSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ message: "Enter a valid item and positive quantity with up to three decimals." });
      return;
    }
    const { itemId, type, quantity, requestId, note } = parsed.data;
    const employeeId = admin ? parsed.data.employeeId : String(res.locals.employeeId);
    if ((type === "Receipt" && (!admin || employeeId)) || (type !== "Receipt" && !employeeId)) {
      res.status(400).json({ message: "Select an employee for issues and returns. Stock receipts are recorded by an admin." });
      return;
    }
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        const existing = await InventoryMovement.findOne({ requestId }).session(session).lean();
        if (existing) {
          if (String(existing.item) !== itemId || String(existing.employee ?? "") !== (employeeId ?? "") ||
              existing.type !== type || existing.quantityMilli !== quantity || existing.note !== note ||
              existing.source !== (admin ? "Admin" : "Employee")) {
            throw new InventoryConflict("This transaction reference has already been used.");
          }
          return;
        }
        if (employeeId && !await Employee.exists({
          _id: employeeId, ...(type === "Issue" ? { employmentStatus: "Active" } : {}),
        }).session(session)) throw new InventoryConflict("Select an available employee.");

        if (type === "Return") {
          const [balance] = await InventoryMovement.aggregate<{ held: number }>([
            { $match: { item: new Types.ObjectId(itemId), employee: new Types.ObjectId(employeeId!) } },
            { $group: { _id: null, held: { $sum: { $cond: [{ $eq: ["$type", "Issue"] }, "$quantityMilli", { $multiply: ["$quantityMilli", -1] }] } } } },
          ]).session(session);
          if ((balance?.held ?? 0) < quantity) throw new InventoryConflict("The return exceeds the quantity issued to this employee.");
        }
        const item = await InventoryItem.findOneAndUpdate(
          { _id: itemId, ...(type === "Issue" ? { stockMilli: { $gte: quantity } } : { stockMilli: { $lte: Number.MAX_SAFE_INTEGER - quantity } }) },
          { $inc: { stockMilli: type === "Issue" ? -quantity : quantity } },
          { new: true, session },
        );
        if (!item) throw new InventoryConflict("Item is unavailable or there is insufficient stock.");
        await InventoryMovement.create([{
          requestId, item: item._id, employee: employeeId, type, quantityMilli: quantity,
          stockAfterMilli: item.stockMilli, source: admin ? "Admin" : "Employee", note,
        }], { session });
      });
      res.sendStatus(204);
    } catch (error) {
      if (error instanceof InventoryConflict) res.status(409).json({ message: error.message });
      else next(error);
    } finally {
      await session.endSession();
    }
  };
}

adminInventoryRoutes.post("/movements", recordMovement(true));
employeeInventoryRoutes.post("/movements", recordMovement(false));

function history(admin: boolean): RequestHandler {
  return async (req, res) => {
    const page = pageSchema.safeParse(req.query.page);
    if (!page.success) {
      res.status(400).json({ message: "Invalid page number." });
      return;
    }
    const rows = await InventoryMovement.find(admin ? {} : { employee: res.locals.employeeId })
      .sort({ createdAt: -1, _id: -1 }).skip((page.data - 1) * pageSize).limit(pageSize + 1)
      .populate("item", "sku name unit").populate("employee", "employeeCode employeeName").lean();
    res.set("Cache-Control", "no-store").json({ data: rows.slice(0, pageSize), hasMore: rows.length > pageSize });
  };
}
adminInventoryRoutes.get("/movements", history(true));
employeeInventoryRoutes.get("/movements", history(false));

const handleError: ErrorRequestHandler = (error, _req, res, _next) => {
  if (error?.code === 11000) {
    res.status(409).json({ message: "The SKU or transaction reference already exists. Refresh and retry if necessary." });
    return;
  }
  res.status(500).json({ message: "Could not complete the inventory request." });
};
adminInventoryRoutes.use(handleError);
employeeInventoryRoutes.use(handleError);
