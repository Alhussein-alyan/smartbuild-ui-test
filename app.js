/* ==========================================================================
   SmartBuild HQ · Building Operations dashboard
   --------------------------------------------------------------------------
   CONFIGURATION: point API_BASE_URL at the FastAPI backend.
     Local      : http://127.0.0.1:8000
     Production : https://your-backend.example.com  (HTTPS is required when the
                  page is served from GitHub Pages)
   Or override without editing code:  index.html?api=https://your-backend
   ========================================================================== */
const API_BASE_URL = "https://web-production-9508f6de.up.railway.app";

const AUTO_REFRESH_MS = 30000;
const REQUEST_TIMEOUT_MS = 15000;
const SLA_MS = 250;
const EVENTS_PER_PAGE = 10;
/* -------------------------------------------------------------------------- */

const API = (new URLSearchParams(location.search).get("api") || API_BASE_URL).replace(/\/+$/, "");

const ZONE_META = {
  "ZONE-WRK": "Open workspace",
  "ZONE-CNF": "Conference hall",
  "ZONE-SRV": "Server room",
  "ZONE-HVC": "HVAC mechanical",
  "ZONE-HVAC": "HVAC mechanical",
};
const PLAN_ORDER = ["ZONE-WRK", "ZONE-CNF", "ZONE-SRV", "ZONE-HVC", "ZONE-HVAC"];

const SAMPLE_RUNS = [
  [1, "05:00", 1.96, 19], [2, "06:00", 2.05, 22], [3, "07:00", 2.11, 25], [4, "08:00", 1.93, 20], [5, "09:00", 2.08, 23],
  [6, "09:00", 1.98, 20], [7, "10:00", 2.03, 24], [8, "11:00", 1.90, 18], [9, "12:00", 2.17, 27], [10, "13:00", 1.99, 23], [11, "14:00", 2.00, 21],
].map(([n, at, dur, rows]) => ({ n, at, dur, read: rows, written: rows, status: "SUCCESS" }));
SAMPLE_RUNS[5].at = "9:00";

const $ = (id) => document.getElementById(id);
const S = {
  route: "overview",
  zone: "",
  data: null,
  loading: false,
  reqId: 0,
  timer: null,
  auto: false,
  theme: "dark",
  navCollapsed: false,
  drawerOpen: false,
  scope: 24,
  device: "",
  sev: "",
  astate: "",
  selZone: "",
  selEvent: null,
  evPage: 1,
  tab: "events",
  cache: {},
  charts: [],
  runs: SAMPLE_RUNS.map((r) => ({ ...r })),
  error: false,
};

/* ---------- helpers ---------- */
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const isNum = (v) => typeof v === "number" && isFinite(v);
const nf = (v, d = 1) => (isNum(v) ? v.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }) : "—");
const pad = (n) => String(n).padStart(2, "0");
const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const zName = (id) => ZONE_META[id] || (S.cache[id] && S.cache[id].name) || id;
const sensorName = (id) => String(id || "").replace(/-/g, " ");
const tsOf = (r) => new Date(r.event_timestamp).getTime();
const hhmmss = (iso) => { const d = new Date(iso); return isNaN(d) ? "—" : `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())} UTC`; };
const hhmm = (iso) => { const d = new Date(iso); return isNaN(d) ? "—" : `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`; };
const isAnom = (r) => r.is_anomaly === 1 || r.is_anomaly === true || (r.anomaly_reason && r.anomaly_reason !== "NORMAL");
const sevOf = (r) => (/OVERHEAT|BREACH|CRITICAL/i.test(r.anomaly_reason || "") ? "critical" : "warning");
const incidentName = (reason) => {
  const s = String(reason || "");
  if (/BREACH/i.test(s)) return "Thermal excursion";
  if (/SPIKE/i.test(s)) return "Signal spike";
  if (/HUMID/i.test(s)) return "Humidity drift";
  if (/CO2/i.test(s)) return "CO₂ elevation";
  if (/POWER/i.test(s)) return "Power surge";
  return s.toLowerCase().replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
};
const eventLabel = (r, i = 0) => "EVT " + String(r.event_id || i).replace(/-/g, "").slice(0, 6).toUpperCase();
const airQuality = (co2) => (!isNum(co2) ? "—" : co2 < 800 ? "Normal" : co2 < 1000 ? "Elevated" : "Poor");

