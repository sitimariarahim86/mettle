// GET /api/codes - the job list, read from the Rate Card sheet.
import { getValues, requirePin, sendError } from "./_lib/sheets.js";

const num = (v) => {
  const n = parseFloat(String(v ?? "").replace(/[$,\s]/g, ""));
  return Number.isFinite(n) ? n : null;
};

export default async function handler(req, res) {
  if (req.method !== "GET") return res.status(405).json({ error: "Use GET." });
  if (!requirePin(req, res)) return;
  try {
    const rows = await getValues("'Rate Card'!A2:H40");
    const codes = rows
      .filter((r) => r[0] && r[0] !== "Code")
      .map((r) => ({
        code: String(r[0]).trim(),
        client: r[1] || "",
        billto: r[2] || "",
        desc: r[3] || "",
        unit: r[4] || "",
        rate: num(r[5]),
        standing: r[6] === "Y",
        defaultQty: num(r[7]),
      }));
    res.setHeader("Cache-Control", "no-store");
    res.status(200).json({ codes });
  } catch (err) {
    sendError(res, err);
  }
}
