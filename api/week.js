// GET /api/week - this week's totals and checks from the Week Summary sheet.
import { getValues, requirePin, sendError } from "./_lib/sheets.js";

export default async function handler(req, res) {
  if (req.method !== "GET") return res.status(405).json({ error: "Use GET." });
  if (!requirePin(req, res)) return;
  try {
    const [hdr, rows] = await Promise.all([getValues("'Week Summary'!A2"), getValues("'Week Summary'!A5:M48")]);
    // Rows 5-42 are services, row 43 totals, rows 44-48 checks (see the workbook's Read Me).
    const services = rows.slice(0, 38)
      .filter((r) => r && r[0] && parseFloat(r[4]) > 0)
      .map((r) => ({
        code: r[0], client: r[1] || "", billto: r[2] || "", desc: r[3] || "",
        qty: r[5] || "", bill: r[6] || "", flags: r[7] || "",
        workerPay: r[8] || "", margin: r[9] || "", marginPct: r[10] || "",
        marginCheck: r[11] || "", confirmed: r[12] === "Y",
      }));
    const t = rows[38] || [];
    const checks = rows.slice(39, 44).filter((r) => r && r[3]).map((r) => ({ label: r[3], value: r[6] || "0" }));
    res.setHeader("Cache-Control", "no-store");
    res.status(200).json({
      title: (hdr[0] && hdr[0][0]) || "This week",
      totals: { bill: t[6] || "", workerPay: t[8] || "", margin: t[9] || "", marginPct: t[10] || "" },
      services,
      checks,
    });
  } catch (err) {
    sendError(res, err);
  }
}
