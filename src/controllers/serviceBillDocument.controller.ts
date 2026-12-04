import type { Request, Response } from "express";
import { z } from "zod";
import Customer from "../models/customer.model";
import Project from "../models/project.model";
import DeliveryChallan from "../models/deliveryChallan.model";
import ServiceReport from "../models/serviceReport.model";
import ServiceBillDocument, { ServiceBillSequence } from "../models/serviceBillDocument.model";

const objectId = z.string().regex(/^[a-f\d]{24}$/i);
const inputSchema = z.object({
  customer: objectId,
  project: objectId.nullable().optional(),
  deliveryChallan: objectId.nullable().optional(),
  serviceReport: objectId.nullable().optional(),
  billDate: z.iso.date(),
  dueDate: z.union([z.iso.date(), z.literal("")]),
  terms: z.string().trim().max(300),
  notes: z.string().trim().max(4000),
  discount: z.string().regex(/^\d{1,13}(?:\.\d{1,2})?$/).optional(),
  gstRate: z.string().regex(/^\d{1,3}(?:\.\d{1,2})?$/).refine((value) => Number(value) <= 100).optional(),
  references: z.object({
    Project: z.string().trim().max(150),
    "Delivery challan": z.string().trim().max(150),
    "Customer PO": z.string().trim().max(150),
    "Service report": z.string().trim().max(150),
  }),
  items: z.array(z.object({
    description: z.string().trim().min(1).max(500),
    sac: z.string().trim().max(20),
    quantity: z.string().regex(/^\d{1,6}(?:\.\d{1,3})?$/).refine((value) => Number(value) > 0),
    unit: z.enum(["Hours", "Days", "Nos", "Visit", "Lot", "Month", "Year", "Fixed"]),
    rate: z.string().regex(/^\d{1,8}(?:\.\d{1,2})?$/),
  })).min(1).max(100),
}).refine(({ billDate, dueDate }) => !dueDate || dueDate >= billDate);

function financialYear(date: string) {
  const year = Number(date.slice(0, 4)) - (Number(date.slice(5, 7)) < 4 ? 1 : 0);
  return `${String(year % 100).padStart(2, "0")}-${String((year + 1) % 100).padStart(2, "0")}`;
}

function scaledInteger(value: string, places: number) {
  const [whole, decimal = ""] = value.split(".");
  return BigInt(whole + decimal.padEnd(places, "0"));
}

export async function listServiceBillDocuments(_req: Request, res: Response) {
  const data = await ServiceBillDocument.find()
    .select("number billDate customerSnapshot.customerLegalName subtotalPaise charges.grandTotalPaise status")
    .sort({ createdAt: -1 }).lean();
  res.json({ data });
}

export async function getServiceBillDocument(req: Request, res: Response) {
  const id = objectId.safeParse(req.params.id);
  if (!id.success) {
    res.status(400).json({ message: "Invalid service bill ID." });
    return;
  }
  const data = await ServiceBillDocument.findById(id.data).lean();
  if (!data) {
    res.status(404).json({ message: "Service bill not found." });
    return;
  }
  res.json({ data });
}

