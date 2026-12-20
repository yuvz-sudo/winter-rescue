import workspace from "./workspace.html?raw";
import "leaflet/dist/leaflet.css";
import "./style.css";
import L from "leaflet";
import {
  createIcons,
  Snowflake,
  Search,
  MapPin,
  Plus,
  Bell,
  LayoutDashboard,
  Inbox,
  Boxes,
  ChartNoAxesCombined,
  ChartColumn,
  TriangleAlert,
  Clock3,
  CircleCheck,
  ArrowRight,
  ChevronRight,
  Truck,
  House,
  HeartPulse,
  Package,
  LifeBuoy,
  Minus,
  Download,
  X,
  CloudSnow,
  Expand,
  Shrink,
  ClipboardList,
  Warehouse,
  Sparkles,
  Mic,
  Square,
  Image,
  WandSparkles,
  ThermometerSnowflake,
  Route,
  Siren,
  ShieldAlert,
  RefreshCw,
  FileText,
  Megaphone,
  Send,
  CloudFog,
  LogIn,
  LogOut,
  Languages,
  TrendingUp,
  Printer,
} from "lucide";
import {
  zones,
  priorities,
  statuses,
  needs,
  matches,
  vulnerability,
  plan,
  situationReport,
  weatherAt,
  homeZone,
  COLD_WAVE_DROP,
  cities,
  cityOf,
  cityZones,
  scope,
  teamCity,
} from "./model";
import { t, setLang, lang, languages } from "./i18n";
import * as cognito from "./cognito";

const icons = {
  Snowflake,
  Search,
  MapPin,
  Plus,
  Bell,
  LayoutDashboard,
  Inbox,
  Boxes,
  ChartNoAxesCombined,
  ChartColumn,
  TriangleAlert,
  Clock3,
  CircleCheck,
  ArrowRight,
  ChevronRight,
  Truck,
  House,
  HeartPulse,
  Package,
  LifeBuoy,
  Minus,
  Download,
  X,
  CloudSnow,
  Expand,
  Shrink,
  ClipboardList,
  Warehouse,
  Sparkles,
  Mic,
  Square,
  Image,
  WandSparkles,
  ThermometerSnowflake,
  Route,
  Siren,
  ShieldAlert,
  RefreshCw,
  FileText,
  Megaphone,
  Send,
  CloudFog,
  LogIn,
  LogOut,
  Languages,
  TrendingUp,
  Printer,
};
document.body.innerHTML = workspace;
const view = new URLSearchParams(location.search).get("view");
const publicEntry = view === "request" || view === "track";
const $ = (q, root = document) => root.querySelector(q),
  modal = $("dialog");
const icon = (name) => `<i data-lucide="${name}" aria-hidden="true"></i>`;
const escape = (s) =>
  String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const store = {
  get(key, fallback) {
    try {
      return JSON.parse(localStorage.getItem("wr-" + key)) ?? fallback;
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem("wr-" + key, JSON.stringify(value));
    } catch {}
  },
};

// ---- Configuration: local dev serves /config.json; the AWS build ships one ----
const config = await fetch("/config.json")
  .then((r) => (r.ok ? r.json() : {}))
  .catch(() => ({}));
const cloudAuth = !!config.userPoolId;
const apiBase = config.apiUrl || "";

// ---- Roles ----
const views = {
  coordinator: [
    ["Overview", "layout-dashboard"],
    ["Requests", "inbox"],
    ["Resources", "boxes"],
    ["Insights", "chart-column"],
    ["Reports", "chart-no-axes-combined"],
  ],
  responder: [
    ["My assignments", "clipboard-list"],
    ["Weather", "cloud-snow"],
  ],
  public: [
    ["Request help", "megaphone"],
    ["My requests", "inbox"],
  ],
};
// With Cognito the server decides the role from the signed-in user; the
// local demo keeps the "View as" switch.
const demoRole = store.get("role") === "responder" ? "responder" : "coordinator";
let role = publicEntry ? "public" : cloudAuth ? (cognito.signedIn() ? null : "public") : demoRole;
// Region shown to coordinators: a city index, or null for all regions.
let city = store.get("city", null),
  full;
if (city != null && !cities[city]) city = null;
let teamId = store.get("team", 0),
  state,
  page = view === "track" ? 1 : 0,
  filter = "All",
  expanded = false,
  toastTimer,
  version = 0;

const options = (items, value) =>
  items.map((item) => `<option value="${item}" ${value === item ? "selected" : ""}>${t(item)}</option>`).join("");
const typeIcon = (need) => icon(["life-buoy", "house", "heart-pulse", "package", "truck"][needs.indexOf(need)]);
const unit = (need, n) => t(need === "Supplies" ? (n === 1 ? "kit" : "kits") : n === 1 ? "person" : "people");
// Area name, with its city when several regions are on screen.
const zoneName = (i) => t(zones[i][0]) + (state?.city == null ? ", " + t(cities[cityOf(i)][0]) : "");
const regionName = () => (state?.city == null ? t("All regions") : t(cities[state.city][0]));
// Teams by id (the scoped state only lists the region's teams).
const teamOf = (id) => full?.teams.find((tm) => tm.id === id);
const briefingFor = () => {
  const key = state.city == null ? "all" : String(state.city);
  return state.briefings?.[key] ?? (key === "0" ? state.briefing : null);
};
// What this person sees: coordinators pick a region, field teams see their city.
function scoped() {
  if (role === "coordinator") return scope(full, city);
  if (role === "responder") {
    const tm = teamOf(teamId);
    return scope(full, tm ? teamCity(tm) : null);
  }
  return scope(full, null);
}
function notify(text) {
  $("#toast").textContent = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($("#toast").textContent = ""), 5200);
}
const locale = () => ({ en: "en-IN", hi: "hi-IN", mr: "mr-IN" })[lang()];
const timestamp = (at) => new Date(at).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" });
function age(at) {
  const m = Math.max(0, Math.floor((Date.now() - at) / 60000));
  return m < 1 ? t("just now") : m < 60 ? t("{n}m ago", { n: m }) : t("{n}h ago", { n: Math.floor(m / 60) });
}
const minutes = (ms) => (ms < 3600000 ? Math.round(ms / 60000) + " " + t("min") : (ms / 3600000).toFixed(1) + " " + t("h"));
const codes = () => store.get("codes", []);
async function api(path, payload) {
  const headers = { "Content-Type": "application/json" };
  if (cloudAuth) {
    // A staff member can also open the public form without sharing staff data.
    const token = publicEntry ? null : await cognito.idToken(config);
    if (token) headers.Authorization = "Bearer " + token;
  } else {
    headers["X-Role"] = role;
    if (role === "responder") headers["X-Team"] = String(teamId);
  }
  if (role === "public" && codes().length) headers["X-Track"] = codes().join(",");
  const res = await fetch(apiBase + "/api/" + path, {
    method: payload ? "POST" : "GET",
    headers,
    body: payload && JSON.stringify(payload),
  });
  const data = await res.json();
  if (res.status === 401 && cloudAuth) {
    cognito.signOut();
    role = "public";
  }
  if (!res.ok) throw Error(data.error || t("Request failed"));
  return data;
}

