import { openingAt } from "./hours.mjs";

export const one = (selector, root = document) => root.querySelector(selector);
export const all = (selector, root = document) => [...root.querySelectorAll(selector)];

export function browserStorage(prefix) {
  const saved = new Map();

  function read(key, fallback) {
    try {
      const value = localStorage.getItem(prefix + key);
      return value === null ? (saved.get(key) ?? fallback) : JSON.parse(value);
    } catch {
      return saved.get(key) ?? fallback;
    }
  }
  function write(key, value) {
    saved.set(key, value);
    try { localStorage.setItem(prefix + key, JSON.stringify(value)); } catch {}
  }

  return { read, write, key: (name) => prefix + name };
}

export function registerSiteInteractions(business, { read, write, key }) {
  const mapPreferenceKey = "maps-consent";
  const mapPreferenceDuration = 365 * 24 * 60 * 60_000;
  const mapWidgets = all("[data-map]");

  function renderMaps() {
    const savedChoice = read(mapPreferenceKey, null);
    const choice = savedChoice?.expiresAt > Date.now() ? savedChoice.choice : "prompt";
    for (const widget of mapWidgets) {
      const active = choice === "accepted" && !widget.closest("[data-view]")?.hidden;
      const frame = one("[data-map-frame]", widget);
      one("[data-map-prompt]", widget).hidden = choice !== "prompt";
      one("[data-map-rejected]", widget).hidden = choice !== "rejected";
      one("[data-map-revoke]", widget).hidden = !active;
      frame.hidden = !active;
      if (!active) {
        frame.replaceChildren();
      } else if (!frame.firstElementChild) {
        const map = document.createElement("iframe");
        map.title = "Google Maps · " + business.name;
        map.loading = "lazy";
        map.referrerPolicy = "no-referrer";
        map.allowFullscreen = true;
        map.src = business.mapEmbed;
        frame.append(map);
      }
    }
  }

  for (const widget of mapWidgets) {
    widget.addEventListener("click", (event) => {
      const button = event.target.closest("[data-map-choice]");
      if (!button) return;
      const choice = button.dataset.mapChoice;
      write(mapPreferenceKey, { choice, expiresAt: Date.now() + mapPreferenceDuration });
      renderMaps();
      const next = choice === "accepted" ? "[data-map-revoke]"
        : choice === "rejected" ? '[data-map-choice="prompt"]' : '[data-map-choice="accepted"]';
      one(next, widget).focus({ preventScroll: true });
    });
  }

  function updateHours() {
    const opening = openingAt(new Date(), business);
    all("[data-opening]").forEach((el) => {
      el.dataset.state = opening.open ? "open" : "closed";
      one("[data-opening-label]", el).textContent = opening.open ? "Abierto ahora" : "Cerrado ahora";
      one("[data-opening-detail]", el).textContent = opening.detail;
    });
  }

  function refreshLocation() {
    updateHours();
    renderMaps();
  }

  updateHours();
  setInterval(updateHours, 15_000);
  window.addEventListener("pageshow", refreshLocation);
  window.addEventListener("storage", (event) => {
    if (event.key === key(mapPreferenceKey)) renderMaps();
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) refreshLocation();
  });
  return renderMaps;
}
