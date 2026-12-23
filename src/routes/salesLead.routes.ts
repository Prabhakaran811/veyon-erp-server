import { Router, type ErrorRequestHandler } from "express";
import { requireCompanyAdmin } from "./companyDetails.routes";
import { createSalesLead, deleteSalesLead, getSalesLead, listSalesLeads, updateSalesLead } from "../controllers/salesLead.controller";

const router = Router();
router.use((_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
}, requireCompanyAdmin);
router.get("/", listSalesLeads);
router.get("/:id", getSalesLead);
router.post("/", createSalesLead);
router.put("/:id", updateSalesLead);
router.delete("/:id", deleteSalesLead);

const handleError: ErrorRequestHandler = (_error, _req, res, _next) => {
  res.status(500).json({ message: "Could not complete the sales lead request." });
};
router.use(handleError);
export default router;