// ---- Shared pieces ----
function row(r) {
  return `<button class="row" data-request="${r.id}"><b class="type ${r.need}">${typeIcon(r.need)}</b><div><strong>${escape(r.title)}</strong><small>${zoneName(r.zone)} · ${r.quantity} ${unit(r.need, r.quantity)}${page === 1 ? " · " + t(r.status) : ""}</small></div><div class="right"><span class="tag ${r.priority}">${t(r.priority)}</span><small>${age(r.created)}</small></div>${icon("chevron-right")}</button>`;
}
function mapView(open, risk) {
  const worst = risk[0];
  return `<article class="mapCard${expanded ? " expanded" : ""}"><h2>${t("Operations map")} · ${regionName()} <button data-action="expand" aria-label="${expanded ? t("Exit full screen map") : t("Full screen map")}" aria-pressed="${expanded}">${icon(expanded ? "shrink" : "expand")}</button></h2>
 <div class="map"><div id="mapSlot"></div><button class="weather" data-action="weather">${icon("thermometer-snowflake")} ${t("{n}°C low", { n: worst.weather.low })} <span>${t(worst.weather.condition.split(" · ")[0])} · ${zoneName(worst.zone)}</span></button></div>
 <div class="legend">${priorities.map((p) => `<span class="${p}"><b></b>${t(p)}</span>`).join("")}<span>${icon("warehouse")}${t("Available base")}</span><span class="riskKey"><b></b>${t("Vulnerable area")}</span></div></article>`;
}
// One Leaflet map for the page's lifetime; each redraw moves it into the new
// slot and replaces its layers, so pan/zoom survive live updates.
let leaf, mapEl, layers, colors;
function mountMap(open, risk) {
  const slot = $("#mapSlot");
  if (!slot) return;
  if (!leaf) {
    mapEl = document.createElement("div");
    mapEl.className = "leaf";
    // Set before L.map: Leaflet forces position:relative on a container it sees as static.
    mapEl.style.cssText = "position:absolute;inset:0";
    leaf = L.map(mapEl, { scrollWheelZoom: false, zoomSnap: 0.5 }).setView([18.54, 73.85], 11.5);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 18,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(leaf);
    layers = L.layerGroup().addTo(leaf);
    colors = { Severe: "#d92d42", Elevated: "#c25e00" };
  }
  slot.replaceWith(mapEl);
  layers.clearLayers();
  const add = (marker, label) => {
    marker.addTo(layers);
    marker.getElement()?.setAttribute("aria-label", label);
    return marker;
  };
  for (const v of risk)
    if (v.level !== "Normal")
      L.circleMarker([zones[v.zone][1], zones[v.zone][2]], {
        radius: state.city == null ? (v.level === "Severe" ? 16 : 12) : v.level === "Severe" ? 46 : 36,
        stroke: false,
        fillColor: colors[v.level],
        fillOpacity: 0.2,
        interactive: false,
      }).addTo(layers);
  if (state.city == null) {
    // National view: one marker per region (open requests, coloured by the most
    // urgent one, with tonight's coldest low); choosing it opens that region.
    cities.forEach(([name, lat, lng], c) => {
      const mine = open.filter((r) => cityOf(r.zone) === c),
        top = priorities.find((p) => mine.some((r) => r.priority === p)) || "Low",
        low = Math.min(...cityZones(c).map((i) => weatherAt(state, i).low));
      add(
        L.marker([lat, lng], {
          icon: L.divIcon({
            className: "",
            // Label side per city so the northern cities don't overlap at national zoom.
            html: `<span class="cityPin ${top} ${["r", "r", "r", "l", "l"][c]}"><b>${mine.length}</b><span>${t(name)} · ${t("low")} ${low}°</span></span>`,
            iconSize: [36, 36],
            iconAnchor: [18, 18],
          }),
          title: t(name),
          zIndexOffset: 1000 - priorities.indexOf(top) * 100,
        }).on("click", () => pickCity(c)),
        t("{city}: {n} open requests, low {low}°C", { city: t(name), n: mine.length, low }),
      );
    });
    framing();
    return;
  } else
    cityZones(state.city).forEach((i) =>
      L.marker([zones[i][1], zones[i][2]], {
        icon: L.divIcon({ className: "zoneLabel", html: `<span>${zoneName(i)} · ${weatherAt(state, i).temp}°</span>`, iconSize: [0, 0] }),
        interactive: false,
        keyboard: false,
      }).addTo(layers),
    );
  for (const tm of state.teams.filter((tm) => !tm.busy && tm.capacity))
    add(
      L.marker([tm.lat, tm.lng], {
        icon: L.divIcon({ className: "", html: `<span class="pinBase">${icon(tm.need === "Shelter" ? "house" : "warehouse")}</span>`, iconSize: [28, 28], iconAnchor: [14, 14] }),
        title: tm.name,
      }).on("click", () => showTeam(tm.id)),
      t("Base") + ": " + tm.name,
    );
  open.forEach((r, i) => {
    const n = open.slice(0, i).filter((a) => a.zone === r.zone).length,
      angle = n * 2.1,
      d = n ? 0.006 + 0.003 * Math.floor(n / 3) : 0;
    add(
      L.marker([zones[r.zone][1] + d * Math.sin(angle), zones[r.zone][2] + d * Math.cos(angle)], {
        icon: L.divIcon({ className: "", html: `<span class="pin ${r.priority}">${typeIcon(r.need)}</span>`, iconSize: [34, 34], iconAnchor: [17, 17] }),
        title: r.title,
        riseOnHover: true,
        zIndexOffset: 1000 - priorities.indexOf(r.priority) * 100,
      }).on("click", () => detail(r.id)),
      `${t(r.priority)}: ${r.title}, ${zoneName(r.zone)}`,
    );
  });
  framing();
}
function framing() {
  requestAnimationFrame(() => {
    leaf.invalidateSize();
    // Frame the region once it has a real size, and again when the region changes.
    const key = String(state.city);
    if (leaf.framed !== key && mapEl.clientHeight) {
      leaf.fitBounds(cityZones(state.city).map((i) => [zones[i][1], zones[i][2]]), { padding: state.city == null ? [56, 90] : [36, 36], maxZoom: 12.5 });
      leaf.framed = key;
    }
  });
}
const forecastFor = (zone) => state.forecast?.zones?.[zone];
// Forecast entries for the region on screen: [zone, value], highest first.
const forecastList = () =>
  cityZones(state.city)
    .map((i) => [i, forecastFor(i)])
    .filter(([, v]) => v != null)
    .sort((a, b) => b[1] - a[1]);
function regions(risk, limit = 7) {
  return risk
    .slice(0, limit)
    .map((v) => {
      const extra = v.reasons.filter((r) => !/°C|wind|fog|rain|drizzle|thunder|overcast|cloud|clear/i.test(r));
      const f = forecastFor(v.zone);
      return `<div class="region"><div><strong>${zoneName(v.zone)}</strong><small>${t("Now {temp}°C · next 24 h low {low}°C", { temp: v.weather.temp, low: v.weather.low })} · ${t(v.weather.condition.split(" · ")[0])}${v.weather.wind > 15 ? " · " + t("wind {n} km/h", { n: v.weather.wind }) : ""}</small>${extra.length ? `<small>${escape(extra.join(" · "))}</small>` : ""}${f != null ? `<small class="forecast">${icon("trending-up")} ${t("Forecast: ~{n} requests in the next 24 h", { n: f.toFixed(1) })}</small>` : ""}</div><div class="right"><span class="tag ${v.level}">${t(v.level)}</span><div class="meter ${v.level}" role="meter" aria-valuenow="${v.score}" aria-valuemin="0" aria-valuemax="100" aria-label="${zoneName(v.zone)} ${t("vulnerability score")}"><b style="width:${v.score}%"></b></div><small>${v.score}/100</small></div></div>`;
    })
    .join("");
}
function briefingCard(long) {
  const b = briefingFor();
  return `<article class="briefing"><h2>${icon("sparkles")} ${t("Situation briefing")} <button data-action="briefing">${icon("refresh-cw")}<span> ${b ? t("Regenerate") : t("Generate")}</span></button></h2>${
    b
      ? `<pre>${escape(long ? b.text : b.text.split("\n").slice(0, 4).join("\n"))}</pre><small class="meta">${escape(b.source)} · ${timestamp(b.at)}${b.s3 ? " · " + t("saved to") + " " + escape(b.s3) : ""}</small>`
      : `<p>${t("Generate a briefing covering status, vulnerable regions, resource gaps and next actions.")} ${state.services?.bedrock ? t("Written by Amazon Bedrock.") : t("Uses the rule-based summary (Bedrock not configured).")}</p>`
  }</article>`;
}

