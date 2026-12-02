// Mettle Jobs front end. Talks to /api/* (Vercel functions) which read and write the Google Sheet.
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const $ = (id) => document.getElementById(id);
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} },
  del(k) { try { localStorage.removeItem(k); } catch {} },
};

let pin = store.get("mj-pin") || "";
let pinNeeded = false; // only true when the server has APP_PIN set
let codes = [];
let client = store.get("mj-client");
let tab = store.get("mj-tab") || "add";

// ---------- helpers ----------
const money = (n) => (typeof n === "number" && isFinite(n)) ? "$" + n.toLocaleString("en-SG", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "";
const todayISO = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const dayText = (iso) => { const [, m, d] = iso.split("-").map(Number); return d + MON[m - 1]; };
const prettyDate = (iso) => { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d).toLocaleDateString("en-SG", { weekday: "short", day: "numeric", month: "short" }); };
const cleanNote = (s) => s.replace(/[^\w.:/#-]+/g, " ").trim().split(/\s+/).filter(Boolean).slice(0, 4).join(" ");
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
function showStatus(msg) { $("status").textContent = msg || ""; $("status").hidden = !msg; }

async function api(path, opts = {}) {
  if (!navigator.onLine) throw new Error("You're offline. Connect to the internet and try again.");
  const res = await fetch(path, { ...opts, headers: { "Content-Type": "application/json", "x-app-pin": pin, ...(opts.headers || {}) } });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) { pinNeeded = true; logout(pin ? "That PIN didn't work. Enter it again." : ""); throw new Error("PIN needed."); }
  if (!res.ok) throw new Error(data.error || "Something went wrong (" + res.status + ").");
  return data;
}

// ---------- views ----------
function show(view) {
  const authed = view !== "pin";
  $("view-pin").hidden = authed;
  $("tabs").hidden = !authed;
  $("logout").hidden = !authed || !pinNeeded;
  $("view-add").hidden = view !== "add";
  $("view-list").hidden = view !== "add";
  $("view-week").hidden = view !== "week";
  $("tab-add").setAttribute("aria-selected", view === "add");
  $("tab-week").setAttribute("aria-selected", view === "week");
  if (authed) { tab = view; store.set("mj-tab", view); }
  if (view === "week") loadWeek();
  if (view === "add") loadJobs();
}
$("tab-add").onclick = () => show("add");
$("tab-week").onclick = () => show("week");

function logout(msg) {
  pin = ""; store.del("mj-pin"); codes = [];
  show("pin"); showStatus(msg || "");
}
$("logout").onclick = () => logout();

$("pinform").onsubmit = async (e) => {
  e.preventDefault();
  pin = $("pin").value.trim();
  showStatus("");
  try { await loadCodes(); store.set("mj-pin", pin); $("pin").value = ""; show(tab); }
  catch (err) { if (pin) showStatus(err.message); }
};

// ---------- job form ----------
async function loadCodes() {
  const data = await api("/api/codes");
  codes = data.codes || [];
  renderClients();
}
function renderClients() {
  const groups = [...new Set(codes.map((c) => c.client).filter(Boolean))];
  if (!client || !groups.includes(client)) client = groups[0] || null;
  const box = $("clients"); box.textContent = "";
  groups.forEach((g) => {
    const b = el("button", "chip", g); b.type = "button"; b.setAttribute("aria-pressed", g === client);
    b.onclick = () => { client = g; store.set("mj-client", g); renderClients(); };
    box.appendChild(b);
  });
  const sel = $("job"); const prev = sel.value; sel.textContent = "";
  codes.filter((c) => c.client === client).forEach((c) => {
    const o = el("option", null, c.desc + (c.billto && c.billto !== c.client ? " · " + c.billto.replace(" Pte Ltd", "") : ""));
    o.value = c.code; sel.appendChild(o);
  });
  if ([...sel.options].some((o) => o.value === prev)) sel.value = prev;
  onJobChange();
}
const current = () => codes.find((c) => c.code === $("job").value);
function onJobChange() {
  const c = current();
  $("qtylbl").textContent = c && c.unit === "hr" ? "Hours" : "How many people";
  updatePreview();
}
function updatePreview() {
  const c = current(); const q = parseFloat($("qty").value); const iso = $("date").value;
  if (!c || !iso || !(q >= 0)) { $("pvline").textContent = "Pick a job, date and number"; $("pvamt").textContent = ""; return; }
  $("pvline").textContent = [c.code, dayText(iso), q, cleanNote($("note").value)].filter((v) => v !== "").join(" ");
  $("pvamt").textContent = typeof c.rate === "number" ? "Bill " + money(c.rate * q) : "";
}
$("job").onchange = onJobChange;
["qty", "date", "note"].forEach((id) => $(id).addEventListener("input", updatePreview));
const step = () => { const c = current(); return c && c.unit === "hr" ? 0.25 : 1; };
$("minus").onclick = () => { $("qty").value = Math.max(0, (parseFloat($("qty").value) || 0) - step()); updatePreview(); };
$("plus").onclick = () => { $("qty").value = (parseFloat($("qty").value) || 0) + step(); updatePreview(); };
$("date").value = todayISO();

$("send").onclick = async () => {
  const msg = $("sendmsg"); const c = current(); const q = parseFloat($("qty").value); const iso = $("date").value;
  msg.hidden = false;
  if (!c || !iso || !(q >= 0)) { msg.className = "toast err"; msg.textContent = "Pick a job, a date and how many before sending."; return; }
  $("send").disabled = true; msg.className = "toast"; msg.textContent = "Sending…";
  try {
    await api("/api/jobs", { method: "POST", body: JSON.stringify({ code: c.code, date: iso, qty: q, note: $("note").value }) });
    msg.className = "toast ok";
    msg.textContent = "Sent: " + c.code + " on " + prettyDate(iso) + ", " + q + (c.unit === "hr" ? " hrs" : " pax") + ".";
    $("note").value = ""; updatePreview(); loadJobs();
  } catch (err) { msg.className = "toast err"; msg.textContent = err.message; }
  $("send").disabled = false;
};

// ---------- jobs on the sheet ----------
async function loadJobs() {
  const ul = $("joblist");
  try {
    const { jobs } = await api("/api/jobs");
    ul.textContent = "";
    if (!jobs.length) { const li = el("li"); const s = el("span", "jobtxt", "No jobs on the sheet for this week yet."); s.style.gridColumn = "1/-1"; li.appendChild(s); ul.appendChild(li); return; }
    jobs.slice().reverse().forEach((j) => {
      const c = codes.find((x) => x.code === j.code);
      const li = el("li");
      li.appendChild(el("span", "code", j.code || "?"));
      const t = el("span", "jobtxt", j.line);
      t.appendChild(el("small", null, c ? c.desc : "Code not on Rate Card"));
      li.appendChild(t);
      const right = el("span", "right");
      const ok = j.status === "OK";
      right.appendChild(el("span", "pill " + (ok ? "done" : "warn"), ok ? "OK" : (j.status || "Check")));
      const x = el("button", "x", "Remove");
      x.onclick = async () => {
        x.disabled = true;
        try { await api("/api/jobs?row=" + j.row + "&line=" + encodeURIComponent(j.line), { method: "DELETE" }); loadJobs(); }
        catch (err) { showStatus(err.message); x.disabled = false; }
      };
      right.appendChild(x);
      li.appendChild(right);
      ul.appendChild(li);
    });
  } catch (err) { if (!$("view-pin").hidden) return; showStatus(err.message); }
}
$("reloadjobs").onclick = loadJobs;

// ---------- this week ----------
async function loadWeek() {
  $("refresh").disabled = true; showStatus("");
  try {
    const w = await api("/api/week");
    $("weektitle").textContent = w.title;
    const st = $("stats"); st.textContent = "";
    [["To bill", w.totals.bill], ["Worker pay", w.totals.workerPay && w.totals.workerPay !== "-" ? w.totals.workerPay : "Not set"],
      ["Margin", w.totals.margin === "Incomplete" ? "Set worker pay" : w.totals.margin], ["Margin %", w.totals.marginPct]]
      .forEach(([k, v]) => { const d = el("div", "stat"); d.append(el("b", null, v || "—"), el("span", null, k)); st.appendChild(d); });
    const cl = $("checks"); cl.textContent = "";
    w.checks.forEach((c) => { const li = el("li", parseFloat(c.value) > 0 ? "bad" : ""); li.append(el("span", null, c.label), el("b", null, c.value)); cl.appendChild(li); });
    const t = $("sumtable"); t.textContent = "";
    const head = el("tr");
    ["Code", "Client", "Qty", "Bill", "Worker pay", "Margin", "Check", "OK'd"].forEach((h, i) => { const th = el("th", [2, 3, 4, 5].includes(i) ? "num" : "", h); head.appendChild(th); });
    t.appendChild(head);
    if (!w.services.length) { const r = el("tr"); const td = el("td", null, "No jobs billed for this week yet."); td.colSpan = 8; r.appendChild(td); t.appendChild(r); }
    w.services.forEach((s) => {
      const r = el("tr");
      const code = el("td"); code.appendChild(el("span", "code", s.code)); r.appendChild(code);
      r.appendChild(el("td", null, s.client));
      r.appendChild(el("td", "num", s.qty));
      r.appendChild(el("td", "num", s.bill));
      r.appendChild(el("td", "num", s.workerPay));
      r.appendChild(el("td", "num", s.margin ? s.margin + (s.marginPct ? " (" + s.marginPct + ")" : "") : ""));
      const flag = [s.flags, s.marginCheck].filter(Boolean).join("; ");
      const fc = el("td"); if (flag) fc.appendChild(el("span", "pill warn", flag)); r.appendChild(fc);
      const ok = el("td"); ok.appendChild(el("span", "pill " + (s.confirmed ? "done" : "new"), s.confirmed ? "Yes" : "No")); r.appendChild(ok);
      t.appendChild(r);
    });
  } catch (err) { if ($("view-pin").hidden) showStatus(err.message); }
  $("refresh").disabled = false;
}
$("refresh").onclick = loadWeek;

// ---------- install (PWA) ----------
let installEvt = null;
window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installEvt = e; $("install").hidden = false; });
$("install").onclick = async () => { if (!installEvt) return; installEvt.prompt(); await installEvt.userChoice; installEvt = null; $("install").hidden = true; };
window.addEventListener("appinstalled", () => { $("install").hidden = true; });
if ("serviceWorker" in navigator) window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {}));

// ---------- boot ----------
(async () => {
  try { await loadCodes(); show(tab); }
  catch (err) { if (!pinNeeded) { show(tab); showStatus(err.message); } }
})();
