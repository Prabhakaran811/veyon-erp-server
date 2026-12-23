import type { RequestHandler } from "express";
import { z } from "zod";
import SalesLead from "../models/salesLead.model";

const field = (max: number) => z.string().trim().max(max);
const leadSchema = z.strictObject({
  companyName: field(200).min(1),
  contactPerson: field(150),
  designation: field(150),
  phoneNumber: field(40).refine((value) => !value || (/^[+\d\s().-]+$/.test(value) && /\d/.test(value))),
  status: field(2000),
});
const objectId = z.string().regex(/^[a-f\d]{24}$/i);
const pageSize = 25;
const listSchema = z.object({
  page: z.string().regex(/^[1-9]\d{0,5}$/).default("1").transform(Number),
  search: field(200).default(""),
});

export const listSalesLeads: RequestHandler = async (req, res) => {
  const parsed = listSchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ message: "Invalid search or page number." });
    return;
  }
  const { search, page } = parsed.data;
  const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const filter = search ? {
    $or: ["companyName", "contactPerson", "designation", "phoneNumber", "status"].map((name) => ({
      [name]: { $regex: escaped, $options: "i" },
    })),
  } : {};
  const [data, total] = await Promise.all([
    SalesLead.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * pageSize).limit(pageSize).lean(),
    SalesLead.countDocuments(filter),
  ]);
  res.json({ data, total, page, pageSize });
};

export const getSalesLead: RequestHandler = async (req, res) => {
  const id = objectId.safeParse(req.params.id);
  if (!id.success) {
    res.status(400).json({ message: "Invalid sales lead ID." });
    return;
  }
  const data = await SalesLead.findById(id.data).lean();
  if (!data) {
    res.status(404).json({ message: "Sales lead not found." });
    return;
  }
  res.json({ data });
};

export const createSalesLead: RequestHandler = async (req, res) => {
  const parsed = leadSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: "Enter a company name and valid contact details." });
    return;
  }
  const data = await SalesLead.create(parsed.data);
  res.status(201).json({ data });
};

export const updateSalesLead: RequestHandler = async (req, res) => {
  const id = objectId.safeParse(req.params.id);
  const parsed = leadSchema.safeParse(req.body);
  if (!id.success || !parsed.success) {
    res.status(400).json({ message: "Enter a valid lead ID, company name and contact details." });
    return;
  }
  const data = await SalesLead.findByIdAndUpdate(id.data, { $set: parsed.data }, { new: true, runValidators: true }).lean();
  if (!data) {
    res.status(404).json({ message: "Sales lead not found." });
    return;
  }
  res.json({ data });
};

export const deleteSalesLead: RequestHandler = async (req, res) => {
  const id = objectId.safeParse(req.params.id);
  if (!id.success) {
    res.status(400).json({ message: "Invalid sales lead ID." });
    return;
  }
  const result = await SalesLead.deleteOne({ _id: id.data });
  if (!result.deletedCount) {
    res.status(404).json({ message: "Sales lead not found." });
    return;
  }
  res.sendStatus(204);
};