// ---- Coordinator views ----
function overview() {
  const r = state.requests,
    open = r.filter((a) => a.status !== "Resolved"),
    risk = vulnerability(state),
    pending = open
      .filter((a) => a.status === "Pending")
      .sort((a, b) => priorities.indexOf(a.priority) - priorities.indexOf(b.priority));
  const stats = [
    ["Active requests", open.length, "clipboard-list", "Active"],
    ["Critical", open.filter((a) => a.priority === "Critical").length, "triangle-alert", "Critical"],
    ["Awaiting review", pending.length, "clock-3", "Pending"],
    ["Vulnerable zones", risk.filter((v) => v.level !== "Normal").length, "thermometer-snowflake", null],
  ];
  return `${scenarioBanner()}${regionStrip()}<div class="stats">${stats
    .map(
      ([name, value, symbol, f]) =>
        `<button ${f ? `data-filter="${f}"` : 'data-action="weather"'}><b>${icon(symbol)}</b><div>${t(name)}<strong>${value}</strong></div></button>`,
    )
    .join("")}</div>
 <div class="grid"><article><h2>${t("Review queue")} <span>${pending.length}</span><button data-action="plan" class="ghost"${pending.length ? "" : " disabled"}>${icon("wand-sparkles")} ${t("Auto-plan")}</button><button data-filter="All">${t("View all")} ${icon("arrow-right")}</button></h2>${pending.slice(0, 5).map(row).join("") || `<p class="empty">${t("No pending requests. New requests appear here for review.")}</p>`}</article>${mapView(open, risk)}</div>
 <div class="grid two"><article><h2>${icon("shield-alert")} ${t("Vulnerable areas")} <button data-action="scenario" class="ghost">${icon("cloud-fog")} ${state.scenario?.coldWave ? t("End cold wave") : t("Simulate cold wave")}</button><button data-action="weather">${t("Weather")} ${icon("arrow-right")}</button></h2>${regions(risk, 4)}</article>${briefingCard(false)}</div>`;
}
// One card per region (plus "All regions"): coldest low, open requests, worst level.
function regionStrip() {
  const card = (c) => {
    const s = scope(full, c),
      risk = vulnerability(s),
      worst = risk.find((v) => v.level !== "Normal")?.level || "Normal",
      open = s.requests.filter((r) => r.status !== "Resolved").length,
      free = s.teams.filter((tm) => !tm.busy && tm.capacity).length,
      low = Math.min(...cityZones(c).map((i) => weatherAt(s, i).low));
    const on = city === c;
    return `<button class="regionCard${on ? " on" : ""}" data-city="${c ?? "all"}" aria-pressed="${on}"><span><strong>${c == null ? t("All regions") : t(cities[c][0])}</strong><span class="tag ${worst}">${t(worst)}</span></span><small>${icon("thermometer-snowflake")} ${t("low")} ${low}°C · ${t("{n} open", { n: open })} · ${t("{n} teams free", { n: free })}</small></button>`;
  };
  return `<div class="regions" role="group" aria-label="${t("Regions")}">${[null, ...cities.map((_, i) => i)].map(card).join("")}</div>`;
}
function pickCity(c) {
  city = c;
  store.set("city", c);
  state = scoped();
  $("#content").innerHTML = "";
  draw();
}
function scenarioBanner() {
  return state.scenario?.coldWave
    ? `<div class="banner" role="status">${icon("thermometer-snowflake")}<span><b>${t("Cold wave scenario on.")}</b> ${t("Temperatures are shown {n}°C below live Open-Meteo readings for this exercise.", { n: COLD_WAVE_DROP })}</span>${role === "coordinator" ? `<button data-action="scenario">${t("End scenario")}</button>` : ""}</div>`
    : "";
}
function requestLog() {
  const list = state.requests.filter(
    (a) =>
      filter === "All" ||
      a.status === filter ||
      (filter === "Active" && a.status !== "Resolved") ||
      (filter === "Critical" && a.status !== "Resolved" && a.priority === "Critical"),
  );
  return `<article><h2>${t("Request log")}<select aria-label="${t("Filter requests")}" id="filter">${options(["All", "Active", "Critical", ...statuses], filter)}</select></h2>${list.map(row).join("") || `<p class="empty">${t("No matching requests")}</p>`}</article>`;
}
function resources() {
  const byNeed = needs.map((need) => {
    const teams = state.teams.filter((tm) => tm.need === need);
    const free = teams.filter((tm) => !tm.busy && tm.capacity);
    const demand = state.requests.filter((r) => r.status === "Pending" && r.need === need).reduce((s, r) => s + r.quantity, 0);
    return `<div class="supply"><b class="type ${need}">${typeIcon(need)}</b><div><strong>${t(need)}</strong><small>${t("{free}/{all} teams free · {cap} {unit} free capacity · {demand} awaiting review", { free: free.length, all: teams.length, cap: free.reduce((s, tm) => s + tm.capacity, 0), unit: unit(need, 2), demand })}</small></div></div>`;
  });
  return `<article class="supplyCard"><h2>${icon("route")} ${t("Capacity vs demand")}</h2>${byNeed.join("")}</article><div class="teams">${state.teams
    .map(
      (tm) =>
        `<article><h2>${typeIcon(tm.need)}${tm.name}</h2><p>${t(tm.need)} · ${t("Capacity")} ${tm.capacity} ${unit(tm.need, 2)}</p><p><span class="status ${tm.busy ? "busy" : tm.capacity ? "free" : "out"}">${tm.busy ? t("Assigned to #{id}", { id: tm.busy }) : tm.capacity ? t("Available") : t("Depleted")}</span></p></article>`,
    )
    .join("")}</div>`;
}
// History and charts from the request log (newest 100 events are also kept server-side).
function insights() {
  const r = state.requests;
  const median = (list) => {
    if (!list.length) return null;
    const s = [...list].sort((a, b) => a - b);
    return s[Math.floor(s.length / 2)];
  };
  const toAssign = median(r.filter((a) => a.assignedAt).map((a) => a.assignedAt - a.created));
  const toResolve = median(r.filter((a) => a.resolvedAt).map((a) => a.resolvedAt - a.created));
  const dayKey = (at) => new Date(at).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const days = [...Array(7)].map((_, i) => {
    const at = Date.now() - (6 - i) * 86400000;
    return { key: dayKey(at), label: new Date(at).toLocaleDateString(locale(), { weekday: "short", timeZone: "Asia/Kolkata" }) };
  });
  const perDay = days.map((d) => r.filter((a) => dayKey(a.created) === d.key).length);
  const maxDay = Math.max(1, ...perDay);
  const byNeed = needs.map((n) => [n, r.filter((a) => a.need === n).length]);
  const maxNeed = Math.max(1, ...byNeed.map(([, c]) => c));
  const byZone = cityZones(state.city)
    .map((i) => [i, r.filter((a) => a.zone === i && a.status !== "Resolved").length])
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10);
  const maxZone = Math.max(1, ...byZone.map(([, c]) => c));
  const f = state.forecast,
    fl = forecastList().slice(0, 10);
  const maxF = Math.max(1, ...fl.map(([, v]) => v));
  const bar = (label, value, max, cls = "") =>
    `<div class="bar ${cls}"><span>${label}</span><b><i style="width:${(value / max) * 100}%"></i></b><em>${value}</em></div>`;
  const kpis = [
    ["Requests in the last 7 days", perDay.reduce((a, b) => a + b, 0)],
    ["Median time to assign", toAssign == null ? "—" : minutes(toAssign)],
    ["Median time to resolve", toResolve == null ? "—" : minutes(toResolve)],
    ["Resolved", r.filter((a) => a.status === "Resolved").length + " / " + r.length],
  ];
  return `<div class="stats kpis">${kpis.map(([k, v]) => `<div class="kpi">${t(k)}<strong>${v}</strong></div>`).join("")}</div>
 <div class="grid two"><article><h2>${icon("chart-column")} ${t("Requests per day")}</h2><div class="columns" role="img" aria-label="${t("Requests per day")}: ${perDay.join(", ")}">${perDay
   .map((c, i) => `<div><em>${c}</em><b style="height:${(c / maxDay) * 100}%"></b><span>${days[i].label}</span></div>`)
   .join("")}</div></article>
 <article><h2>${icon("boxes")} ${t("Requests by resource")}</h2><div class="bars">${byNeed.map(([n, c]) => bar(t(n), c, maxNeed, n)).join("")}</div></article></div>
 <div class="grid two"><article><h2>${icon("map-pin")} ${t("Open requests by area")}</h2><div class="bars">${byZone.map(([i, c]) => bar(zoneName(i), c, maxZone)).join("")}</div></article>
 <article><h2>${icon("trending-up")} ${t("Demand forecast · next 24 h")}</h2>${
   f
     ? `<div class="bars">${fl
         .map(([i, v]) => bar(zoneName(i), v, maxF, "fc"))
         .join("")}</div><small class="meta">${escape(f.source)} · ${timestamp(f.at)}${f.coldWave ? " · " + t("cold wave scenario") : ""}</small>`
     : `<p>${t("The SageMaker forecast appears here once the endpoint is configured.")}</p>`
 }</article></div>`;
}
// Briefing text → paragraphs, with "1. …" lines as a numbered action list.
function briefingHtml(text) {
  const out = [];
  let list = [],
    kind = "ol";
  const flush = () =>
    list.length && (out.push(kind === "ol" ? `<ol class="actions">${list.join("")}</ol>` : `<ul class="bullets">${list.join("")}</ul>`), (list = []));
  const clean = (l) => l.replace(/\*\*/g, "").replace(/^#+\s*/, "").trim();
  const isHeading = (l) =>
    l.length < 70 && (/^#+\s/.test(l) || /^\*\*[^*]+\*\*:?$/.test(l) || /:$/.test(l) || (/[A-Z]{3}/.test(l) && l === l.toUpperCase()));
  for (const line of text.split("\n").map((l) => l.trim()).filter(Boolean)) {
    const item = /^(\d+[.)]|[-•*])\s+(.*)$/.exec(line);
    if (item && !/^\*\*[^*]+\*\*:?$/.test(line)) {
      const k = /^\d/.test(item[1]) ? "ol" : "ul";
      if (k !== kind) flush(), (kind = k);
      list.push(`<li>${escape(clean(item[2]))}</li>`);
    }
    else {
      flush();
      if (isHeading(line)) {
        const h = clean(line).replace(/:$/, "");
        out.push(`<h3>${escape(h === h.toUpperCase() && !/\d/.test(h) ? h.charAt(0) + h.slice(1).toLowerCase() : h)}</h3>`);
      } else out.push(`<p>${escape(clean(line))}</p>`);
    }
  }
  flush();
  return out.join("");
}
function reports() {
  const r = state.requests,
    open = r.filter((a) => a.status !== "Resolved").sort((a, b) => priorities.indexOf(a.priority) - priorities.indexOf(b.priority) || a.created - b.created),
    risk = vulnerability(state),
    free = state.teams.filter((tm) => !tm.busy && tm.capacity).length,
    b = briefingFor(),
    f = state.forecast,
    fl = forecastList(),
    w0 = state.weather[0];
  const now = new Date().toLocaleString(locale(), { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });
  const count = (st) => r.filter((a) => a.status === st).length;
  const kpis = [
    ["Pending", count("Pending"), "clock-3"],
    ["Assigned", count("Assigned"), "clipboard-list"],
    ["Resolved", count("Resolved"), "circle-check"],
    ["Teams available", `${free}/${state.teams.length}`, "boxes"],
    ["Vulnerable zones", risk.filter((v) => v.level !== "Normal").length, "thermometer-snowflake"],
  ];
  const teamStatus = (tm) =>
    tm.busy ? ["busy", t("Assigned to #{id}", { id: tm.busy })] : tm.capacity ? ["free", t("Available")] : ["out", t("Depleted")];
  const maxF = Math.max(1, ...fl.map(([, v]) => v));
  return `<article class="report">
 <header class="reportHead"><div><h2>${icon("file-text")} ${t("Situation report")} · ${regionName()}</h2><small>${now} IST · ${w0.source === "Open-Meteo live" ? t("Live weather from Open-Meteo") : t("Simulated weather")}${state.scenario?.coldWave ? " · " + t("cold wave scenario") : ""} · ${t("Simulated incidents")}</small></div>
 <div class="reportActions"><button class="ghost" data-action="print">${icon("printer")} ${t("Print / Save as PDF")}</button><button class="ghost" data-action="download">${icon("download")} ${t("Download")}</button></div></header>
 <div class="stats kpis reportKpis">${kpis.map(([k, v, ic]) => `<div class="kpi"><span>${icon(ic)} ${t(k)}</span><strong>${v}</strong></div>`).join("")}</div>
 </article>
 <article class="briefing report-briefing"><h2>${icon("sparkles")} ${t("Situation briefing")} <button data-action="briefing">${icon("refresh-cw")}<span> ${b ? t("Regenerate") : t("Generate")}</span></button></h2>${
   b
     ? `<div class="prose">${briefingHtml(b.text)}</div><small class="meta">${escape(b.source)} · ${timestamp(b.at)}${b.s3 ? " · " + t("saved to") + " " + escape(b.s3) : ""}</small>`
     : `<p class="empty">${t("Generate a briefing covering status, vulnerable regions, resource gaps and next actions.")}</p>`
 }</article>
 <div class="grid two">
 <article><h2>${icon("shield-alert")} ${t("Vulnerable areas")}</h2><div class="tableWrap"><table class="rtable rt-risk"><thead><tr><th>${t("Zone")}</th><th>${t("Level")}</th><th>${t("Score")}</th><th>${t("Why")}</th></tr></thead><tbody>${risk
   .map(
     (v) =>
       `<tr><td><strong>${zoneName(v.zone)}</strong></td><td><span class="tag ${v.level}">${t(v.level)}</span></td><td><div class="scorecell"><div class="meter ${v.level}" aria-hidden="true"><b style="width:${v.score}%"></b></div><span>${v.score}</span></div></td><td class="why">${escape(v.reasons.join(" · ")) || "—"}</td></tr>`,
   )
   .join("")}</tbody></table></div></article>
 <article><h2>${icon("trending-up")} ${t("Demand forecast · next 24 h")}</h2>${
   f
     ? `<div class="bars">${fl
         .map(([i, v]) => `<div class="bar fc"><span>${zoneName(i)}</span><b><i style="width:${(v / maxF) * 100}%"></i></b><em>${v.toFixed(1)}</em></div>`)
         .join("")}</div><small class="meta">${escape(f.source)} · ${timestamp(f.at)}</small>`
     : `<p class="empty">${t("The SageMaker forecast appears here once the endpoint is configured.")}</p>`
 }</article></div>
 <article><h2>${icon("inbox")} ${t("Open requests")} <span>${open.length}</span></h2>${
   open.length
     ? `<div class="tableWrap"><table class="rtable rt-open"><thead><tr><th>#</th><th>${t("Urgency")}</th><th>${t("Request")}</th><th>${t("Zone")}</th><th>${t("Resource")}</th><th>${t("Team")}</th><th>${t("Age")}</th></tr></thead><tbody>${open
         .map(
           (a) =>
             `<tr data-open="${a.id}"><td class="num">${a.id}</td><td><span class="tag ${a.priority}">${t(a.priority)}</span></td><td><button class="linkish" data-request="${a.id}">${escape(a.title)}</button></td><td>${zoneName(a.zone)}</td><td><span class="needcell">${typeIcon(a.need)} ${t(a.need)}</span></td><td>${a.team != null ? escape(teamOf(a.team)?.name) : `<span class="muted">${t("Needs review")}</span>`}</td><td class="num">${age(a.created)}</td></tr>`,
         )
         .join("")}</tbody></table></div>`
     : `<p class="empty">${t("No open requests.")}</p>`
 }</article>
 <div class="grid two">
 <article><h2>${icon("boxes")} ${t("Resources")}</h2><div class="tableWrap"><table class="rtable rt-res"><thead><tr><th>${t("Team")}</th><th>${t("Resource")}</th><th>${t("Capacity")}</th><th>${t("Status")}</th></tr></thead><tbody>${state.teams
   .map((tm) => {
     const [cls, label] = teamStatus(tm);
     return `<tr><td><strong>${escape(tm.name)}</strong></td><td><span class="needcell">${typeIcon(tm.need)} ${t(tm.need)}</span></td><td class="num">${tm.capacity} ${unit(tm.need, 2)}</td><td><span class="status ${cls}">${label}</span></td></tr>`;
   })
   .join("")}</tbody></table></div></article>
 <article><h2>${icon("cloud-snow")} ${t("Weather")}</h2><div class="tableWrap"><table class="rtable rt-wx"><thead><tr><th>${t("Zone")}</th><th>${t("Now")}</th><th>${t("24 h low")}</th><th>${t("Conditions")}</th><th>${t("Wind")}</th></tr></thead><tbody>${cityZones(state.city)
   .map((i) => {
     const w = weatherAt(state, i);
     return `<tr><td><strong>${zoneName(i)}</strong></td><td class="num">${w.temp}°C</td><td class="num"><b>${w.low}°C</b></td><td>${t(w.condition.split(" · ")[0])}</td><td class="num">${w.wind} km/h</td></tr>`;
   })
   .join("")}</tbody></table></div></article></div>
 <article><h2>${icon("clock-3")} ${t("Activity")}</h2><ol class="timeline">${
   state.events
     .slice(0, 15)
     .map((e) => `<li class="${e.kind}"><time>${timestamp(e.at)}</time><span class="kind">${t(e.kind)}</span><span>${escape(e.message)}</span></li>`)
     .join("") || `<li class="empty">${t("No activity yet")}</li>`
 }</ol></article>
 <details class="rawReport"><summary>${icon("file-text")} ${t("Plain-text report")}</summary><pre>${escape(situationReport(state))}</pre></details>`;
}

