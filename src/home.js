import "./home.css";
import {
  createIcons,
  Snowflake,
  Globe,
  ChevronDown,
  LayoutDashboard,
  MapPin,
  Siren,
  Search,
  Info,
  ClipboardPenLine,
  RadioTower,
  MapPinned,
  Plus,
  ArrowUp,
} from "lucide";
import { languages, lang, setLang, t } from "./i18n";

const icon = (name) => `<i data-lucide="${name}" aria-hidden="true"></i>`;
const steps = [
  [
    "clipboard-pen-line",
    "Report a need",
    "Describe the situation and choose a location. Add a photo or voice note if it helps.",
  ],
  [
    "radio-tower",
    "Coordinate relief",
    "A coordinator reviews the request and assigns an available team with the right supplies.",
  ],
  [
    "map-pinned",
    "Track progress",
    "Use your tracking code to see when a team is assigned and when the request is resolved.",
  ],
];
const questions = [
  [
    "Will this send real emergency help?",
    "No. WinterRescue is a training simulation. All incidents and teams are fictional. In a real emergency in India, call 112.",
  ],
  [
    "What can I report?",
    "Practice requesting shelter, blankets, medical aid, supplies or transport in one of seven areas in Pune. Use fictional details and sample media only.",
  ],
  [
    "Do I need an account?",
    "You can submit and track requests without an account. Coordinators and field teams use the dashboard to manage the response.",
  ],
  [
    "Where can I find my tracking code?",
    "After you submit a request, open My requests on the same browser. The code appears under the request title. Save it to track the request on another device.",
  ],
];

function renderHome() {
  document.documentElement.lang = lang();
  document.title = "WinterRescue · " + t("Training simulation");
  document.body.innerHTML = `
    <a class="skip" href="#content">${t("Skip to content")}</a>
    <header id="home">
      <div class="wrap">
        <a href="/" class="brand">${icon("snowflake")}WinterRescue</a>
        <nav>
          <a href="#home">${t("Home")}</a>
          <a href="#how-it-works">${t("How it works")}</a>
          <a href="#faq">${t("FAQs")}</a>
        </nav>
        <div class="tools">
          <label class="language">
            ${icon("globe")}
            <select id="lang" aria-label="Language / भाषा">
              ${languages.map(([code, name]) => `<option value="${code}" ${code === lang() ? "selected" : ""}>${name}</option>`).join("")}
            </select>
            ${icon("chevron-down")}
          </label>
          <a class="dashboard" href="?view=dashboard">${icon("layout-dashboard")}${t("Dashboard")}</a>
        </div>
      </div>
    </header>
    <main id="content" tabindex="-1">
      <section class="hero">
        <div class="wrap">
          <div class="location">
            <span>${icon("map-pin")}${t("Pune, India")}</span>
            <span>${t("Training simulation")}</span>
          </div>
          <h1>${t("Winter relief,")}<br>${t("coordinated.")}</h1>
          <p class="intro">${t("Report winter emergencies, track requests, and coordinate relief teams across Pune.")}</p>
          <div class="actions">
            <a class="request" href="?view=request">${icon("siren")}${t("Request help")}</a>
            <a class="track" href="?view=track">${icon("search")}${t("Track request")}</a>
          </div>
          <p class="notice">${icon("info")}<span>${t("Simulation only. In a real emergency, call <strong>112</strong>.")}</span></p>
        </div>
      </section>
      <section id="how-it-works" class="wrap">
        <h2>${t("How it works")}</h2>
        <ol>
          ${steps
            .map(
              ([symbol, title, description]) => `
            <li>
              <div class="symbol">${icon(symbol)}</div>
              <h3>${t(title)}</h3>
              <p>${t(description)}</p>
            </li>`,
            )
            .join("")}
        </ol>
      </section>
      <section id="faq">
        <div class="wrap">
          <h2>${t("Frequently asked questions")}</h2>
          ${questions
            .map(
              ([question, answer]) => `
            <details>
              <summary>${t(question)}${icon("plus")}</summary>
              <p>${t(answer)}</p>
            </details>`,
            )
            .join("")}
        </div>
      </section>
    </main>
    <footer class="wrap">
      <a href="/" class="brand">${icon("snowflake")}WinterRescue</a>
      <a href="#home">${t("Back to top")}${icon("arrow-up")}</a>
    </footer>`;
  createIcons({
    icons: {
      Snowflake,
      Globe,
      ChevronDown,
      LayoutDashboard,
      MapPin,
      Siren,
      Search,
      Info,
      ClipboardPenLine,
      RadioTower,
      MapPinned,
      Plus,
      ArrowUp,
    },
  });
  const selector = document.querySelector("#lang");
  selector.onchange = () => {
    setLang(selector.value);
    renderHome();
    document.querySelector("#lang").focus({ preventScroll: true });
  };
  updateNavigation();
}

function updateNavigation() {
  const section =
    location.hash === "#faq" || location.hash === "#how-it-works"
      ? location.hash
      : "#home";
  for (const link of document.querySelectorAll("nav a")) {
    if (link.hash === section) link.setAttribute("aria-current", "location");
    else link.removeAttribute("aria-current");
  }
}
renderHome();
window.addEventListener("hashchange", updateNavigation);
