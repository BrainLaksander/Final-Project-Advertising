// index.ts
import express, { type Request, type Response } from "express";
import dotenv from "dotenv";
import pool from "./database.js";
import ordersRouter from "./routes/orders.js";

dotenv.config({ path: ".env" });

const app = express();
const PORT = process.env.SERVER_PORT || 3001;

app.use(express.json());

app.get("/api/health", async (_req: Request, res: Response) => {
  try {
    await pool.query("SELECT 1");
    res.json({ status: "ok", database: "connected" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ status: "error", message: "Database connection failed" });
  }
});

app.use("/api/orders", ordersRouter);

app.listen(PORT, () => {
  console.log(`Server listening on port ${PORT}`);
});

