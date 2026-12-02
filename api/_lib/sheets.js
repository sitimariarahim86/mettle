// Minimal Google Sheets client for Vercel functions.
// Signs a service-account JWT with Node's crypto (no extra dependencies).
import crypto from "node:crypto";

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const MESSAGE_ROWS = { first: 2, last: 61 };

let cachedToken = null;

function b64url(input) {
  return Buffer.from(input).toString("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function config() {
  const email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
  const key = (process.env.GOOGLE_PRIVATE_KEY || "").replace(/\\n/g, "\n");
  const sheetId = process.env.SHEET_ID;
  if (!email || !key || !sheetId) {
    const err = new Error("Server is missing GOOGLE_SERVICE_ACCOUNT_EMAIL, GOOGLE_PRIVATE_KEY or SHEET_ID.");
    err.status = 500;
    throw err;
  }
  return { email, key, sheetId };
}

async function accessToken() {
  if (cachedToken && cachedToken.exp > Date.now() + 60_000) return cachedToken.token;
  const { email, key } = config();
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = b64url(JSON.stringify({
    iss: email,
    scope: "https://www.googleapis.com/auth/spreadsheets",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  }));
  const signer = crypto.createSign("RSA-SHA256");
  signer.update(`${header}.${claim}`);
  const sig = signer.sign(key).toString("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${header}.${claim}.${sig}` }),
  });
  const data = await res.json();
  if (!res.ok) {
    const err = new Error("Google sign-in failed: " + (data.error_description || data.error || res.status));
    err.status = 502;
    throw err;
  }
  cachedToken = { token: data.access_token, exp: Date.now() + data.expires_in * 1000 };
  return cachedToken.token;
}

async function sheetsFetch(path, init = {}) {
  const { sheetId } = config();
  const token = await accessToken();
  const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${sheetId}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init.headers || {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error("Google Sheets error: " + ((data.error && data.error.message) || res.status));
    err.status = res.status === 403 || res.status === 404 ? res.status : 502;
    throw err;
  }
  return data;
}

// ---------- mock mode (MOCK=1) for local testing without Google ----------
const mock = {
  messages: Array.from({ length: 60 }, () => ""),
  rateCard: [
    ["WH", "MNX", "", "Warehouse assistant - basic hours 9am-6pm ($15/hr x 9hrs)", "pax-day", "$135.00", "Y", "1"],
    ["OT", "MNX", "", "Warehouse assistant - overtime hours ($20/hr)", "hr", "$20.00", "N", "0"],
    ["WGQ-GL", "MNX", "MNX Global Logistics Pte Ltd", "White glove for Qiagen", "pax", "$60.00", "N", "0"],
    ["A-NTFH", "Arjo", "Arjo", "Delivery assistants - Ng Teng Fong Hospital (9am-6pm)", "pax-day", "$153.00", "N", "0"],
    ["GMX", "Genomax", "Genomax", "Ad-hoc courier", "day", "$150.00", "N", "1"],
  ],
};
const isMock = () => process.env.MOCK === "1";

export async function getValues(range) {
  if (isMock()) return mockGet(range);
  const data = await sheetsFetch(`/values/${encodeURIComponent(range)}?valueRenderOption=FORMATTED_VALUE`);
  return data.values || [];
}

export async function setValues(range, values) {
  if (isMock()) return mockSet(range, values);
  return sheetsFetch(`/values/${encodeURIComponent(range)}?valueInputOption=USER_ENTERED`, {
    method: "PUT",
    body: JSON.stringify({ range, values }),
  });
}

function mockGet(range) {
  if (range.startsWith("'Rate Card'")) return mock.rateCard;
  const single = /^Messages!A(\d+)$/.exec(range);
  if (single) {
    const v = mock.messages[Number(single[1]) - 2];
    return v ? [[v]] : [];
  }
  if (range.startsWith("Messages!A")) {
    return mock.messages.map((line) => {
      if (!line) return [];
      const [code, date, qty, ...note] = line.split(" ");
      const known = mock.rateCard.some((r) => r[0] === code);
      return [line, code, date, "", "", date, qty || "1", note.join(" "), known ? "OK" : "Unknown code"];
    });
  }
  if (range.startsWith("'Week Summary'!A2")) return [["Week of 30 Nov 2026 to 06 Dec 2026"]];
  if (range.startsWith("'Week Summary'")) {
    const rows = mock.rateCard.map((r) => [r[0], r[1], r[2], r[3], "1", "1", r[5], "", "-", "", "", "Set worker pay", ""]);
    while (rows.length < 38) rows.push([]);
    rows.push(["", "", "", "Total this week", "", "", "$518.00", "", "-", "Incomplete", ""]);
    rows.push(["", "", "", "Messages needing attention (orange rows on Messages)", "", "", "0"]);
    rows.push(["", "", "", "Lines with a flag on Week Log", "", "", "0"]);
    rows.push(["", "", "", "Services below target margin", "", "", "0"]);
    rows.push(["", "", "", "Services missing worker pay rate", "", "", String(mock.rateCard.length)]);
    rows.push(["", "", "", "Services billed but not yet confirmed (column M)", "", "", String(mock.rateCard.length)]);
    return rows;
  }
  return [];
}

function mockSet(range, values) {
  const m = /^Messages!A(\d+)$/.exec(range);
  if (m) mock.messages[Number(m[1]) - 2] = String(values[0][0] || "");
  return {};
}

// ---------- shared helpers ----------
export function dayText(iso) {
  const [, m, d] = iso.split("-").map(Number);
  return `${d}${MON[m - 1]}`;
}

export function cleanNote(s) {
  return String(s || "").replace(/[^\w.:/#-]+/g, " ").trim().split(/\s+/).filter(Boolean).slice(0, 4).join(" ");
}

export function cleanCode(s) {
  return String(s || "").toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 12);
}

export function requirePin(req, res) {
  // APP_PIN is optional. Leave it unset and anyone with the link can use the app.
  const pin = process.env.APP_PIN;
  if (!pin) return true;
  const given = String(req.headers["x-app-pin"] || "");
  const a = Buffer.from(given);
  const b = Buffer.from(pin);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    res.status(401).json({ error: "Wrong PIN." });
    return false;
  }
  return true;
}

export function sendError(res, err) {
  const status = err.status || 500;
  res.status(status).json({ error: err.message || "Something went wrong." });
}

export async function readBody(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") return JSON.parse(req.body || "{}");
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks).toString("utf8");
  return raw ? JSON.parse(raw) : {};
}