const ICON = {
  grid: '<path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z"/>',
  building: '<rect x="5" y="3" width="14" height="18" rx="1.5"/><path d="M9 7h2M13 7h2M9 11h2M13 11h2M9 15h2M13 15h2"/>',
  flow: '<circle cx="5" cy="12" r="2"/><circle cx="19" cy="6" r="2"/><circle cx="19" cy="18" r="2"/><path d="M7 12h4l6-5M11 12l6 5"/>',
  play: '<circle cx="12" cy="12" r="9"/><path d="M10 8.5l5 3.5-5 3.5z"/>',
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20a2 2 0 0 0 4 0"/>',
  db: '<ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3"/>',
  chip: '<rect x="7" y="7" width="10" height="10" rx="1.5"/><path d="M10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4"/>',
  bolt: '<path d="M13 3L5 14h6l-1 7 8-11h-6z"/>',
  temp: '<path d="M10 14V5a2 2 0 0 1 4 0v9a4 4 0 1 1-4 0z"/>',
  drop: '<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/>',
  warn: '<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17v.5"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.7l1-1"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
};
const ico = (n, size = 14) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[n]}</svg>`;

const ROUTES = [
  ["overview", "Overview", "grid"],
  ["monitor", "Building Monitor", "building"],
  ["observability", "Pipeline Observability", "flow"],
  ["runs", "Pipeline Runs", "play"],
  ["alerts", "Alerts Center", "bell"],
  ["explorer", "Data Explorer", "db"],
];

/* ---------- theme & sidebar controls ---------- */
function themePalette() {
  const isLight = S.theme === "light";
  return {
    tick: isLight ? "#4b5f82" : "#8094bb",
    grid: isLight ? "rgba(30,64,125,.10)" : "rgba(110,150,240,.09)",
    tooltipBg: isLight ? "rgba(255,255,255,.97)" : "rgba(6,14,32,.96)",
    tooltipTitle: isLight ? "#0f1c33" : "#e6edfb",
    tooltipBody: isLight ? "#33476b" : "#c5d3f0",
    tooltipBorder: isLight ? "rgba(30,64,125,.22)" : "rgba(110,150,240,.3)",
    teal: isLight ? "#0d9488" : "#2ee6d0",
    tealBar: isLight ? "#0f766e" : "#22c3d0",
    violet: isLight ? "#6366f1" : "#8b8cf2",
    amber: isLight ? "#d97706" : "#f2b441",
    gaugeTrack: isLight ? "rgba(30,64,125,.15)" : "rgba(110,150,240,.18)",
  };
}

function applyTheme(mode, { redraw = true } = {}) {
  S.theme = mode === "light" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", S.theme);
  const iconEl = $("themeIcon");
  const labelEl = $("themeLabel");
  const btn = $("themeToggleBtn");
  if (iconEl) iconEl.innerHTML = ico(S.theme === "light" ? "sun" : "moon", 13);
  if (labelEl) labelEl.textContent = S.theme === "light" ? "Light" : "Dark";
  if (btn) btn.setAttribute("aria-pressed", String(S.theme === "light"));
  try { localStorage.setItem("sbhq.theme", S.theme); } catch (_) { /* ignore */ }
  if (redraw && S.data) render();
}

function applySidebarState() {
  const shell = $("appShell");
  const backdrop = $("sidebarBackdrop");
  const collapseBtn = $("sidebarCollapseBtn");
  const menuBtn = $("mobileMenuBtn");
  if (!shell) return;

  shell.classList.toggle("is-collapsed", S.navCollapsed);
  shell.classList.toggle("drawer-open", S.drawerOpen);
  if (backdrop) backdrop.hidden = !S.drawerOpen;
  if (collapseBtn) collapseBtn.setAttribute("aria-expanded", String(!S.navCollapsed));
  if (menuBtn) menuBtn.setAttribute("aria-expanded", String(S.drawerOpen));
  try { localStorage.setItem("sbhq.navCollapsed", S.navCollapsed ? "1" : "0"); } catch (_) { /* ignore */ }
}

function closeDrawer() {
  if (!S.drawerOpen) return;
  S.drawerOpen = false;
  applySidebarState();
}

/* ---------- networking ---------- */
async function getJSON(path, timeout = REQUEST_TIMEOUT_MS) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(API + path, { signal: ctrl.signal, headers: { Accept: "application/json" } });
    if (!res.ok) {
      let d = "";
      try { d = (await res.json()).detail || ""; } catch (_) { /* ignore */ }
      const e = new Error(`HTTP ${res.status}${d ? " · " + (typeof d === "string" ? d : JSON.stringify(d)) : ""}`);
      e.http = res.status; throw e;
    }
    return await res.json();
  } finally { clearTimeout(t); }
}

function explainError(err) {
  if (err.http) return `The backend answered with <strong>${esc(err.message)}</strong>. Check the backend logs, then refresh.`;
  if (err.name === "AbortError") return `The request to <code>${esc(API)}</code> timed out after ${REQUEST_TIMEOUT_MS / 1000}s. Check that the backend is reachable, then refresh.`;
  if (location.protocol === "https:" && API.startsWith("http:")) return `This page is served over HTTPS but the API is <code>${esc(API)}</code>. Browsers block that. Set <code>API_BASE_URL</code> to an HTTPS backend URL.`;
  return `Could not reach <code>${esc(API)}</code>. Make sure the FastAPI server is running and that CORS allows <code>${esc(location.origin)}</code>.`;
}

function setBanner(html, kind = "") {
  const b = $("banner");
  b.hidden = !html; b.className = "banner" + (kind ? " " + kind : ""); b.innerHTML = html || "";
}

function toast(msg) {
  const t = $("toast"); t.textContent = msg; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 2600);
}

function setPill(id, cls, text) {
  const el = $(id); el.className = "pill" + (cls ? " " + cls : "");
  const sp = el.querySelector("span"); if (sp) sp.textContent = text; else el.textContent = text;
}

async function refresh() {
  if (S.loading) return;
  const id = ++S.reqId;
  S.loading = true; $("refreshBtn").classList.add("spin"); $("refreshBtn").disabled = true;
  const qs = S.zone ? `?zone_id=${encodeURIComponent(S.zone)}` : "";
  checkHealth();
  try {
    const d = await getJSON(`/api/dashboard${qs}`);
    if (id !== S.reqId) return;
    S.data = {
      summary: (d && d.summary) || {},
      hourly: Array.isArray(d && d.zone_hourly_kpis) ? d.zone_hourly_kpis : [],
      readings: (Array.isArray(d && d.recent_readings) ? d.recent_readings : []).slice().sort((a, b) => tsOf(b) - tsOf(a)),
    };
    S.error = false; setBanner("");
    updateCache();
    if (!S.data.summary.total_events && !S.data.readings.length) setBanner(`<strong>No telemetry yet${S.zone ? " for " + esc(zName(S.zone)) : ""}.</strong> Events appear here once sensors publish data.`, "info");
  } catch (err) {
    if (id !== S.reqId) return;
    console.error("Dashboard fetch failed:", err);
    S.error = true;
    setBanner(`<strong>Dashboard data unavailable.</strong> ${explainError(err)}`);
    setPill("pillHealth", "bad", "API OFFLINE");
  } finally {
    if (id === S.reqId) { S.loading = false; $("refreshBtn").classList.remove("spin"); $("refreshBtn").disabled = false; }
    render();
  }
}

async function checkHealth() {
  try {
    const h = await getJSON("/health", 6000);
    S.storage = h.storage_account || "";
    setPill("pillHealth", h.status === "ok" ? "ok" : "warn", h.status === "ok" ? "SYSTEM HEALTHY" : "STATUS: " + String(h.status).toUpperCase());
  } catch (_) { setPill("pillHealth", "bad", "API OFFLINE"); }
}

/* ---------- derived model ---------- */
function hourTs(r) { return Date.parse(`${r.reading_date}T${pad(r.reading_hour)}:00:00Z`); }

function scoped() {
  const d = S.data; if (!d) return null;
  let readings = d.readings, hourly = d.hourly;
  if (S.scope > 0) {
    const newest = Math.max(...readings.map(tsOf), 0);
    if (newest) readings = readings.filter((r) => tsOf(r) >= newest - S.scope * 3600e3);
    const hn = Math.max(...hourly.map(hourTs), 0);
    if (hn) hourly = hourly.filter((r) => hourTs(r) >= hn - (S.scope - 1) * 3600e3);
  }
  return { summary: d.summary, readings, hourly };
}

function latestBySensor(readings) {
  const m = new Map();
  readings.forEach((r) => { if (!m.has(r.sensor_id)) m.set(r.sensor_id, r); });
  return [...m.values()].sort((a, b) => String(a.sensor_id).localeCompare(String(b.sensor_id)));
}

function updateCache() {
  const d = S.data;
  const devs = latestBySensor(d.readings);
  const byZ = {};
  devs.forEach((r) => (byZ[r.zone_id] = byZ[r.zone_id] || []).push(r));
  const hz = {};
  d.hourly.forEach((r) => { const o = (hz[r.zone_id] = hz[r.zone_id] || { p: 0, n: 0 }); o.p += r.total_power_kw || 0; o.n += r.reading_count || 1; });
  new Set([...Object.keys(byZ), ...Object.keys(hz)]).forEach((z) => {
    const ds = byZ[z] || [];
    const prev = S.cache[z] || {};
    S.cache[z] = {
      ...prev, id: z, name: (ds[0] && ds[0].zone_name) || prev.name || ZONE_META[z] || z,
      devices: ds.length ? ds : prev.devices || [],
      temp: ds.length ? avg(ds.map((r) => r.temperature_c)) : prev.temp,
      hum: ds.length ? avg(ds.map((r) => r.humidity_pct)) : prev.hum,
      co2: ds.length ? avg(ds.map((r) => r.co2_ppm)) : prev.co2,
      power: ds.length ? avg(ds.map((r) => r.power_kw)) : prev.power,
      last: ds.length ? ds[0].event_timestamp : prev.last,
      anom: ds.some(isAnom),
      meanPower: hz[z] ? hz[z].p / hz[z].n : prev.meanPower,
    };
  });
  const first = d.readings[0];
  if (first) S.building = `${first.building_name || first.building_id}`;
}

function zoneIds() {
  const ids = new Set(["ZONE-WRK", "ZONE-CNF", "ZONE-SRV", "ZONE-HVC"]);
  Object.keys(S.cache).forEach((z) => ids.add(z));
  if (S.zone) ids.add(S.zone);
  const ordered = PLAN_ORDER.filter((z) => ids.has(z));
  const rest = [...ids].filter((z) => !PLAN_ORDER.includes(z)).sort();
  return [...ordered, ...rest];
}

function deviceList() {
  const all = {}; Object.values(S.cache).forEach((c) => (c.devices || []).forEach((r) => (all[r.sensor_id] = r)));
  return Object.values(all).sort((a, b) => String(a.sensor_id).localeCompare(String(b.sensor_id)));
}

function isOnline(r, newest) { return newest - tsOf(r) <= 15 * 60e3; }

function alertsModel(m) {
  const rows = m.readings.filter(isAnom);
  const active = new Set(latestBySensor(S.data.readings).filter(isAnom).map((r) => r.sensor_id));
  const groups = new Map();
  rows.forEach((r) => {
    const k = `${r.sensor_id}|${r.anomaly_reason}`;
    const g = groups.get(k) || { name: incidentName(r.anomaly_reason), device: r.sensor_id, zone: r.zone_name || r.zone_id, sev: sevOf(r), count: 0, last: r.event_timestamp, active: false };
    g.count++; if (tsOf(r) > new Date(g.last).getTime()) g.last = r.event_timestamp; if (active.has(r.sensor_id)) g.active = true;
    groups.set(k, g);
  });
  let list = [...groups.values()].sort((a, b) => (a.sev === b.sev ? new Date(b.last) - new Date(a.last) : a.sev === "critical" ? -1 : 1));
  if (S.sev) list = list.filter((g) => g.sev === S.sev);
  if (S.astate) list = list.filter((g) => (S.astate === "active") === g.active);
  if (S.device) list = list.filter((g) => g.device === S.device);
  const flat = rows.filter((r) => (!S.sev || sevOf(r) === S.sev) && (!S.device || r.sensor_id === S.device));
  const per = {}; flat.forEach((r) => { const o = (per[r.sensor_id] = per[r.sensor_id] || { c: 0, w: 0, zone: r.zone_name || r.zone_id }); sevOf(r) === "critical" ? o.c++ : o.w++; });
  const top = Object.entries(per).sort((a, b) => b[1].c + b[1].w - (a[1].c + a[1].w))[0];
  return { list, flat, active: active.size, crit: flat.filter((r) => sevOf(r) === "critical").length, warn: flat.filter((r) => sevOf(r) === "warning").length, top, total: S.data.summary.total_anomalies ?? rows.length };
}

/* ---------- view helpers ---------- */
const kpi = (label, value, unit, note, noteCls, icon, iconCls) => `
  <article class="card kpi"><span class="label">${esc(label)}</span><span class="ico ${iconCls || ""}">${ico(icon)}</span>
  <span class="value">${esc(value)}${unit ? `<small>${esc(unit)}</small>` : ""}</span><span class="note ${noteCls || ""}">${esc(note)}</span></article>`;
const head = (eyebrow, title, lede, right) => `<div class="page-head"><div><p class="eyebrow">${eyebrow}</p><h1>${title}</h1><p class="lede">${lede}</p></div>${right || ""}</div>`;
const scopeLabel = () => (S.scope ? `Last ${S.scope} hours` : "All loaded data");
const skeletonKpis = (n) => `<div class="grid g${n}">${Array.from({ length: n }, () => `<div class="card kpi skel"><span class="label">Loading</span><span class="value">0000</span><span class="note">Loading</span></div>`).join("")}</div>`;
const sampleTag = `<span class="tag amber" title="Pipeline metrics are not exposed by /api/dashboard">SAMPLE DATA</span>`;
function select(id, label, options, value) {
  return `<label class="filter"><span>${label}</span><select data-filter="${id}" aria-label="${label}">${options.map(([v, t]) => `<option value="${esc(v)}"${String(v) === String(value) ? " selected" : ""}>${esc(t)}</option>`).join("")}</select></label>`;
}
const zoneOptions = () => [["", "All zones"], ...zoneIds().map((z) => [z, `${z} · ${zName(z)}`])];
const timeOptions = () => [["24", "Last 24 hours"], ["12", "Last 12 hours"], ["6", "Last 6 hours"], ["0", "All loaded data"]];

/* ---------- charts ---------- */
function chartsOk() { return typeof Chart !== "undefined"; }
function killCharts() { S.charts.forEach((c) => c.destroy()); S.charts = []; }
function baseOpts(extra = {}) {
  const p = themePalette();
  Chart.defaults.color = p.tick;
  Chart.defaults.font.family = '"Inter",system-ui,sans-serif';
  Chart.defaults.font.size = 10.5;
  return {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: "index", intersect: false },
    plugins: {
      legend: { display: false },
      tooltip: {
        backgroundColor: p.tooltipBg,
        titleColor: p.tooltipTitle,
        bodyColor: p.tooltipBody,
        borderColor: p.tooltipBorder,
        borderWidth: 1,
        padding: 10,
      },
    },
    scales: {
      x: { grid: { display: false }, ticks: { color: p.tick, maxRotation: 0, autoSkipPadding: 14 } },
      y: { grid: { color: p.grid }, ticks: { color: p.tick } },
    },
    ...extra,
  };
}
function grad(ctx, color) {
  const g = ctx.createLinearGradient(0, 0, 0, 260); g.addColorStop(0, color + "55"); g.addColorStop(1, color + "00"); return g;
}
function draw(id, config) {
  const el = $(id); if (!el) return;
  if (!chartsOk()) { el.parentElement.querySelector(".chart-empty").hidden = false; el.parentElement.querySelector(".chart-empty").textContent = "Chart library failed to load. Check your connection."; el.style.visibility = "hidden"; return; }
  S.charts.push(new Chart(el, config));
}
function emptyChart(id, msg) { const el = $(id); if (!el) return; const e = el.parentElement.querySelector(".chart-empty"); e.hidden = false; e.textContent = msg; el.style.visibility = "hidden"; }
const chartBox = (id, cls = "") => `<div class="chart-box ${cls}"><canvas id="${id}"></canvas><div class="chart-empty" hidden></div></div>`;

/* ---------- pages ---------- */
function pageOverview(m) {
  const p = themePalette();
  const sm = m.summary, devs = latestBySensor(S.data.readings), newest = Math.max(...S.data.readings.map(tsOf), 0);
  const online = devs.filter((r) => isOnline(r, newest)).length;
  const span = S.data.readings.length > 1 ? (tsOf(S.data.readings[0]) - tsOf(S.data.readings[S.data.readings.length - 1])) / 1000 : 0;
  const tput = span > 0 ? S.data.readings.length / span : null;
  const ids = zoneIds();
  if (!S.selZone || !ids.includes(S.selZone)) S.selZone = ids.find((z) => S.cache[z]) || ids[0];
  const z = S.cache[S.selZone] || { devices: [] };
  const zi = ids.indexOf(S.selZone) + 1;
  const okZone = z.devices.length && z.devices.every((r) => !isAnom(r) && r.temperature_c >= 18 && r.temperature_c <= 24 && r.humidity_pct >= 40 && r.humidity_pct <= 60);
  const bad = z.devices.filter((r) => isAnom(r) || r.temperature_c > 24 || r.temperature_c < 18 || r.humidity_pct < 40 || r.humidity_pct > 60).length;
  const lastTs = z.last ? hhmmss(z.last) : "—";
  const gauge = (val, min, max, color) => {
    const ratio = isNum(val) ? Math.max(0, Math.min(1, (val - min) / (max - min))) : 0;
    return `<svg viewBox="0 0 100 60" aria-hidden="true"><path d="M10 52 A40 40 0 0 1 90 52" fill="none" stroke="${p.gaugeTrack}" stroke-width="7" stroke-linecap="round"/><path d="M10 52 A40 40 0 0 1 90 52" fill="none" stroke="${color}" stroke-width="7" stroke-linecap="round" stroke-dasharray="${(125.66 * ratio).toFixed(1)} 200"/></svg>`;
  };
  const tOk = isNum(z.temp) && z.temp >= 18 && z.temp <= 24, hOk = isNum(z.hum) && z.hum >= 40 && z.hum <= 60;
  const tile = (id) => {
    const c = S.cache[id];
    return `<button type="button" class="zone${S.selZone === id ? " sel" : ""}${c && c.anom ? " alert" : ""}" data-zone-sel="${esc(id)}"><span class="zd"></span><span class="zn">${esc(zName(id)).toUpperCase()}</span><span class="zt">${c && isNum(c.temp) ? nf(c.temp, 1) + "°C" : "—"} · ${c ? c.devices.length : 0} devices</span></button>`;
  };
  return `
  ${head("01 / CONTROL ROOM", "Overview", "Building telemetry and data health at a glance.", `<span class="head-btn" style="cursor:default">Snapshot · ${newest ? hhmm(new Date(newest).toISOString()) : "—"}</span>`)}
  <div class="grid g3">
    ${kpi("DEVICES ONLINE", `${online}/${devs.length}`, "", devs.length && online === devs.length ? "All devices reporting" : `${devs.length - online} not reporting`, devs.length && online === devs.length ? "" : "amber", "chip")}
    ${kpi("EVENT THROUGHPUT", tput === null ? "—" : nf(tput, 1) + "/s", "", "Ingestion snapshot", "", "bolt")}
    ${kpi("END TO END LATENCY", "177", "ms", "Below the 250 ms SLA", "", "clock")}
  </div>
  <div class="grid g-map">
    <section class="card panel">
      <header class="panel-head"><div><h2>Building map</h2><p class="sub">${esc(S.building || "SmartBuild HQ Tower")} · Level 01</p></div><span class="tag">${ids.length} ZONES</span></header>
      <div class="plan">
        <div class="plan-grid">${ids.map(tile).join("")}</div>
        <div class="plan-foot"><span>F01 / TELEMETRY FLOOR PLAN</span><span>N ↑</span></div>
      </div>
      <div class="legend"><span><i style="background:var(--teal)"></i>Selected zone</span><span><i style="background:var(--violet)"></i>Reporting sensor</span></div>
    </section>
    <section class="card panel">
      <header class="panel-head"><div><h2>Zone detail</h2><p class="sub">Zone ${pad(zi)} ${esc(zName(S.selZone))}</p></div><span class="tag ${z.devices.length ? "green" : "mute"}">${z.devices.length ? "ONLINE" : "NO DATA"}</span></header>
      <div class="gauges">
        <div class="gauge"><span class="gl">Temp</span>${gauge(z.temp, 10, 40, tOk ? p.teal : p.amber)}<div class="gv">${isNum(z.temp) ? nf(z.temp, 1) + "°C" : "—"}</div><div class="gt">18–24°C target</div></div>
        <div class="gauge"><span class="gl">Humidity</span>${gauge(z.hum, 0, 100, hOk ? p.violet : p.amber)}<div class="gv">${isNum(z.hum) ? nf(z.hum, 0) + "%" : "—"}</div><div class="gt" style="color:var(--violet)">40–60% target</div></div>
      </div>
      <div class="mini3">
        <div><div class="k">DEVICES</div><div class="v teal">${z.devices.length} online</div></div>
        <div><div class="k">POWER</div><div class="v">${isNum(z.power) ? nf(z.power, 1) + " kW" : "—"}</div></div>
        <div><div class="k">AIR QUALITY</div><div class="v">${airQuality(z.co2)}</div></div>
      </div>
      <p class="zd-note">Latest reading · ${lastTs}</p>
      <p class="zd-note ${okZone ? "ok" : ""}">${!z.devices.length ? "No sensors reporting in this zone." : okZone ? `${z.devices.length === 2 ? "Both" : "All " + z.devices.length} sensors are within operating range.` : `${bad} sensor${bad === 1 ? " is" : "s are"} outside operating range.`}</p>
      <div class="row-btns"><button class="head-btn" data-go="monitor">View devices →</button><button class="head-btn" data-go="explorer">Explore data</button></div>
    </section>
  </div>
  <section class="card panel">
    <header class="panel-head"><div><h2>Telemetry path</h2><p class="sub">Snapshot of the four data layers</p></div></header>
    <div class="path">
      <div class="chip"><b>01 BRONZE</b> ${nf(sm.total_events, 0)} <span>events</span></div>
      <div class="chip amber"><b>02 STREAM</b> ${nf(sm.total_anomalies, 0)} <span>historical alerts</span></div>
      <div class="chip violet"><b>03 SILVER</b> ${nf(sm.total_events, 0)} <span>rows</span></div>
      <div class="chip blue"><b>04 GOLD</b> ${nf(S.data.hourly.length, 0)} <span>KPIs</span></div>
      <button class="head-btn" data-go="observability">View pipeline →</button>
    </div>
  </section>`;
}

function pageMonitor(m) {
  const p = themePalette();
  const devAll = deviceList(), newest = Math.max(...S.data.readings.map(tsOf), 0);
  let devs = latestBySensor(S.data.readings);
  if (!S.zone) devs = devAll.length > devs.length ? devAll : devs;
  const shown = S.device ? devs.filter((r) => r.sensor_id === S.device) : devs;
  const online = devs.filter((r) => isOnline(r, newest)).length;
  const hum = {}; m.hourly.forEach((r) => { const k = hourTs(r); const o = (hum[k] = hum[k] || { w: 0, h: 0 }); const n = r.reading_count || 1; o.w += n; o.h += (r.avg_humidity_pct || 0) * n; });
  const hk = Object.keys(hum).map(Number).sort((a, b) => a - b);
  const hv = hk.map((k) => +(hum[k].h / hum[k].w).toFixed(1));
  const zoneIdsShown = zoneIds().filter((z) => S.cache[z] && isNum(S.cache[z].meanPower));
  const zcount = new Set(devs.map((r) => r.zone_id)).size;
  const rows = shown.map((r) => `<tr><td class="b">${esc(sensorName(r.sensor_id))}</td><td>${esc(r.zone_name || zName(r.zone_id))}</td><td>${nf(r.temperature_c, 1)}°C</td><td>${nf(r.humidity_pct, 0)}%</td><td>${nf(r.power_kw, 1)} kW</td><td class="m">${hhmmss(r.event_timestamp)}</td><td>${isOnline(r, newest) ? '<span class="badge b-ok">ONLINE</span>' : '<span class="badge b-mute">OFFLINE</span>'}</td></tr>`).join("");
  const html = `
  ${head("02 / FACILITIES", "Building Monitor", "Track environmental conditions and device health across all four zones.", `<span class="head-btn" style="cursor:default">Facility 01</span>`)}
  <div class="filters">${select("zone", "Zone", zoneOptions(), S.zone)}${select("device", "Device ID", [["", "All devices"], ...devAll.map((r) => [r.sensor_id, sensorName(r.sensor_id)])], S.device)}${select("scope", "Time Window", timeOptions(), String(S.scope))}</div>
  <div class="grid g4">
    ${kpi("ONLINE DEVICES", `${online}/${devs.length}`, "", `${zcount} monitored zones`, "", "chip")}
    ${kpi("AVG TEMPERATURE", nf(avg(devs.map((r) => r.temperature_c)), 1), "°C", "Current snapshot", "", "temp", "amber")}
    ${kpi("AVG HUMIDITY", nf(avg(devs.map((r) => r.humidity_pct)), 0), "%", hv.length ? `${nf(Math.max(...hv), 0)}% Max in window` : "No data in window", "violet", "drop", "violet")}
    ${kpi("AVG POWER DEMAND", nf(avg(devs.map((r) => r.power_kw)), 1), "kW", "Across all zones", "amber", "bolt", "amber")}
  </div>
  <div class="grid g-mon">
    <section class="card panel"><header class="panel-head"><div><h2>Humidity Over Time</h2><p class="sub">Relative humidity all zones</p></div>${hv.length ? `<span class="tag">${nf(Math.max(...hv), 0)}% Max</span>` : ""}</header>${chartBox("cHum")}<div class="cl"><span><i style="background:var(--teal)"></i>Building avg.</span></div></section>
    <section class="card panel"><header class="panel-head"><div><h2>Avg Power Demand by Zone</h2><p class="sub">Mean demand kW per zone</p></div></header>${chartBox("cPow")}<div class="cl"><span><i style="background:var(--violet)"></i>Demand (kW)</span></div></section>
  </div>
  <section class="card panel"><header class="panel-head"><div><h2>Device fleet</h2><p class="sub">Latest readings by sensor</p></div><span class="tag">${shown.length} DEVICES</span></header>
    <div class="table-wrap"><table><thead><tr><th>DEVICE ID</th><th>ZONE</th><th>TEMPERATURE</th><th>HUMIDITY</th><th>ZONE DEMAND</th><th>LAST SEEN</th><th>STATUS</th></tr></thead>
    <tbody>${rows || `<tr><td colspan="7" class="empty-cell">No devices reporting for this selection.</td></tr>`}</tbody></table></div></section>`;
  return { html, after() {
    if (!hv.length) emptyChart("cHum", "No humidity data in this time window.");
    else draw("cHum", { type: "line", data: { labels: hk.map((k) => hhmm(new Date(k).toISOString()).replace(" UTC", "")), datasets: [{ data: hv, borderColor: p.teal, backgroundColor: (c) => grad(c.chart.ctx, p.teal), fill: true, tension: .35, pointRadius: 0, pointHoverRadius: 4, borderWidth: 2 }] }, options: baseOpts({ scales: { x: { grid: { display: false }, ticks: { color: p.tick, maxRotation: 0, autoSkipPadding: 18 } }, y: { min: 0, max: 100, grid: { color: p.grid }, ticks: { color: p.tick, callback: (v) => v + "%" } } } }) });
    if (!zoneIdsShown.length) emptyChart("cPow", "No power data yet.");
    else draw("cPow", { type: "bar", data: { labels: zoneIdsShown.map((z) => zName(z)), datasets: [{ data: zoneIdsShown.map((z) => +S.cache[z].meanPower.toFixed(2)), backgroundColor: p.violet, borderRadius: 4, maxBarThickness: 46 }] }, options: baseOpts({ scales: { x: { grid: { display: false }, ticks: { color: p.tick } }, y: { beginAtZero: true, grid: { color: p.grid }, ticks: { color: p.tick } } } }) });
  } };
}

function pageObservability(m) {
  const p = themePalette();
  const sm = m.summary;
  const p50 = Array.from({ length: 24 }, (_, i) => 144 + Math.round(11 * Math.sin(i * .9) + 5 * Math.cos(i * 2.1)));
  const p95 = Array.from({ length: 24 }, (_, i) => 262 + Math.round(18 * Math.sin(i * .7 + 1) + 6 * Math.cos(i * 1.7)));
  const html = `
  ${head("03 / DATA PLATFORM", "Pipeline Observability", "Follow telemetry from ingestion through the warehouse.", `<span class="head-btn" style="cursor:default">${scopeLabel()}</span>`)}
  <section class="card panel"><header class="panel-head"><div><h2>Pipeline flow</h2><p class="sub">Ingestion → processing → warehouse</p></div><span class="tag green">BROKER: HYBRID</span></header>
    <div class="flow">
      <div class="stage"><div class="sn">1. IOT → BRONZE</div><div class="sv">${nf(sm.total_events, 0)}<small>events</small></div><div class="sd">Raw sensor events</div></div>
      <div class="stage amber"><div class="sn">2. STREAM CONSUMER</div><div class="sv">${nf(sm.total_anomalies, 0)}<small>alerts</small></div><div class="sd">Historical detections</div></div>
      <div class="stage violet"><div class="sn">3. SILVER BATCH ETL</div><div class="sv">${nf(sm.total_events, 0)}<small>rows</small></div><div class="sd">Validated telemetry</div></div>
      <div class="stage blue"><div class="sn">4. GOLD SQL DW</div><div class="sv">${nf(S.data.hourly.length, 0)}<small>KPIs</small></div><div class="sd">Warehouse aggregates</div></div>
    </div>
    <div class="flow-line"><i style="left:0"></i><i style="left:25%"></i><i style="left:50%"></i><i style="left:75%"></i><i style="left:calc(100% - 7px)"></i></div>
    <div class="row-btns" style="margin-top:0"><button class="head-btn" data-go="explorer">Inspect events →</button><button class="head-btn" data-go="runs">View pipeline runs</button><button class="head-btn" data-go="alerts">Review alerts</button></div>
  </section>
  <div class="grid g3">
    ${kpi("P50 LATENCY", "144", "ms", "Median processing time", "", "clock")}
    ${kpi("P95 LATENCY", "278", "ms", "28 ms over SLA", "red", "warn", "red")}
    ${kpi("SLA THRESHOLD", "250", "ms", "End to end target", "amber", "clock", "amber")}
  </div>
  <section class="card panel"><header class="panel-head"><div><h2>End to end latency</h2><p class="sub">Percentile latency milliseconds</p></div><div style="display:flex;gap:6px;flex-wrap:wrap">${sampleTag}<span class="tag amber">250 ms SLA</span></div></header>${chartBox("cLat", "tall")}
    <div class="cl"><span><i style="background:var(--teal)"></i>P50: 144 ms</span><span><i style="background:var(--violet)"></i>P95: 278 ms</span></div></section>`;
  return { html, after() {
    const labels = Array.from({ length: 24 }, (_, i) => pad((15 + i) % 24) + ":00");
    draw("cLat", { type: "line", data: { labels, datasets: [
      { label: "P50", data: p50, borderColor: p.teal, backgroundColor: (c) => grad(c.chart.ctx, p.teal), fill: true, tension: .35, pointRadius: 0, borderWidth: 2 },
      { label: "P95", data: p95, borderColor: p.violet, tension: .35, pointRadius: 0, borderWidth: 2 },
      { label: "250 ms SLA", data: labels.map(() => SLA_MS), borderColor: p.amber, borderDash: [5, 4], pointRadius: 0, borderWidth: 1.5 }] },
      options: baseOpts({ scales: { x: { grid: { display: false }, ticks: { color: p.tick, maxRotation: 0, autoSkipPadding: 22 } }, y: { min: 0, max: 350, grid: { color: p.grid }, ticks: { color: p.tick } } } }) });
  } };
}

function pageRuns() {
  const p = themePalette();
  const runs = S.runs, last6 = runs.slice(-6).reverse();
  const avgDur = avg(runs.map((r) => r.dur));
  const html = `
  ${head("04 / DATA PLATFORM", "Pipeline Runs", "Review batch execution, duration, and data volumes.", `<button class="head-btn primary" data-act="trigger">Trigger New ETL Run</button>`)}
  <div class="grid g3">
    ${kpi("ETL RUNS", runs.length, "", "Runs in selected window", "", "play")}
    ${kpi("SUCCESS RATE", nf(100 * runs.filter((r) => r.status === "SUCCESS").length / runs.length, 0), "%", `${runs.filter((r) => r.status === "SUCCESS").length} of ${runs.length} completed`, "green", "check", "green")}
    ${kpi("AVG DURATION", nf(avgDur, 2), "s", "Mean execution time", "", "clock")}
  </div>
  <div class="grid g2-even">
    <section class="card panel"><header class="panel-head"><div><h2>Run duration</h2><p class="sub">Elapsed time per ETL run</p></div>${sampleTag}</header>${chartBox("cDur")}<div class="cl"><span><i style="background:var(--teal)"></i>Duration</span></div></section>
    <section class="card panel"><header class="panel-head"><div><h2>Rows read vs. written</h2><p class="sub">Recent ETL runs row volume</p></div>${sampleTag}</header>${chartBox("cRows")}<div class="cl"><span><i style="background:var(--teal)"></i>Read</span><span><i style="background:var(--violet)"></i>Written</span></div></section>
  </div>
  <section class="card panel"><header class="panel-head"><div><h2>Pipeline runs</h2><p class="sub">Most recent batch executions · 6 of ${runs.length}</p></div><span class="tag">${runs.length} TOTAL</span></header>
    <div class="table-wrap"><table><thead><tr><th>RUN ID</th><th>STARTED</th><th>DURATION</th><th>ROWS READ</th><th>ROWS WRITTEN</th><th>STATUS</th></tr></thead>
    <tbody>${last6.map((r) => `<tr><td class="b">ETL ${pad(r.n).padStart(3, "0")}</td><td>${r.at} UTC</td><td>${nf(r.dur, 2)}s</td><td>${r.read}</td><td>${r.written}</td><td><span class="badge b-ok">${r.status}</span></td></tr>`).join("")}</tbody></table></div></section>`;
  return { html, after() {
    const lab = runs.map((r) => "#" + String(r.n).padStart(3, "0"));
    draw("cDur", { type: "line", data: { labels: lab, datasets: [{ data: runs.map((r) => r.dur), borderColor: p.teal, backgroundColor: (c) => grad(c.chart.ctx, p.teal), fill: true, tension: .35, pointRadius: 2, borderWidth: 2 }] }, options: baseOpts({ scales: { x: { grid: { display: false }, ticks: { color: p.tick } }, y: { min: 0, max: 3, grid: { color: p.grid }, ticks: { color: p.tick, callback: (v) => v + "s" } } } }) });
    const r6 = runs.slice(-6);
    draw("cRows", { type: "bar", data: { labels: r6.map((r) => "#" + String(r.n).padStart(3, "0")), datasets: [{ label: "Read", data: r6.map((r) => r.read), backgroundColor: p.tealBar, borderRadius: 3 }, { label: "Written", data: r6.map((r) => r.written), backgroundColor: p.violet, borderRadius: 3 }] }, options: baseOpts({ scales: { x: { grid: { display: false }, ticks: { color: p.tick } }, y: { beginAtZero: true, grid: { color: p.grid }, ticks: { color: p.tick } } } }) });
  } };
}

function syncTimeScopeUI(val) {
  const strVal = String(val);
  const sel = $("timeScope");
  const labelEl = $("timeScopeLabel");
  const menu = $("timeScopeMenu");
  if (sel) sel.value = strVal;
  if (!menu) return;
  const items = [...menu.querySelectorAll("li[data-value]")];
  items.forEach((li) => {
    const active = li.dataset.value === strVal;
    li.setAttribute("aria-selected", String(active));
    if (active && labelEl) labelEl.textContent = li.textContent.trim();
  });
}

function setupTimeScopeDropdown() {
  const wrap = $("timeScopeDropdown");
  const btn = $("timeScopeBtn");
  const menu = $("timeScopeMenu");
  if (!wrap || !btn || !menu) return;

  const positionMenu = () => {
    const rect = btn.getBoundingClientRect();
    const menuWidth = Math.max(rect.width, 180);
    const left = Math.min(rect.left, window.innerWidth - menuWidth - 12);
    menu.style.width = `${menuWidth}px`;
    menu.style.left = `${Math.max(12, left)}px`;

    menu.hidden = false;
    const menuHeight = menu.offsetHeight || 160;
    const spaceBelow = window.innerHeight - rect.bottom;
    if (spaceBelow < menuHeight + 12 && rect.top > menuHeight + 12) {
      menu.style.top = `${Math.max(12, rect.top - menuHeight - 6)}px`;
    } else {
      menu.style.top = `${Math.min(window.innerHeight - menuHeight - 12, rect.bottom + 6)}px`;
    }
  };

  const closeMenu = () => {
    wrap.dataset.open = "false";
    btn.setAttribute("aria-expanded", "false");
    menu.hidden = true;
  };

  const openMenu = () => {
    wrap.dataset.open = "true";
    btn.setAttribute("aria-expanded", "true");
    positionMenu();
  };

  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    if (wrap.dataset.open === "true") closeMenu();
    else openMenu();
  });

  menu.addEventListener("click", (e) => {
    const li = e.target.closest("li[data-value]");
    if (!li) return;
    const val = li.dataset.value;
    S.scope = +val;
    S.evPage = 1;
    syncTimeScopeUI(val);
    closeMenu();
    render();
  });

  document.addEventListener("click", (e) => {
    if (!wrap.contains(e.target) && !menu.contains(e.target)) closeMenu();
  });

  window.addEventListener("resize", () => {
    if (wrap.dataset.open === "true") positionMenu();
  });

  window.addEventListener("scroll", () => {
    if (wrap.dataset.open === "true") closeMenu();
  }, true);

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && wrap.dataset.open === "true") closeMenu();
  });
}

function pageAlerts(m) {
  const A = alertsModel(m), devAll = deviceList();
  const html = `
  ${head("05 / INCIDENT MANAGEMENT", "Alerts Center", "Triage device and pipeline incidents across the building.", `<button class="head-btn" data-act="history">Incident history</button>`)}
  <div class="filters">
    ${select("sev", "Severity", [["", "All severities"], ["critical", "Critical"], ["warning", "Warning"]], S.sev)}
    ${select("astate", "State", [["", "All states"], ["active", "Active"], ["cleared", "Auto cleared"]], S.astate)}
    ${select("zone", "Zone", zoneOptions(), S.zone)}
    ${select("device", "Device", [["", "All devices"], ...devAll.map((r) => [r.sensor_id, sensorName(r.sensor_id)])], S.device)}
    ${select("scope", "Time", timeOptions(), String(S.scope))}
  </div>
  <div class="grid g4">
    ${kpi("ACTIVE ALERTS", A.active, "", A.active ? "Needs attention" : "Nothing needs attention", A.active ? "red" : "green", "check", A.active ? "red" : "green")}
    ${kpi("HISTORICAL ALERTS", A.total, "", `Grouped across ${A.list.length} incident${A.list.length === 1 ? "" : "s"}`, "", "bell")}
    ${kpi("CRITICAL", A.crit, "", "Historical only", "red", "warn", "red")}
    ${kpi("WARNINGS", A.warn, "", "Historical only", "amber", "warn", "amber")}
  </div>
  <section class="card panel"><header class="panel-head"><div><h2>Top alerting device</h2><p class="sub">Most historical alerts in the selected time window</p></div><span class="tag mute">HISTORICAL</span></header>
    ${A.top ? `<div class="topdev"><span class="nm">${esc(sensorName(A.top[0]))} / ${esc(A.top[1].zone)}</span><span class="badge b-crit">${A.top[1].c} CRITICAL</span><span class="badge b-warn">${A.top[1].w} WARNING</span><span class="sp">${A.top[1].c + A.top[1].w} of ${A.flat.length} alerts</span></div>` : `<div class="topdev"><span class="m" style="color:var(--muted)">No alerting devices in this window.</span></div>`}
  </section>
  <section class="card panel" id="incidents"><header class="panel-head"><div><h2>Grouped incidents</h2><p class="sub">Incidents grouped by device and signal</p></div><span class="tag">${A.list.length} GROUPS</span></header>
    <div class="table-wrap"><table><thead><tr><th>INCIDENT</th><th>DEVICE</th><th>SEVERITY</th><th>COUNT</th><th>LAST SEEN</th><th>STATE</th></tr></thead>
    <tbody>${A.list.map((g) => `<tr><td class="b">${esc(g.name)}</td><td>${esc(sensorName(g.device))}</td><td><span class="badge ${g.sev === "critical" ? "b-crit" : "b-warn"}">${g.sev.toUpperCase()}</span></td><td>${g.count}</td><td class="m">${hhmm(g.last)}</td><td><span class="badge ${g.active ? "b-crit" : "b-teal"}">${g.active ? "ACTIVE" : "AUTO CLEARED"}</span></td></tr>`).join("") || `<tr><td colspan="6" class="empty-cell">No incidents match these filters.</td></tr>`}</tbody></table></div></section>
  <section class="card panel"><div class="okrow"><div style="display:flex;gap:12px;align-items:center"><span class="ci">${ico("check")}</span><div><h2>${A.active ? A.active + " active alert" + (A.active === 1 ? "" : "s") : "No active alerts"}</h2><p class="sub" style="margin:0;color:var(--muted);font-size:11.5px">${A.active ? "Latest readings from these sensors are flagged." : `All ${A.total} historical alerts were auto cleared.`}</p></div></div><span class="tag ${A.active ? "amber" : "green"}">${A.active ? "NEEDS ATTENTION" : "SYSTEM HEALTHY"}</span></div></section>`;
  return { html, after() {} };
}

function pageExplorer(m) {
  const all = m.readings, sm = m.summary;
  const keys = ["event_id", "event_timestamp", "building_id", "building_name", "city", "zone_id", "zone_name", "floor", "criticality", "sensor_id", "temperature_c", "humidity_pct", "co2_ppm", "power_kw", "occupancy_count", "hvac_status", "injected_anomaly", "reading_date", "reading_hour", "temp_zscore", "is_anomaly", "anomaly_reason"];
  const nulls = {}; let nullTotal = 0;
  keys.forEach((k) => { nulls[k] = all.filter((r) => r[k] === null || r[k] === undefined || r[k] === "").length; nullTotal += nulls[k]; });
  const ids = all.map((r) => r.event_id), dup = ids.length - new Set(ids).size;
  const faults = all.filter(isAnom);
  const pages = Math.max(1, Math.ceil(all.length / EVENTS_PER_PAGE));
  S.evPage = Math.min(S.evPage, pages);
  const slice = all.slice((S.evPage - 1) * EVENTS_PER_PAGE, S.evPage * EVENTS_PER_PAGE);
  const selIdx = all.findIndex((r) => r.event_id === S.selEvent);
  const sel = selIdx >= 0 ? all[selIdx] : all[0];
  const status = (r) => (!isAnom(r) ? '<span class="badge b-ok">OK</span>' : sevOf(r) === "critical" ? '<span class="badge b-crit">FAULT</span>' : '<span class="badge b-warn">ANOMALY</span>');
  const events = `
    <div class="table-wrap"><table><thead><tr><th>EVENT ID</th><th>TIMESTAMP</th><th>DEVICE</th><th>TEMP</th><th>STATUS</th></tr></thead>
    <tbody>${slice.map((r, i) => `<tr class="clickable${sel && r.event_id === sel.event_id ? " sel-row" : ""}" data-evt="${esc(r.event_id)}"><td class="b">${eventLabel(r, i)}</td><td class="m">${hhmmss(r.event_timestamp).replace(" UTC", "")}</td><td>${esc(sensorName(r.sensor_id))}</td><td>${nf(r.temperature_c, 1)}°C</td><td>${status(r)}</td></tr>`).join("") || `<tr><td colspan="5" class="empty-cell">No events in this time window.</td></tr>`}</tbody></table></div>
    <div class="tfoot"><span>${all.length ? `${(S.evPage - 1) * EVENTS_PER_PAGE + 1}–${Math.min(S.evPage * EVENTS_PER_PAGE, all.length)} of ${all.length} events` : "0 events"}</span>
    <div class="pager"><button data-page="${S.evPage - 1}" ${S.evPage <= 1 ? "disabled" : ""} aria-label="Previous page">‹</button>${Array.from({ length: Math.min(pages, 3) }, (_, i) => { const p = Math.max(1, Math.min(S.evPage - 1, pages - 2)) + i; return p <= pages ? `<button class="${p === S.evPage ? "on" : ""}" data-page="${p}">${p}</button>` : ""; }).join("")}<button data-page="${S.evPage + 1}" ${S.evPage >= pages ? "disabled" : ""} aria-label="Next page">›</button></div></div>`;
  const quality = `<div class="table-wrap"><table><thead><tr><th>FIELD</th><th>NULL VALUES</th><th>COMPLETENESS</th></tr></thead><tbody>${keys.map((k) => `<tr><td class="b">${k}</td><td>${nulls[k]}</td><td>${all.length ? nf(100 * (1 - nulls[k] / all.length), 0) + "%" : "—"}</td></tr>`).join("")}</tbody></table></div>`;
  const sla = `<div class="table-wrap"><table><thead><tr><th>EVENT ID</th><th>TIMESTAMP</th><th>DEVICE</th><th>SIGNAL</th><th>STATUS</th></tr></thead><tbody>${faults.map((r, i) => `<tr class="clickable" data-evt="${esc(r.event_id)}"><td class="b">${eventLabel(r, i)}</td><td class="m">${hhmmss(r.event_timestamp)}</td><td>${esc(sensorName(r.sensor_id))}</td><td>${esc(incidentName(r.anomaly_reason))}</td><td>${status(r)}</td></tr>`).join("") || `<tr><td colspan="5" class="empty-cell">No anomalies or faults in this window.</td></tr>`}</tbody></table></div>`;
  const sample = S.data.readings[0] || {};
  const schema = `<div class="table-wrap"><table><thead><tr><th>FIELD</th><th>TYPE</th><th>EXAMPLE</th></tr></thead><tbody>${keys.map((k) => `<tr><td class="b">${k}</td><td class="m">${sample[k] === undefined ? "—" : typeof sample[k]}</td><td class="m">${esc(String(sample[k] ?? "—").slice(0, 36))}</td></tr>`).join("")}</tbody></table></div>`;
  const body = { events, quality, sla, schema }[S.tab] || events;
  const z = sel ? Math.min(Math.abs(sel.temp_zscore || 0), 3) : 0;
  const inspector = sel ? `
    <div class="insp-top"><div><h2>${eventLabel(sel)} ${esc(sensorName(sel.sensor_id))}</h2><p class="sub" style="margin:2px 0 0;color:var(--muted);font-size:11px">${esc((sel.zone_name || sel.zone_id || "").toUpperCase())} · ${hhmmss(sel.event_timestamp)}</p></div>${isAnom(sel) ? `<span class="badge ${sevOf(sel) === "critical" ? "b-crit" : "b-warn"}">${esc(incidentName(sel.anomaly_reason).toUpperCase())}</span>` : '<span class="badge b-ok">NORMAL</span>'}</div>
    <p class="k-mini" style="margin:14px 0 0">SENSOR READINGS</p>
    <div class="rd">
      <div><div class="k">Temperature</div><div class="v">${nf(sel.temperature_c, 1)}°C</div></div><div><div class="k">Humidity</div><div class="v">${nf(sel.humidity_pct, 0)}%</div></div>
      <div><div class="k">Power demand</div><div class="v">${nf(sel.power_kw, 1)} kW</div></div><div><div class="k">CO₂</div><div class="v">${nf(sel.co2_ppm, 0)} ppm</div></div>
      <div><div class="k">Occupancy</div><div class="v">${nf(sel.occupancy_count, 0)} people</div></div><div><div class="k">HVAC</div><div class="v">${esc(sel.hvac_status || "—")}</div></div>
    </div>
    <div style="display:flex;justify-content:space-between;font-size:11px;color:var(--muted)"><span>Temperature z-score</span><span>${nf(sel.temp_zscore, 2)} (|z| / 3)</span></div>
    <div class="bar ${z >= 2 ? "hot" : ""}"><i style="width:${(z / 3 * 100).toFixed(0)}%"></i></div>`
    : `<p class="empty-cell">Select an event to inspect its payload.</p>`;
  const html = `
  ${head("06 / TELEMETRY", "Data Explorer", "Inspect raw telemetry, data quality, and event payloads.", `<button class="head-btn" data-act="csv">Export CSV</button>`)}
  <div class="grid g4">
    ${kpi("TOTAL EVENTS", nf(sm.total_events, 0), "", "Raw telemetry records", "", "db")}
    ${kpi("NULL VALUES", nullTotal, "", "Across inspected fields", nullTotal ? "amber" : "green", "link", nullTotal ? "amber" : "green")}
    ${kpi("DUPLICATES", dup, "", dup ? "Duplicate event IDs found" : "No duplicate event IDs", dup ? "red" : "green", "check", dup ? "red" : "green")}
    ${kpi("ANOMALIES / FAULTS", nf(sm.total_anomalies ?? faults.length, 0), "", "Flagged telemetry events", "red", "warn", "red")}
  </div>
  <div class="tabs" role="tablist">${[["events", "Events"], ["quality", "Data Quality"], ["sla", "SLA & Faults"], ["schema", "Schema"]].map(([k, t]) => `<button class="tab${S.tab === k ? " on" : ""}" role="tab" data-tab="${k}">${t}</button>`).join("")}</div>
  <div class="grid g-exp">
    <section class="card panel"><header class="panel-head"><div><h2>${{ events: "Event stream", quality: "Data quality", sla: "SLA &amp; faults", schema: "Schema" }[S.tab]}</h2><p class="sub">Showing latest ${Math.min(all.length, EVENTS_PER_PAGE)} of ${nf(sm.total_events ?? all.length, 0)} · UTC</p></div><span class="tag">BRONZE</span></header>${body}</section>
    <section class="card panel"><header class="panel-head" style="margin-bottom:4px"><div><h2 style="font-size:12px;letter-spacing:.14em;color:var(--muted)">EVENT INSPECTOR</h2></div></header>${inspector}</section>
  </div>`;
  return { html, after() {} };
}

/* ---------- render ---------- */
function render() {
  killCharts();
  $("nav").innerHTML = ROUTES.map(([k, t, i]) => `<a href="#/${k}" title="${esc(t)}" class="${S.route === k ? "active" : ""}" ${S.route === k ? 'aria-current="page"' : ""}>${ico(i, 15)}<span>${t}</span><span class="chev">›</span></a>`).join("");
  const view = $("view");
  if (!S.data) {
    const sk = S.error ? "" : skeletonKpis(4);
    view.innerHTML = S.error
      ? `${head("0" + (ROUTES.findIndex((r) => r[0] === S.route) + 1) + " / DATA", ROUTES.find((r) => r[0] === S.route)[1], "Waiting for the backend.", "")}<section class="card panel"><p class="empty-cell">No data to show yet. Fix the connection, then press Refresh.</p></section>`
      : `${head("LOADING", ROUTES.find((r) => r[0] === S.route)[1], "Fetching telemetry…", "")}${sk}<section class="card panel"><div class="table-wrap"><table><tbody>${Array.from({ length: 5 }, () => `<tr class="skel-row">${"<td><div></div></td>".repeat(5)}</tr>`).join("")}</tbody></table></div></section>`;
    setPill("pillAlerts", "", "Active Alerts: —");
    return;
  }
  const m = scoped();
  const act = alertsModel(m).active;
  setPill("pillAlerts", act ? "warn" : "", `Active Alerts: ${act}`);
  if (!S.error) setPill("pillHealth", "ok", "SYSTEM HEALTHY");
  const page = { overview: pageOverview, monitor: pageMonitor, observability: pageObservability, runs: pageRuns, alerts: pageAlerts, explorer: pageExplorer }[S.route](m);
  const out = typeof page === "string" ? { html: page, after() {} } : page;
  view.innerHTML = out.html;
  out.after();
}

/* ---------- actions ---------- */
function csv() {
  const rows = S.data ? scoped().readings : [];
  if (!rows.length) { toast("No events to export"); return; }
  const cols = Object.keys(rows[0]);
  const q = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const text = [cols.join(","), ...rows.map((r) => cols.map((c) => q(r[c])).join(","))].join("\n");
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: `smartbuild-events-${S.zone || "all"}.csv` });
  document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
}

function setAuto(on) {
  S.auto = on; clearInterval(S.timer); S.timer = null;
  if (on) S.timer = setInterval(() => { if (!document.hidden) refresh(); }, AUTO_REFRESH_MS);
  setPill("pillLive", on ? "live" : "warn", on ? "LIVE" : "PAUSED");
  $("pillLive").setAttribute("aria-pressed", String(on));
  try { localStorage.setItem("sbhq.auto", on ? "1" : "0"); } catch (_) { /* ignore */ }
}

function navigateTo(routeKey) {
  const target = ROUTES.some((r) => r[0] === routeKey) ? routeKey : "overview";
  closeDrawer();
  if ("#/" + target !== location.hash) {
    location.hash = "#/" + target;
  } else {
    S.route = target;
    window.scrollTo(0, 0);
    render();
  }
}

function route() {
  const k = (location.hash.replace(/^#\/?/, "") || "overview").split("?")[0];
  S.route = ROUTES.some((r) => r[0] === k) ? k : "overview";
  closeDrawer();
  window.scrollTo(0, 0);
  render();
}

function wireUiControls() {
  const brandBtn = $("brandHomeBtn");
  if (brandBtn) brandBtn.addEventListener("click", () => navigateTo("overview"));

  const collapseBtn = $("sidebarCollapseBtn");
  if (collapseBtn) {
    collapseBtn.addEventListener("click", () => {
      S.navCollapsed = !S.navCollapsed;
      applySidebarState();
      if (S.data) setTimeout(render, 60);
    });
  }

  const mobileBtn = $("mobileMenuBtn");
  if (mobileBtn) {
    mobileBtn.addEventListener("click", () => {
      S.drawerOpen = !S.drawerOpen;
      applySidebarState();
    });
  }

  const backdrop = $("sidebarBackdrop");
  if (backdrop) backdrop.addEventListener("click", closeDrawer);

  const themeBtn = $("themeToggleBtn");
  if (themeBtn) {
    themeBtn.addEventListener("click", () => {
      applyTheme(S.theme === "dark" ? "light" : "dark", { redraw: true });
    });
  }

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && S.drawerOpen) closeDrawer();
  });

  window.addEventListener("resize", () => {
    if (window.innerWidth > 900 && S.drawerOpen) closeDrawer();
  });
}

function init() {
  let savedTheme = "dark";
  let savedCollapsed = false;
  let auto = false;
  try {
    if (localStorage.getItem("sbhq.theme") === "light") savedTheme = "light";
    if (localStorage.getItem("sbhq.navCollapsed") === "1") savedCollapsed = true;
    auto = localStorage.getItem("sbhq.auto") === "1";
  } catch (_) { /* ignore */ }

  S.theme = savedTheme;
  S.navCollapsed = savedCollapsed;
  applyTheme(S.theme, { redraw: false });
  applySidebarState();
  wireUiControls();
  setupTimeScopeDropdown();

  $("timeScope").addEventListener("change", (e) => { S.scope = +e.target.value; S.evPage = 1; render(); });
  $("refreshBtn").addEventListener("click", () => refresh());
  $("pillLive").addEventListener("click", () => setAuto(!S.auto));
  window.addEventListener("hashchange", route);

  document.addEventListener("change", (e) => {
    const f = e.target.dataset && e.target.dataset.filter; if (!f) return;
    const v = e.target.value;
    if (f === "zone") { S.zone = v; S.device = ""; S.selZone = v || S.selZone; refresh(); return; }
    if (f === "scope") { S.scope = +v; syncTimeScopeUI(v); S.evPage = 1; }
    if (f === "device") S.device = v;
    if (f === "sev") S.sev = v;
    if (f === "astate") S.astate = v;
    render();
  });

  document.addEventListener("click", (e) => {
    const t = e.target.closest("[data-go],[data-zone-sel],[data-evt],[data-page],[data-tab],[data-act]"); if (!t) return;
    if (t.dataset.go) { navigateTo(t.dataset.go); }
    else if (t.dataset.zoneSel) { S.selZone = t.dataset.zoneSel; render(); }
    else if (t.dataset.evt) { S.selEvent = t.dataset.evt; render(); }
    else if (t.dataset.page) { S.evPage = Math.max(1, +t.dataset.page); render(); }
    else if (t.dataset.tab) { S.tab = t.dataset.tab; render(); }
    else if (t.dataset.act === "csv") csv();
    else if (t.dataset.act === "history") { const el = $("incidents"); if (el) el.scrollIntoView({ behavior: "smooth", block: "start" }); }
    else if (t.dataset.act === "trigger") {
      const last = S.runs[S.runs.length - 1], n = last.n + 1, d = new Date();
      const rows = 16 + Math.floor(Math.random() * 14);
      S.runs.push({ n, at: `${d.getUTCHours()}:${pad(d.getUTCMinutes())}`, dur: +(1.85 + Math.random() * .4).toFixed(2), read: rows, written: rows, status: "SUCCESS" });
      toast(`ETL ${String(n).padStart(3, "0")} completed (sample run)`); render();
    }
  });

  setAuto(auto);
  route();
  refresh();
}

document.addEventListener("DOMContentLoaded", init);