// ---- Field team views ----
function areaAlert(team) {
  const zone = homeZone(team);
  const v = vulnerability(state).find((x) => x.zone === zone);
  return v.level === "Normal"
    ? ""
    : `<div class="banner alert" role="status">${icon("siren")}<span><b>${t("Weather alert for your area: {area} is {level}.", { area: zoneName(zone), level: t(v.level) })}</b> ${escape(v.reasons.join(" · "))}</span></div>`;
}
function assignments() {
  const team = teamOf(teamId);
  if (!team) return `<article><p class="empty">${t("Your account is not linked to a team. Ask the coordinator.")}</p></article>`;
  const mine = state.requests.filter((r) => r.team === teamId && r.status === "Assigned");
  const done = state.requests.filter((r) => r.team === teamId && r.status === "Resolved").length;
  return `${areaAlert(team)}<article><h2>${typeIcon(team.need)} ${team.name} <span>${t(team.need)}</span></h2><p>${t("Capacity")} ${team.capacity} ${unit(team.need, 2)} · ${t("{n} completed", { n: done })} · ${team.busy ? t("On assignment") : t("Available for dispatch")}</p></article>
 ${
   mine
     .map((r) => {
       const w = weatherAt(state, r.zone);
       const road = state.travel?.min?.[team.id]?.[r.zone];
       return `<article class="job"><h2>#${r.id} ${escape(r.title)} <span class="tag ${r.priority}">${t(r.priority)}</span></h2><div class="body"><p>${zoneName(r.zone)} · ${r.quantity} ${unit(r.need, r.quantity)} · ${t("{temp}°C now, low {low}°C", { temp: w.temp, low: w.low })}, ${t(w.condition.split(" · ")[0])}${road != null ? " · " + t("about {n} min by road", { n: road }) : ""}</p><p>${escape(r.description) || t("No description")}</p>${r.transcript ? `<p><small>${t("Voice note")}</small>${escape(r.transcript)}</p>` : ""}<button class="primary" data-resolve="${r.id}">${icon("circle-check")} ${t("Mark resolved")}</button><p role="alert"></p></div></article>`;
     })
     .join("") || `<article><p class="empty">${t("No active assignments. The coordinator will dispatch you from the review queue.")}</p></article>`
 }`;
}
function weatherPage() {
  const team = teamOf(teamId);
  return `${scenarioBanner()}${team ? areaAlert(team) : ""}<article><h2>${icon("shield-alert")} ${t("Vulnerable areas")}</h2>${regions(vulnerability(state))}</article>`;
}

// ---- Public views ----
function requestHelp() {
  return `<article class="intake"><div class="body">${intakeForm()}</div></article>`;
}
function myRequests() {
  return `<article><h2>${icon("search")} ${t("Track request")}</h2>
 <form class="body track" id="trackForm" novalidate><label>${t("Tracking code")}<input name="code" placeholder="1050-ab12cd34" autocomplete="off" spellcheck="false"></label><button class="primary">${t("Track request")}</button><p role="alert"></p></form></article>
 <article class="tracked">${trackedRequests()}</article>`;
}
function trackedRequests() {
  const list = state.requests;
  const code = (r) => codes().find((c) => c.startsWith(r.id + "-"));
  return (
    list
      .map(
        (r) =>
          `<div class="row static"><b class="type ${r.need}">${typeIcon(r.need)}</b><div><strong>${escape(r.title)}</strong><small>#${r.id} · ${zoneName(r.zone)} · ${age(r.created)} · ${t("code")} <code>${escape(code(r))}</code></small></div><div class="right"><span class="status ${r.status === "Resolved" ? "free" : r.status === "Assigned" ? "busy" : "wait"}">${r.status === "Assigned" ? t("Help assigned") + " · " + escape(teamOf(r.team)?.name) : r.status === "Pending" ? t("Being reviewed") : t("Resolved")}</span></div></div>`,
      )
      .join("") || `<p class="empty">${t("Requests you submit appear here with live status.")}</p>`
  );
}

