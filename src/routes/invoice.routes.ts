
import { Router } from "express";

import {
  createProforma,
  convertProforma,
  getInvoices,
  getInvoiceById,
  updateInvoice,
  deleteInvoice
} from "../controllers/invoice.controller";

const router = Router();

router.post("/", (_req, res) => {
  res.status(409).json({ message: "Create the invoice from a proforma invoice." });
});
router.get("/proformas", getInvoices);
router.post("/proformas", createProforma);
router.post("/proformas/:id/convert", convertProforma);
router.get("/", getInvoices);
router.get("/:id", getInvoiceById);
router.put("/:id", updateInvoice);
router.delete("/:id", deleteInvoice);

export default router;
