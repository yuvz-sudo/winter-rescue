import "@fontsource-variable/dm-sans";
import "./style.css";
import {
  createIcons,
  Snowflake,
  MapPin,
  Plus,
  Bell,
  LayoutDashboard,
  Inbox,
  Boxes,
  ChartNoAxesCombined,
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
  Users,
  Download,
  X,
  CloudSnow,
  Expand,
  Radio,
  ClipboardList,
  Warehouse,
} from "lucide";
import { zones, priorities, statuses, needs, matches } from "./model";
import { terrain } from "./terrain";
const icons = {
  Snowflake,
  MapPin,
  Plus,
  Bell,
  LayoutDashboard,
  Inbox,
  Boxes,
  ChartNoAxesCombined,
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
  Users,
  Download,
  X,
  CloudSnow,
  Expand,
  Radio,
  ClipboardList,
  Warehouse,
};
const $ = (q) => document.querySelector(q),
  modal = $("dialog");
const icon = (name) => `<i data-lucide="${name}"></i>`;
const escape = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const tabs = ["Overview", "Requests", "Resources", "Reports"];
const art = terrain();
let state,
  page = 0,
  filter = "All",
  zoom = 1,
  toastTimer,
  version = 0;
const options = (items, value) =>
  items
    .map(
      (item) => `<option ${value === item ? "selected" : ""}>${item}</option>`,
    )
    .join("");
const typeIcon = (need) =>
  icon(
    ["life-buoy", "house", "heart-pulse", "package", "truck"][
      needs.indexOf(need)
    ],
  );
function notify(text) {
  $("#toast").textContent = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($("#toast").textContent = ""), 4200);
}
const timestamp = (t) =>
  new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