const pages = {
  coordinator: [overview, requestLog, resources, insights, reports],
  responder: [assignments, weatherPage],
  public: [requestHelp, myRequests],
};

// Keep keyboard focus on the same control across live re-renders.
const focusKeys = ["page", "filter", "request", "team", "action", "resolve"];
function focusSelector() {
  const el = document.activeElement;
  if (!el?.closest("header, #content")) return null;
  if (el.id) return "#" + el.id;
  const key = focusKeys.find((k) => el.dataset?.[k] !== undefined);
  return key ? `[data-${key}="${el.dataset[key]}"]` : null;
}
function chrome() {
  document.documentElement.lang = lang();
  $("#lang").innerHTML = languages.map(([code, name]) => `<option value="${code}" ${code === lang() ? "selected" : ""}>${name}</option>`).join("");
  $(".role").hidden = cloudAuth || publicEntry;
  $(".staff-link").hidden = !publicEntry;
  $(".staff-link").textContent = t("Dashboard");
  $("#simulation").textContent = t("Training simulation");
  $(".role small").textContent = t("View as");
  for (const o of $("#role").options) o.textContent = t(o.dataset.label);
  const account = $("#account");
  account.hidden = !cloudAuth || publicEntry;
  if (cloudAuth) {
    const me = state?.me;
    account.innerHTML = cognito.signedIn()
      ? `${icon("log-out")}<span>${escape(me?.email || "")}<small>${t(roleNames[me?.role] || "")}</small></span>`
      : `${icon("log-in")}<span>${t("Staff sign in")}</span>`;
    account.setAttribute("aria-label", cognito.signedIn() ? t("Sign out") : t("Staff sign in"));
  }
  const pick = $("#city"),
    place = $("#place");
  pick.hidden = role !== "coordinator";
  place.hidden = !pick.hidden;
  place.textContent = regionName();
  pick.setAttribute("aria-label", t("Region"));
  pick.innerHTML = [["all", t("All regions")], ...cities.map(([n], i) => [i, t(n)])]
    .map(([v, n]) => `<option value="${v}" ${String(city ?? "all") === String(v) ? "selected" : ""}>${n}</option>`)
    .join("");
  $("[data-action=new]").lastChild.textContent = " " + t("New request");
  $(".skip").textContent = t("Skip to content");
  $("footer").innerHTML = t("footer");
}
const roleNames = { coordinator: "Coordinator", responder: "Field team", public: "Public reporter" };
function draw() {
  const keep = focusSelector();
  const tabs = views[role];
  page = Math.min(page, tabs.length - 1);
  chrome();
  $("nav").innerHTML = tabs
    .map(
      ([name, symbol], i) =>
        `<button data-page="${i}" class="${i === page ? "on" : ""}"${i === page ? ' aria-current="page"' : ""}>${icon(symbol)}${t(name)}</button>`,
    )
    .join("");
  $("h1").textContent = role === "coordinator" && !page ? t("Command center") : t(tabs[page][0]);
  document.title = "WinterRescue · " + $("h1").textContent;
  document.body.classList.toggle("public", role === "public");
  if (publicEntry) {
    const url = new URL(location.href);
    url.searchParams.set("view", page ? "track" : "request");
    if (url.href !== location.href) history.replaceState(null, "", url);
  }
  $("[data-action=new]").hidden = role !== "coordinator";
  $("[data-action=events]").hidden = role === "public";
  const lastSeen = store.get("seen-" + role, 0),
    unread = state.events.filter((e) => e.seq > lastSeen).length;
  $("#badge").textContent = unread > 9 ? "9+" : unread;
  $("#badge").hidden = !unread;
  $("[data-action=events]").setAttribute("aria-label", t("Notifications") + (unread ? ", " + t("{n} unread", { n: unread }) : ""));
  $("#teamPick").hidden = role !== "responder" || cloudAuth;
  $("#teamPick").innerHTML = full.teams
    .map((tm) => `<option value="${tm.id}" ${tm.id === teamId ? "selected" : ""}>${t(cities[teamCity(tm)][0])} · ${tm.name}</option>`)
    .join("");
  const formOpen = role === "public" && page === 0 && $("#content form");
  if (role === "public" && page === 1 && $("#trackForm")) {
    // Live updates should leave a partially entered tracking code intact.
    $(".tracked").innerHTML = trackedRequests();
  } else if (!formOpen) $("#content").innerHTML = pages[role][page]();
  if ($("#filter"))
    $("#filter").onchange = (e) => {
      filter = e.target.value;
      draw();
    };
  if ($("#trackForm")) bindTrack($("#trackForm"));
  if (role === "public" && page === 0 && !formOpen) bindIntake($("#content"));
  if (role === "coordinator" && page === 0) mountMap(state.requests.filter((a) => a.status !== "Resolved"), vulnerability(state));
  createIcons({ icons });
  if (keep) document.querySelector(keep)?.focus({ preventScroll: true });
}

