import "dotenv/config";
import express from "express";
import cors from "cors";

import customersRouter from "./routes/customers.js";
import callsRouter from "./routes/calls.js";
import topupRouter from "./routes/topup.js";
import webhooksRouter from "./routes/webhooks.js";
import dashboardRouter from "./routes/dashboard.js";
import { metronomeFetch } from "./lib/metronome.js";

const app = express();
const PORT = Number(process.env.PORT) || 4000;
const frontendUrl = process.env.FRONTEND_URL || "http://localhost:3000";

app.use(
  cors({
    origin: [frontendUrl, "http://localhost:3000"],
  }),
);

// Stripe webhooks need the raw body for signature verification later
app.use("/webhooks", express.raw({ type: "application/json" }), webhooksRouter);

app.use(express.json());

app.get("/health", (_req, res) => {
  res.json({ ok: true });
});

/** GET /health/metronome — live check against Metronome /v1/customers */
app.get("/health/metronome", async (_req, res) => {
  try {
    const response = await metronomeFetch("/v1/customers");
    res.status(200).json({ ok: response.ok, status: response.status });
  } catch {
    res.status(200).json({ ok: false, status: 0 });
  }
});

app.use("/customers", customersRouter);
app.use("/calls", callsRouter);
app.use("/topup", topupRouter);
app.use("/dashboard", dashboardRouter);

app.listen(PORT, () => {
  console.log(`Talkmeter backend listening on http://localhost:${PORT}`);
});
