import { Router } from "express";
import { getServiceBillDocument, listServiceBillDocuments, saveServiceBillDocument } from "../controllers/serviceBillDocument.controller";

const router = Router();
router.get("/", listServiceBillDocuments);
router.get("/:id", getServiceBillDocument);
router.post("/", saveServiceBillDocument);
router.put("/:id", saveServiceBillDocument);
export default router;