function show(title, body) {
  modal.setAttribute("aria-labelledby", "dialog-title");
  modal.innerHTML = `<h2 id="dialog-title">${title}<button data-action="close" aria-label="${t("Close")}">${icon("x")}</button></h2><div class="body">${body}<p role="alert"></p></div>`;
  createIcons({ icons, root: modal });
  if (!modal.open) modal.showModal();
}
async function post(path, payload, root = modal) {
  const button = $(".primary", root);
  if (button) {
    button.disabled = true;
    button.setAttribute("aria-busy", "true");
  }
  const alert = $("[role=alert]", root);
  if (alert) alert.textContent = "";
  try {
    const result = await api(path, payload);
    if (root === modal) modal.close();
    return result;
  } catch (e) {
    if (alert) alert.textContent = e.message;
    return null;
  } finally {
    if (button?.isConnected) {
      button.disabled = false;
      button.removeAttribute("aria-busy");
    }
  }
}

// ---- Tracking codes (follow a request from any device) ----
function bindTrack(form) {
  form.onsubmit = async (e) => {
    e.preventDefault();
    const code = form.code.value.trim().toLowerCase();
    const alert = $("[role=alert]", form);
    if (!/^\d{1,9}-[a-f0-9]{8}$/.test(code)) {
      form.code.setAttribute("aria-invalid", "true");
      alert.textContent = t("Enter a code like 1050-ab12cd34");
      return form.code.focus();
    }
    store.set("codes", [code, ...codes().filter((c) => c !== code)].slice(0, 50));
    await refresh();
    if (!form.isConnected) return;
    if (!state.requests.some((r) => code.startsWith(r.id + "-"))) {
      store.set("codes", codes().filter((c) => c !== code));
      alert.textContent = t("No request matches that code");
    } else {
      form.reset();
      form.code.removeAttribute("aria-invalid");
      alert.textContent = "";
      notify(t("Request added to My requests"));
    }
  };
}

// ---- Intake: text, photo and voice ----
function intakeForm() {
  return `<form novalidate><label>${t("Short title")} <em aria-hidden="true">*</em><input name="title" maxlength="80" required placeholder="${t("e.g. Elderly neighbour without heat")}" autocomplete="off"></label>
 <div class="pair"><label>${t("Zone")}<select name="zone">${cities
   .map((_, c) => c)
   .filter((c) => state.city == null || c === state.city)
   .map((c) => `<optgroup label="${t(cities[c][0])}">${cityZones(c).map((i) => `<option value="${i}">${t(zones[i][0])}</option>`).join("")}</optgroup>`)
   .join("")}</select></label>
 <label>${t("People or kits")} <em aria-hidden="true">*</em><input name="quantity" type="number" inputmode="numeric" min="1" max="500" required value="1"></label></div>
 <label>${t("Description")}<textarea name="description" maxlength="1200" rows="3" placeholder="${t("Where exactly, who is affected, what is needed")}"></textarea></label>
 <fieldset class="voice"><legend>${t("Voice note")} <small>${t("optional · up to 60 s")}</small></legend>
 <div class="recRow"><button type="button" class="ghost" id="rec">${icon("mic")}<span>${t("Record")}</span></button><span id="recStatus" role="status"></span></div>
 <audio controls hidden></audio>
 <label class="tx" hidden>${t("Transcript")} <small>${t("edit if needed")}</small><textarea name="transcript" maxlength="2000" rows="2"></textarea></label></fieldset>
 <label>${t("Photo")} <small>${t("optional · PNG, JPEG or WebP")}</small><input type="file" name="photo" accept="image/png,image/jpeg,image/webp"></label>
 <img class="preview" alt="${t("Selected photo preview")}" hidden>
 <small class="note">${t("Training simulation: use fictional details only.")} ${
   state.services?.bedrock ? t("Text and photo are analysed by Amazon Bedrock.") : t("Local keyword rules suggest urgency.")
 }${state.services?.transcribe ? " " + t("Voice notes are transcribed by Amazon Transcribe.") : ""} ${t("A coordinator reviews every request.")}</small>
 <button class="primary">${icon("send")} ${t("Submit for review")}</button><p role="alert"></p></form>`;
}
const toDataUrl = (blob) =>
  new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.readAsDataURL(blob);
  });