function age(t) {
  const m = Math.max(0, Math.floor((Date.now() - t) / 60000));
  return m < 60 ? m + "m ago" : Math.floor(m / 60) + "h ago";
}
function row(r) {
  return `<button class="row" data-request="${r.id}"><b class="type ${r.need}">${typeIcon(r.need)}</b><div><strong>${escape(r.title)}</strong><small>${zones[r.zone][0]} · ${r.quantity} ${r.need === "Supplies" ? (r.quantity === 1 ? "kit" : "kits") : r.quantity === 1 ? "person" : "people"}${page === 1 ? " · " + r.status : ""}</small></div><div class="right"><span class="tag ${r.priority}">${r.priority}</span><small>${age(r.created)}</small></div>${icon("chevron-right")}</button>`;
}
const coords = (x, y) => `left:${x / 8}%;top:${y / 4.6}%`;
function mapView(open) {
  return `<article class="mapCard"><h2>Operations map <button data-action="expand" aria-label="Toggle full map">${icon("expand")}</button></h2>
 <div class="map"><div id="terrain" style="transform:scale(${zoom})">${art}
 ${zones.map(([name, x, y]) => `<span style="${coords(x, y)}">${name}</span>`).join("")}
 ${state.teams
   .filter((t) => !t.busy && t.capacity)
   .map(
     (t) =>
       `<button title="${t.name}" data-team="${t.id}" class="base" style="${coords(t.x, t.y)}">${icon(t.need === "Shelter" ? "house" : "warehouse")}</button>`,
   )
   .join("")}
 ${open
   .map((r, i) => {
     const [, x, y] = zones[r.zone],
       n = open.slice(0, i).filter((a) => a.zone === r.zone).length;
     return `<button class="marker ${r.priority}" data-request="${r.id}" title="${escape(r.title)}" style="${coords(x + (n % 4) * 42, y - Math.floor(n / 4) * 45)}">${typeIcon(r.need)}</button>`;
   })
   .join("")}</div>
 <button class="weather" data-action="weather">${icon("cloud-snow")} −10°C <span>Snow</span></button><div class="zoom"><button data-action="plus" aria-label="Zoom in">${icon("plus")}</button><button data-action="minus" aria-label="Zoom out">${icon("minus")}</button></div></div>
 <div class="legend">${priorities
   .slice(0, 3)
   .map((p) => `<span class="${p}"><b></b>${p}</span>`)
   .join(
     "",
   )}<span class="Low"><b></b>Low</span><span class="baseKey">${icon("warehouse")}Available base</span></div></article>`;
}
function report() {
  const { requests: r, teams } = state;
  return [
    "North Valley · Simulation · " + new Date().toLocaleString(),
    ...statuses.map(
      (s) => s + " requests — " + r.filter((a) => a.status === s).length,
    ),
    "Available teams — " + teams.filter((t) => !t.busy && t.capacity).length,
    "",
    "OPEN REQUESTS",
    ...r
      .filter((a) => a.status !== "Resolved")
      .map(
        (a) =>
          `#${a.id} · ${a.priority} · ${zones[a.zone][0]} · ${a.title} · ${teams[a.team]?.name || "Needs review"}`,
      ),
    "",
    "SIMULATED WEATHER",
    ...zones.map(
      ([name, , , temp, condition]) =>
        name + " · " + temp + "°C · " + condition,
    ),
    "",
    "ACTIVITY",
    ...state.events.map((e) => timestamp(e.at) + " · " + e.message),
  ].join("\n");
}
function draw() {
  const { requests: r, teams } = state;
  const open = r.filter((a) => a.status !== "Resolved"),
    pending = open
      .filter((a) => a.status === "Pending")
      .sort(
        (a, b) =>
          priorities.indexOf(a.priority) - priorities.indexOf(b.priority),
      );
  $("nav").innerHTML = tabs
    .map(
      (name, i) =>
        `<button data-page="${i}" class="${i === page ? "on" : ""}">${icon(["layout-dashboard", "inbox", "boxes", "chart-no-axes-combined"][i])}${name}</button>`,
    )
    .join("");
  $("h1").textContent = page ? tabs[page] : "Command center";
  const stats = [
    ["Active requests", open.length, "clipboard-list"],
    [
      "Critical",
      open.filter((a) => a.priority === "Critical").length,
      "triangle-alert",
    ],
    ["Awaiting review", pending.length, "clock-3"],
    ["Resolved", r.length - open.length, "circle-check"],
  ];
  $("#content").innerHTML = [
    `<div class="stats">${stats.map(([name, value, symbol], i) => `<button data-filter="${["Active", "Critical", "Pending", "Resolved"][i]}"><b>${icon(symbol)}</b><div>${name}<strong>${value}</strong></div></button>`).join("")}</div>
 <div class="grid"><article><h2>Review queue <span>${pending.length}</span><button data-filter="All">View all ${icon("arrow-right")}</button></h2>${pending.slice(0, 5).map(row).join("") || "<p>No pending requests</p>"}</article>${mapView(open)}</div>
 <article class="strip"><h2>${icon("cloud-snow")} Weather watch <button data-action="weather">All zones ${icon("arrow-right")}</button></h2><p>Blizzard in Cedar Heights · −17°C &nbsp; / &nbsp; Heavy snow in Pine Ridge · −14°C</p></article>`,
    `<article><h2>Request log<select aria-label="Filter requests" id="filter">${options(["All", "Active", "Critical", ...statuses], filter)}</select></h2>${
      r
        .filter(
          (a) =>
            filter === "All" ||
            a.status === filter ||
            (filter === "Active" && a.status !== "Resolved") ||
            (filter === "Critical" &&
              a.status !== "Resolved" &&
              a.priority === "Critical"),
        )
        .map(row)
        .join("") || "<p>No matching requests</p>"
    }</article>`,
    `<div class="teams">${teams.map((t) => `<article><h2>${typeIcon(t.need)}${t.name}</h2><p>${t.need} · Capacity ${t.capacity} ${t.need === "Supplies" ? "kits" : "people"}</p><p>${t.busy ? "Assigned to #" + t.busy : t.capacity ? "Available" : "Depleted"}</p></article>`).join("")}</div>`,
    `<article><h2>Situation report<button data-action="download">${icon("download")} Download</button></h2><pre>${escape(report())}</pre></article>`,
  ][page];
  if ($("#filter"))
    $("#filter").onchange = (e) => {
      filter = e.target.value;
      draw();
    };
  createIcons({ icons });
}
function show(title, body) {
  modal.innerHTML = `<h2>${title}<button data-action="close" aria-label="Close">${icon("x")}</button></h2><div class="body">${body}<p role="alert"></p></div>`;
  createIcons({ icons, root: modal });
  if (!modal.open) modal.showModal();
}
async function post(path, payload) {
  const button = modal.querySelector(".primary");
  button.disabled = true;
  try {
    const res = await fetch("/api/" + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw Error((await res.json()).error);
    modal.close();
  } catch (e) {
    modal.querySelector("[role=alert]").textContent = e.message;
    button.disabled = false;
  }
}
function intake() {
  show(
    "New request",
    `<form><label>Short title<input name="title" maxlength="80" required placeholder="What is needed?"></label>
 <label>Zone<select name="zone">${zones.map(([n], i) => `<option value="${i}">${n}</option>`).join("")}</select></label>
 <label>People or supply kits<input name="quantity" type="number" min="1" max="500" required value="1"></label>
 <label>Description<textarea name="description" maxlength="1200" rows="3"></textarea></label>
 <label>Image or voice recording · up to 3 MB<input type="file" accept="image/png,image/jpeg,image/webp,audio/*"></label>
 <small>Use fictional data only. ${state.bedrock ? "Text is sent to Amazon Bedrock." : "Local keywords suggest urgency."} Attachments are for coordinator review.</small>
 <button class="primary">Submit for review</button></form>`,
  );
  modal.querySelector("form").onsubmit = async (e) => {
    e.preventDefault();
    const input = Object.fromEntries(new FormData(e.target));
    const file = e.target.querySelector("[type=file]").files[0];
    if (file) {
      if (file.size > 3000000) {
        modal.querySelector("[role=alert]").textContent =
          "Choose a file under 3 MB";
        return;
      }
      input.media = await new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.readAsDataURL(file);
      });
    }
    post("request", { ...input, zone: +input.zone, quantity: +input.quantity });
  };
}
function detail(id) {
  const r = state.requests.find((a) => a.id === id);
  show(
    "Request #" + id,
    `<h3>${escape(r.title)}</h3><small>${zones[r.zone][0]} · Quantity ${r.quantity} · ${r.status}</small><p>${escape(r.description)}</p><div id="media"></div>` +
      (r.status === "Pending"
        ? `<small>${r.source} · Confirm before assigning</small>
 <label>Urgency<select id="priority">${options(priorities, r.priority)}</select></label><label>Resource needed<select id="need">${options(needs, r.need)}</select></label>
 <label>Available teams by distance<select id="match"></select></label><button class="primary" id="assign">Confirm & assign</button>`
        : `<p>${r.priority} · ${state.teams[r.team].name}</p>${r.status === "Assigned" ? '<button class="primary" id="resolve">Mark resolved</button>' : ""}`),
  );
  if (r.attached) {
    const el = $("#media");
    fetch("/api/media/" + id)
      .then((res) => res.json())
      .then((src) => {
        const tag = document.createElement(
          src.startsWith("data:image") ? "img" : "audio",
        );
        tag.src = src;
        tag.controls = true;
        el.append(tag);
      });
  }
  if ($("#resolve"))
    $("#resolve").onclick = () => post("change", { action: "resolve", id });
  if (!$("#need")) return;
  function refresh() {
    const choices = matches(state, r.zone, $("#need").value, r.quantity);
    $("#match").innerHTML =
      choices
        .map(
          (t) =>
            `<option value="${t.id}">${t.name} · ${t.distance.toFixed(1)} km · capacity ${t.capacity}</option>`,
        )
        .join("") || "<option>No available team with capacity</option>";
    $("#assign").disabled = !choices.length;
  }
  $("#need").onchange = refresh;
  refresh();
  $("#assign").onclick = () =>
    post("change", {
      action: "assign",
      id,
      priority: $("#priority").value,
      need: $("#need").value,
      team: +$("#match").value,
    });
}
document.onclick = (e) => {
  const b = e.target.closest("button");
  if (!b || !state) return;
  const { action, page: p, filter: f, request, team } = b.dataset;
  if (p || f) {
    page = f ? 1 : +p;
    filter = f || "All";
    draw();
  }
  if (request) detail(+request);
  if (team) {
    const t = state.teams[team];
    show(
      t.name,
      "<p>" +
        t.need +
        " · Capacity " +
        t.capacity +
        (t.need === "Supplies" ? " kits" : " people") +
        "</p><p>Available for assignment during request review.</p>",
    );
  }
  if (action === "new") intake();
  if (action === "close") modal.close();
  if (action === "weather")
    show(
      "Simulated weather",
      zones
        .slice()
        .sort((a, b) => a[3] - b[3])
        .map(([name, , , t, c]) => `<p>${name} · ${t}°C · ${c}</p>`)
        .join(""),
    );
  if (action === "events")
    show(
      "Notifications",
      state.events
        .map((a) => `<p>${timestamp(a.at)} · ${a.message}</p>`)
        .join("") || "No new activity",
    );
  if (action === "expand") $(".mapCard").classList.toggle("expanded");
  if (["plus", "minus"].includes(action)) {
    zoom = Math.max(1, Math.min(2, zoom + (action === "plus" ? 0.25 : -0.25)));
    $("#terrain").style.transform = "scale(" + zoom + ")";
  }
  if (action === "download") {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([report()], { type: "text/plain" }));
    a.download = "situation.txt";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
};
const stream = new EventSource("/api/events");
stream.onmessage = async () => {
  const current = ++version;
  const next = await (await fetch("/api/state")).json();
  if (current !== version) return;
  if (state && state.events[0]?.at !== next.events[0]?.at && next.events.length)
    notify(next.events[0].message);
  state = next;
  $("#connection").textContent = "● Connected";
  draw();
};
stream.onerror = () => ($("#connection").textContent = "Reconnecting…");
