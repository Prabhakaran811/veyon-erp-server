
import express from "express";
import helmet from "helmet";
import morgan from "morgan";
import cors from "cors";

import { env } from "./config/env";

import customerRoutes from "./routes/customer.routes";
import projectRoutes from "./routes/project.routes";
import deliveryChallanRoutes from "./routes/deliveryChallan.routes";
import serviceReportRoutes from "./routes/serviceReport.routes";
import invoiceRoutes from "./routes/invoice.routes";
import serviceBillDocumentRoutes from "./routes/serviceBillDocument.routes";
import customerPaymentRoutes from "./routes/customerPayment.routes";
import employeeRoutes from "./routes/employee.routes";
import employeeLeaveRoutes from "./routes/employeeLeave.routes";
import workCalendarRoutes from "./routes/workCalendar.routes";
import employeeWorkspaceRoutes from "./routes/employeeWorkspace.routes";
import companyDetailsRoutes from "./routes/companyDetails.routes";
import employeeTaskRoutes from "./routes/employeeTask.routes";
import { adminTravelRoutes } from "./routes/travelVisit.routes";
import salesLeadRoutes from "./routes/salesLead.routes";
import { adminInventoryRoutes } from "./routes/inventory.routes";

const app = express();

// CORS Configuration
const allowedOrigins = [
  "http://localhost:4200",
  "http://localhost:5173",
  "http://localhost:8100",
  "https://iiot-erp.veyon.workers.dev",
    "https://localhost",
  "http://localhost",
  "https://erp.theveyon.com"
];

app.use(cors({
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.includes(origin)) {
      callback(null, true);
    } else {
      callback(new Error(`CORS blocked: ${origin}`));
    }
  },
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization", "X-Calendar-Admin-Key", "X-Company-Admin-Key", "X-Employee-Task-Admin-Key", "X-Employee-Credentials-Admin-Key", "X-Travel-Admin-Key"],
  credentials: true
}));

// Security middleware
app.use(helmet());

// Request parsing
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// HTTP request logging
app.use(morgan("dev"));

// API routes
app.use("/api/customers", customerRoutes);
app.use("/api/projects", projectRoutes);
app.use("/api/delivery-challans", deliveryChallanRoutes);
app.use("/api/service-reports", serviceReportRoutes);
app.use("/api/service-bills", invoiceRoutes);
app.use("/api/invoices", invoiceRoutes);
app.use("/api/service-bill-documents", serviceBillDocumentRoutes);
app.use("/api/customer-payments", customerPaymentRoutes);
app.use("/api/employees", employeeRoutes);
app.use("/api/employee-leaves", employeeLeaveRoutes);
app.use("/api/work-calendar", workCalendarRoutes);
app.use("/api/employee-workspace", employeeWorkspaceRoutes);
app.use("/api/company-details", companyDetailsRoutes);
app.use("/api/employee-tasks", employeeTaskRoutes);
app.use("/api/travel-visits", adminTravelRoutes);
app.use("/api/sales-leads", salesLeadRoutes);
app.use("/api/inventory", adminInventoryRoutes);

// Health check
app.get("/api/health", (req, res) => {
  res.status(200).json({
    success: true,
    message: "ERP Backend is running",
    environment: env.NODE_ENV,
    timestamp: new Date().toISOString()
  });
});

export default app;