function bindIntake(root) {
  const form = $("form", root),
    alert = $("form [role=alert]", root) || $("[role=alert]", root),
    rec = $("#rec", root),
    status = $("#recStatus", root),
    player = $("audio", root),
    tx = $(".tx", root),
    preview = $(".preview", root);
  let audio = null,
    recorder,
    speech,
    timer;
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!window.MediaRecorder || !navigator.mediaDevices) {
    rec.disabled = true;
    status.textContent = t("Recording is not supported in this browser");
  }
  rec.onclick = async () => {
    if (recorder?.state === "recording") return recorder.stop();
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      status.textContent = t("Microphone blocked. Allow access or type the details instead.");
      return;
    }
    const chunks = [];
    recorder = new MediaRecorder(stream);
    recorder.ondataavailable = (e) => chunks.push(e.data);
    recorder.onstop = async () => {
      clearInterval(timer);
      speech?.stop();
      stream.getTracks().forEach((tr) => tr.stop());
      const blob = new Blob(chunks, { type: recorder.mimeType });
      audio = await toDataUrl(blob);
      player.src = URL.createObjectURL(blob);
      player.hidden = false;
      tx.hidden = false;
      rec.classList.remove("live");
      $("span", rec).textContent = t("Record again");
      status.textContent = t("Voice note ready") + (SR ? "" : " · " + t("it will be transcribed after you submit"));
    };
    recorder.start();
    const started = Date.now();
    rec.classList.add("live");
    $("span", rec).textContent = t("Stop");
    status.textContent = t("Recording") + " 0:00";
    timer = setInterval(() => {
      const s = Math.floor((Date.now() - started) / 1000);
      status.textContent = `${t("Recording")} 0:${String(s).padStart(2, "0")}`;
      if (s >= 60) recorder.stop();
    }, 500);
    if (SR) {
      // Live captions while recording; the server may replace them with Amazon Transcribe.
      speech = new SR();
      speech.continuous = true;
      speech.interimResults = true;
      speech.lang = locale();
      const base = form.transcript.value.trim();
      speech.onresult = (e) => {
        tx.hidden = false;
        form.transcript.value = (base + " " + [...e.results].map((r) => r[0].transcript).join(" ")).trim();
      };
      speech.onerror = () => {};
      try {
        speech.start();
      } catch {}
    }
  };
  form.photo.onchange = () => {
    const f = form.photo.files[0];
    preview.hidden = !f;
    if (f) preview.src = URL.createObjectURL(f);
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const title = form.title.value.trim(),
      quantity = +form.quantity.value;
    const problems = [];
    if (!title) problems.push([form.title, t("Enter a short title")]);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 500) problems.push([form.quantity, t("Enter a whole number from 1 to 500")]);
    for (const el of form.querySelectorAll("[aria-invalid]")) el.removeAttribute("aria-invalid");
    if (problems.length) {
      for (const [el] of problems) el.setAttribute("aria-invalid", "true");
      alert.textContent = problems.map(([, m]) => m).join(". ");
      problems[0][0].focus();
      return;
    }
    const photo = form.photo.files[0];
    if ((photo?.size || 0) + (audio?.length || 0) * 0.75 > 3000000) {
      alert.textContent = t("Photo and voice note together must be under 3 MB. Choose a smaller photo or record a shorter note.");
      return;
    }
    if (recorder?.state === "recording") recorder.stop();
    const result = await post(
      "request",
      {
        title,
        quantity,
        zone: +form.zone.value,
        description: form.description.value,
        transcript: form.transcript.value,
        image: photo ? await toDataUrl(photo) : undefined,
        audio: audio || undefined,
      },
      root,
    );
    if (!result) return;
    if (role === "public") {
      store.set("codes", [result.code, ...codes()].slice(0, 50));
      form.reset();
      audio = null;
      player.hidden = tx.hidden = preview.hidden = true;
      status.textContent = "";
      alert.textContent = "";
      notify(t("Request #{id} received. Your tracking code is {code}.", { id: result.id, code: result.code }));
      page = 1;
      $("#content").innerHTML = "";
      await refresh();
    } else notify(t("#{id} added · suggested {p} {n}", { id: result.id, p: t(result.priority), n: t(result.need) }));
  };
}
function intake() {
  show(t("New request"), intakeForm());
  bindIntake(modal);
}

// ---- Review & dispatch ----
const travelLabel = (m) =>
  m.minutes != null ? t("{min} min · {km} km by road", { min: m.minutes, km: m.distance.toFixed(1) }) : t("{km} km", { km: m.distance.toFixed(1) });