export async function saveServiceBillDocument(req: Request, res: Response) {
  const input = inputSchema.safeParse(req.body);
  if (!input.success) {
    res.status(400).json({ message: "Check the bill fields. Use up to three decimals for quantities, two for rates and discount, and a GST rate from 0 to 100%." });
    return;
  }
  const id = req.params.id;
  if (id !== undefined && !objectId.safeParse(id).success) {
    res.status(400).json({ message: "Invalid service bill ID." });
    return;
  }
  const existing = id ? await ServiceBillDocument.findById(id) : null;
  if (id && !existing) {
    res.status(404).json({ message: "Service bill not found." });
    return;
  }
  const year = financialYear(input.data.billDate);
  if (existing && existing.financialYear !== year) {
    res.status(400).json({ message: "Changing the bill date must keep the original financial year." });
    return;
  }
  const sameCustomer = Boolean(existing && String(existing.customer) === input.data.customer);
  let snapshot = sameCustomer && existing ? existing.customerSnapshot : null;
  if (!snapshot) {
    const customer = await Customer.findById(input.data.customer)
      .select("customerLegalName billingAddress gstin gstState stateCode -_id").lean();
    if (!customer) {
      res.status(400).json({ message: "Selected customer was not found." });
      return;
    }
    snapshot = customer;
  }
  const { project: selectedProject, deliveryChallan: selectedChallan, serviceReport: selectedReport, references, discount, gstRate, ...fields } = input.data;
  const savedProject = sameCustomer ? existing?.project : undefined;
  let project = selectedProject === undefined ? savedProject ?? null : selectedProject;
  let projectLabel = savedProject
    ? existing?.references?.Project ?? ""
    : sameCustomer || !existing ? references.Project : "";
  if (selectedProject === null) {
    projectLabel = "";
  } else if (selectedProject !== undefined && selectedProject !== String(savedProject ?? "")) {
    const match = await Project.findOne({ _id: selectedProject, customer: fields.customer })
      .select("projectCode projectName").lean();
    if (!match) {
      res.status(400).json({ message: "Select a project that belongs to the selected customer." });
      return;
    }
    project = match._id;
    projectLabel = [match.projectCode, match.projectName].filter(Boolean).join(" - ");
  }
  const savedChallan = sameCustomer ? existing?.deliveryChallan : undefined;
  const savedReport = sameCustomer ? existing?.serviceReport : undefined;
  const newChallan = Boolean(selectedChallan && selectedChallan !== String(savedChallan ?? ""));
  const newReport = Boolean(selectedReport && selectedReport !== String(savedReport ?? ""));
  const po = references["Customer PO"];
  const checkPo = Boolean(po && (!sameCustomer || po !== existing?.references?.["Customer PO"]));
  const [challan, report, projectPo, challanPo] = await Promise.all([
    newChallan ? DeliveryChallan.findOne({ _id: selectedChallan, customer: fields.customer }).select("challanNumber").lean() : null,
    newReport ? ServiceReport.findOne({ _id: selectedReport, customer: fields.customer }).select("serviceReportNumber").lean() : null,
    checkPo ? Project.exists({ customer: fields.customer, customerPONumber: po }) : null,
    checkPo ? DeliveryChallan.exists({ customer: fields.customer, poWorkOrderReference: po }) : null,
  ]);
  if ((newChallan && !challan) || (newReport && !report)) {
    res.status(400).json({ message: "Select a delivery challan and service report that belong to the selected customer." });
    return;
  }
  if (checkPo && !projectPo && !challanPo) {
    res.status(400).json({ message: "Select a purchase order that belongs to the selected customer." });
    return;
  }
  const referenceLabel = (choice: string | null | undefined, found: string | undefined, previous: string | null | undefined, legacy: string) =>
    choice === null ? "" : found ?? (sameCustomer || !existing ? previous || legacy : "");
  const items = fields.items.map((item) => ({
    ...item,
    amountPaise: Number((scaledInteger(item.quantity, 3) * scaledInteger(item.rate, 2) + 500n) / 1000n),
  }));
  const subtotalPaise = items.reduce((sum, item) => sum + item.amountPaise, 0);
  if (!Number.isSafeInteger(subtotalPaise)) {
    res.status(400).json({ message: "The bill amount is too large." });
    return;
  }
  const discountPaise = discount === undefined ? existing?.charges?.discountPaise ?? 0 : Number(scaledInteger(discount, 2));
  if (discountPaise > subtotalPaise) {
    res.status(400).json({ message: "Discount cannot exceed the subtotal." });
    return;
  }
  const gstBasisPoints = gstRate === undefined
    ? BigInt(Math.round((existing?.charges?.gstRate ?? 0) * 100))
    : scaledInteger(gstRate, 2);
  const taxablePaise = subtotalPaise - discountPaise;
  // Match Invoice Management: split the entered GST rate evenly and round each tax to paise.
  const halfTax = Number((BigInt(taxablePaise) * gstBasisPoints + 10_000n) / 20_000n);
  const grandTotalPaise = taxablePaise + 2 * halfTax;
  if (!Number.isSafeInteger(grandTotalPaise)) {
    res.status(400).json({ message: "The bill total is too large." });
    return;
  }
  const charges = {
    discountPaise, gstRate: Number(gstBasisPoints) / 100, taxablePaise,
    cgstPaise: halfTax, sgstPaise: halfTax, roundOffPaise: 0, grandTotalPaise,
  };
  const draft = {
    ...fields, project,
    deliveryChallan: selectedChallan === undefined ? savedChallan ?? null : selectedChallan,
    serviceReport: selectedReport === undefined ? savedReport ?? null : selectedReport,
    references: {
      Project: projectLabel,
      "Delivery challan": referenceLabel(selectedChallan, challan?.challanNumber, existing?.references?.["Delivery challan"], references["Delivery challan"]),
      "Service report": referenceLabel(selectedReport, report?.serviceReportNumber, existing?.references?.["Service report"], references["Service report"]),
      "Customer PO": po,
    },
    items, subtotalPaise, charges, customerSnapshot: snapshot,
  };
  if (existing) {
    existing.set(draft);
    await existing.save();
    res.json({ data: existing });
    return;
  }
  const sequence = await ServiceBillSequence.findOneAndUpdate(
    { _id: year }, { $inc: { value: 1 } }, { upsert: true, new: true },
  );
  const number = `VYN/SB/${year}/${String(sequence.value).padStart(3, "0")}`;
  const data = await ServiceBillDocument.create({ ...draft, number, financialYear: year });
  res.status(201).json({ data });
}
