// /api/jobs
//   GET     list the job lines on the Messages sheet with the sheet's own status
//   POST    {code, date: "YYYY-MM-DD", qty, note} -> writes "CODE 3Dec qty note" to the first empty Messages row
//   DELETE  ?row=N&line=... clears that Messages row (only if it still holds the same line)
import {
  getValues, setValues, requirePin, sendError, readBody,
  dayText, cleanNote, cleanCode, MESSAGE_ROWS,
} from "./_lib/sheets.js";

const RANGE = `Messages!A${MESSAGE_ROWS.first}:I${MESSAGE_ROWS.last}`;
const COLUMN = `Messages!A${MESSAGE_ROWS.first}:A${MESSAGE_ROWS.last}`;

export default async function handler(req, res) {
  if (!requirePin(req, res)) return;
  res.setHeader("Cache-Control", "no-store");
  try {
    if (req.method === "GET") return res.status(200).json({ jobs: await listJobs() });
    if (req.method === "POST") return addJob(req, res);
    if (req.method === "DELETE") return removeJob(req, res);
    res.status(405).json({ error: "Use GET, POST or DELETE." });
  } catch (err) {
    sendError(res, err);
  }
}

async function listJobs() {
  const rows = await getValues(RANGE);
  const jobs = [];
  for (let i = 0; i < MESSAGE_ROWS.last - MESSAGE_ROWS.first + 1; i++) {
    const r = rows[i] || [];
    if (!r[0] || !String(r[0]).trim()) continue;
    jobs.push({ row: i + MESSAGE_ROWS.first, line: r[0], code: r[1] || "", date: r[5] || r[2] || "", qty: r[6] || "", note: r[7] || "", status: r[8] || "" });
  }
  return jobs;
}

async function addJob(req, res) {
  const body = await readBody(req);
  const code = cleanCode(body.code);
  const iso = String(body.date || "");
  const qty = Number(body.qty);
  if (!code) return res.status(400).json({ error: "Pick a job." });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return res.status(400).json({ error: "Pick a date." });
  if (!Number.isFinite(qty) || qty < 0 || qty > 999) return res.status(400).json({ error: "Enter how many (0 or more)." });
  const line = [code, dayText(iso), qty, cleanNote(body.note)].filter((v) => v !== "").join(" ");

  // Find a free row, write, then read back to guard against two people sending at the same moment.
  for (let attempt = 0; attempt < 3; attempt++) {
    const col = await getValues(COLUMN);
    let row = null;
    for (let i = 0; i <= MESSAGE_ROWS.last - MESSAGE_ROWS.first; i++) {
      const v = col[i] && col[i][0];
      if (!v || !String(v).trim()) { row = i + MESSAGE_ROWS.first; break; }
    }
    if (!row) return res.status(409).json({ error: "The Messages sheet is full (60 lines). Start a new week on the sheet first." });
    await setValues(`Messages!A${row}`, [[line]]);
    const check = await getValues(`Messages!A${row}`);
    if (check[0] && check[0][0] === line) return res.status(201).json({ row, line });
  }
  res.status(409).json({ error: "Someone else was adding a job at the same time. Please send it again." });
}

async function removeJob(req, res) {
  const url = new URL(req.url, "http://x");
  const row = Number(url.searchParams.get("row"));
  const line = url.searchParams.get("line") || "";
  if (!Number.isInteger(row) || row < MESSAGE_ROWS.first || row > MESSAGE_ROWS.last) return res.status(400).json({ error: "Bad row." });
  const current = await getValues(`Messages!A${row}`);
  if (!current[0] || current[0][0] !== line) return res.status(409).json({ error: "That line has changed on the sheet. Refresh and try again." });
  await setValues(`Messages!A${row}`, [[""]]);
  res.status(200).json({ removed: row });
}