function detail(id) {
  const r = state.requests.find((a) => a.id === id);
  if (!r) return;
  const canReview = role === "coordinator";
  show(
    t("Request #{id}", { id }),
    `<h3>${escape(r.title)}</h3><small>${zoneName(r.zone)} · ${r.quantity} ${unit(r.need, r.quantity)} · ${t(r.status)} · ${age(r.created)}</small><p>${escape(r.description) || t("No description")}</p>
 ${r.transcript || r.transcriptStatus ? `<div class="aside"><small>${icon("mic")} ${escape(r.transcriptSource || t("Voice note"))}</small><p>${escape(r.transcript || t(r.transcriptStatus))}</p></div>` : ""}
 <div id="media"></div>
 <div class="aside ai"><small>${icon("sparkles")} ${escape(r.source)}</small><p>${t("Suggested")} <b>${t(r.priority)}</b> · <b>${t(r.need)}</b>${r.rationale ? " — " + escape(r.rationale) : ""}</p></div>` +
      (r.status === "Pending" && canReview
        ? `<label>${t("Urgency")}<select id="priority">${options(priorities, r.priority)}</select></label><label>${t("Resource needed")}<select id="need">${options(needs, r.need)}</select></label>
 <label>${state.travel ? t("Available teams by drive time") : t("Available teams by distance")}<select id="match"></select></label><button class="primary" id="assign">${t("Confirm & assign")}</button>`
        : r.status !== "Pending"
          ? `<p>${t(r.priority)} · ${escape(teamOf(r.team)?.name)}</p>${r.status === "Assigned" && canReview ? `<button class="primary" id="resolve">${t("Mark resolved")}</button>` : ""}`
          : ""),
  );
  if (r.attached?.image || r.attached?.audio)
    api("media/" + id).then((m) => {
      const el = $("#media");
      if (!m || !el) return;
      if (m.image) el.insertAdjacentHTML("beforeend", `<img src="${escape(m.image)}" alt="${t("Photo attached to request #{id}", { id })}">`);
      if (m.audio) el.insertAdjacentHTML("beforeend", `<audio controls src="${escape(m.audio)}" aria-label="${t("Voice note for request #{id}", { id })}"></audio>`);
    });
  if ($("#resolve")) $("#resolve").onclick = () => post("change", { action: "resolve", id });
  if (!$("#need")) return;
  function refreshMatches() {
    const choices = matches(state, r.zone, $("#need").value, r.quantity);
    $("#match").innerHTML =
      choices
        .map((m) => `<option value="${m.id}">${m.name} · ${travelLabel(m)} · ${t("capacity")} ${m.capacity}</option>`)
        .join("") || `<option>${t("No available team with capacity")}</option>`;
    $("#assign").disabled = !choices.length;
  }
  $("#need").onchange = refreshMatches;
  refreshMatches();
  $("#assign").onclick = () =>
    post("change", { action: "assign", id, priority: $("#priority").value, need: $("#need").value, team: +$("#match").value });
}
function showTeam(id) {
  const tm = teamOf(id);
  show(tm.name, `<p>${t(tm.need)} · ${t("Capacity")} ${tm.capacity} ${unit(tm.need, 2)}</p><p>${t("Available for assignment during request review.")}</p>`);
}
function planDialog() {
  const { proposals, unmatched } = plan(state);
  const req = (id) => state.requests.find((r) => r.id === id);
  const total = proposals.reduce((s, p) => s + p.distance, 0);
  const drive = proposals.every((p) => p.minutes != null) ? proposals.reduce((s, p) => s + p.minutes, 0) : null;
  show(
    t("Suggested dispatch plan"),
    `<p class="lead">${t("Most urgent first, then most vulnerable zone, then oldest. Each request gets the nearest free team that can cover it. Nothing is dispatched until you approve.")}</p>
 <form id="planForm">${proposals
   .map((p) => {
     const r = req(p.id);
     return `<label class="check"><input type="checkbox" value="${p.id}:${p.team}" checked><span><strong>#${r.id} ${escape(r.title)} <span class="tag ${r.priority}">${t(r.priority)}</span></strong><small>${zoneName(r.zone)} → ${escape(teamOf(p.team).name)} · ${travelLabel(p)}</small></span></label>`;
   })
   .join("")}
 ${unmatched.length ? `<div class="aside warn"><small>${icon("triangle-alert")} ${t("Needs manual attention")}</small>${unmatched.map((u) => `<p>#${u.id} ${escape(req(u.id).title)} — ${escape(u.reason)}</p>`).join("")}</div>` : ""}
 ${proposals.length ? `<small class="note">${t("{n} assignments · {km} km total travel", { n: proposals.length, km: total.toFixed(1) })}${drive != null ? " · " + t("{min} min total drive time", { min: drive }) : ""}</small><button class="primary">${t("Approve selected")}</button>` : `<p class="empty">${t("No request can be covered with the teams free right now.")}</p>`}</form>`,
  );
  const form = $("#planForm");
  form.onsubmit = (e) => {
    e.preventDefault();
    const items = [...form.querySelectorAll("input:checked")].map((i) => {
      const [id, team] = i.value.split(":").map(Number);
      return { id, team };
    });
    if (!items.length) return ($("[role=alert]", modal).textContent = t("Select at least one assignment"));
    post("change", { action: "plan", items }).then((ok) => ok && notify(t("{n} teams dispatched", { n: items.length })));
  };
  form.onchange = () => {
    const n = form.querySelectorAll("input:checked").length;
    const b = $(".primary", form);
    if (b) b.textContent = n ? t("Approve {n} selected", { n }) : t("Select assignments");
  };
}
function signInDialog() {
  show(
    t("Staff sign in"),
    `<form id="signIn" novalidate><p class="lead">${t("Coordinators and field teams sign in. The public can request help without an account.")}</p><label>${t("Email")}<input name="email" type="email" autocomplete="username" required></label><label>${t("Password")}<input name="password" type="password" autocomplete="current-password" required></label><button class="primary">${icon("log-in")} ${t("Sign in")}</button></form>`,
  );
  const form = $("#signIn");
  form.email.focus();
  form.onsubmit = async (e) => {
    e.preventDefault();
    const button = $(".primary", form);
    button.disabled = true;
    try {
      await cognito.signIn(config, form.email.value, form.password.value);
      modal.close();
      role = null;
      page = 0;
      await refresh();
      notify(t("Signed in as {role}", { role: t(roleNames[role]) }));
    } catch (err) {
      $("[role=alert]", modal).textContent = t(err.message);
    } finally {
      button.disabled = false;
    }
  };
}

document.onclick = async (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.id === "account") {
    if (cognito.signedIn()) {
      cognito.signOut();
      role = "public";
      page = 0;
      await refresh();
      notify(t("Signed out"));
    } else signInDialog();
    return;
  }
  if (b.dataset.action === "close") return modal.close();
  if (!state) return;
  const { action, page: p, filter: f, request, team, resolve, city: c } = b.dataset;
  if (c) return pickCity(c === "all" ? null : +c);
  if (p || f) {
    page = f ? 1 : +p;
    filter = f || "All";
    $("#content").innerHTML = "";
    draw();
  }
  if (request) detail(+request);
  if (resolve) {
    const card = b.closest("article");
    if (await post("change", { action: "resolve", id: +resolve }, card)) notify(t("#{id} marked resolved", { id: resolve }));
  }
  if (team) showTeam(+team);
  if (action === "new") intake();
  if (action === "plan") planDialog();
  if (action === "weather") {
    const w = state.weather[0];
    show(
      t("Weather & vulnerability") + " · " + regionName(),
      `<p class="lead">${w.source === "Open-Meteo live" ? t("Live weather from Open-Meteo, refreshed every 10 minutes") : t("Simulated weather (live feed unavailable)")} · ${t("updated")} ${timestamp(w.at)}.${state.scenario?.coldWave ? ` <b>${t("Cold wave scenario on: {n}°C below live readings.", { n: COLD_WAVE_DROP })}</b>` : ""} ${t("Scores combine the lowest temperature in the next 24 hours, fog, rain and wind, open requests, and distance to the nearest shelter with space.")}</p>${regions(vulnerability(state), 30)}${role === "coordinator" ? `<button class="primary" data-action="scenario">${state.scenario?.coldWave ? t("End cold wave scenario") : t("Simulate cold wave (−{n}°C)", { n: COLD_WAVE_DROP })}</button>` : ""}`,
    );
  }
  if (action === "scenario") {
    const on = !state.scenario?.coldWave;
    try {
      await api("change", { action: "scenario", coldWave: on });
      if (modal.open) modal.close();
      notify(on ? t("Cold wave scenario started") : t("Back to live weather"));
    } catch (err) {
      notify(err.message);
    }
  }
  if (action === "events") {
    store.set("seen-" + role, state.seq || 0);
    show(
      t("Notifications"),
      state.events
        .slice(0, 40)
        .map(
          (a) =>
            `<button class="event ${a.kind}" ${a.id ? `data-request="${a.id}"` : 'data-action="weather"'}><small>${timestamp(a.at)} · ${t(a.kind)}</small>${escape(a.message)}</button>`,
        )
        .join("") || `<p class="empty">${t("No activity yet")}</p>`,
    );
    draw();
  }
  if (action === "briefing") {
    b.disabled = true;
    b.setAttribute("aria-busy", "true");
    b.lastChild.textContent = " " + t("Generating…");
    try {
      await api("briefing", { city: state.city ?? null });
      notify(t("Briefing updated"));
    } catch (err) {
      notify(err.message);
    } finally {
      b.disabled = false;
    }
  }
  if (action === "expand") {
    expanded = !expanded;
    draw();
    $("[data-action=expand]").focus();
  }
  if (action === "print") window.print();
  if (action === "download") {
    const a = document.createElement("a");
    const b = briefingFor();
    const text = (b ? "BRIEFING\n" + b.text + "\n\n" : "") + situationReport(state);
    a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    a.download = "situation-report-" + (state.city == null ? "all-regions" : cities[state.city][0].toLowerCase()) + ".txt";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
};
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && expanded && !modal.open) {
    expanded = false;
    draw();
    $("[data-action=expand]").focus();
  }
});
$("#role").value = role || "coordinator";
$("#role").onchange = (e) => {
  role = e.target.value;
  store.set("role", role);
  page = 0;
  state = full = null;
  $("#content").innerHTML = t("Loading…");
  refresh();
};
$("#teamPick").onchange = (e) => {
  teamId = +e.target.value;
  store.set("team", teamId);
  state = scoped();
  draw();
};
$("#city").onchange = (e) => pickCity(e.target.value === "all" ? null : +e.target.value);
$("#lang").onchange = (e) => {
  setLang(e.target.value);
  $("#content").innerHTML = "";
  if (state) draw();
};

async function refresh() {
  const current = ++version;
  let next;
  try {
    next = await api("state");
  } catch (e) {
    if (!state) $("#content").textContent = e.message;
    return;
  }
  if (current !== version) return;
  if (cloudAuth) {
    // The server's verdict on who this is (signed-in group, linked team).
    const was = role;
    role = next.me?.role || "public";
    if (role === "responder" && next.me.team != null) teamId = next.me.team;
    if (was !== role) {
      page = 0;
      $("#content").innerHTML = "";
    }
  }
  const fresh = full && next.events[0] && next.events[0].seq > (full.events[0]?.seq || 0);
  if (fresh) notify(next.events[0].message);
  full = next;
  state = scoped();
  live(true);
  draw();
}
function live(on) {
  $("#connection").textContent = on ? "● " + t("Live") : t("Reconnecting…");
  $("#connection").classList.toggle("offline", !on);
}
// Live updates: API Gateway WebSocket on AWS, server-sent events locally.
// Either way the message only means "something changed, refetch".
let backoff = 1000;
function connect() {
  if (config.wsUrl) {
    const ws = new WebSocket(config.wsUrl);
    let ping;
    ws.onopen = () => {
      backoff = 1000;
      refresh();
      ping = setInterval(() => ws.send("ping"), 300000); // API Gateway idles out at 10 min
    };
    ws.onmessage = (m) => m.data === "refresh" && refresh();
    ws.onclose = () => {
      clearInterval(ping);
      live(false);
      setTimeout(connect, (backoff = Math.min(backoff * 2, 30000)));
    };
  } else {
    const stream = new EventSource(apiBase + "/api/events");
    stream.onmessage = refresh;
    stream.onerror = () => live(false);
  }
}
chrome();
createIcons({ icons });
connect();
if (cloudAuth && !publicEntry && !cognito.signedIn()) signInDialog();
