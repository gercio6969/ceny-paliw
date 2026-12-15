"use strict";
// Ceny paliw – aplikacja PWA. Autor: Gerard Modlewski. Licencja MIT.

const DATA_URL = "data/prices.json";
const SVG_NS = "http://www.w3.org/2000/svg";
const FUELS = [
  { key: "pb95", badge: "95", name: "Benzyna", detail: "bezołowiowa 95" },
  { key: "pb98", badge: "98", name: "Benzyna", detail: "bezołowiowa 98" },
  { key: "on", badge: "ON", name: "Olej napędowy", detail: "diesel" },
];
const HISTORY_POINTS = 30;

const $ = (id) => document.getElementById(id);
const fmtPrice = new Intl.NumberFormat("pl-PL", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtDate = new Intl.DateTimeFormat("pl-PL", { weekday: "long", day: "numeric", month: "long" });
const fmtShort = new Intl.DateTimeFormat("pl-PL", { day: "numeric", month: "short" });
const fmtTime = new Intl.DateTimeFormat("pl-PL", { dateStyle: "short", timeStyle: "short" });
const fmtLong = new Intl.DateTimeFormat("pl-PL", { weekday: "long", day: "numeric", month: "long" });
const fmtRate = new Intl.NumberFormat("pl-PL", { minimumFractionDigits: 4, maximumFractionDigits: 4 });
const fmtPct = new Intl.NumberFormat("pl-PL", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const MARKET_URL = "data/market.json";

let state = { data: null, fuel: loadFuelPreference() };

function loadFuelPreference() {
  try {
    const saved = localStorage.getItem("fuel");
    return FUELS.some((f) => f.key === saved) ? saved : "pb95";
  } catch {
    return "pb95";
  }
}

function saveFuelPreference(key) {
  try {
    localStorage.setItem("fuel", key);
  } catch {
    /* tryb prywatny – pomijamy */
  }
}

/** Data ISO (YYYY-MM-DD) jako lokalna północ, bez przesunięć strefy czasowej. */
function parseDay(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "text") node.textContent = v;
    else if (k === "style") node.style.cssText = v;
    else node.setAttribute(k, v);
  }
  for (const child of [].concat(children)) if (child) node.append(child);
  return node;
}

function svg(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
}

/** Zmiana ceny w groszach, np. „−2 gr”. */
function changeNode(current, previous) {
  if (!isNum(previous)) return null;
  const diff = Math.round((current - previous) * 100);
  if (diff === 0) return el("span", { class: "delta same", text: "bez zmian" });
  return el("span", {
    class: `delta ${diff > 0 ? "up" : "down"}`,
    text: `${diff > 0 ? "+" : "−"}${Math.abs(diff)} gr`,
  });
}

/** Zmiana procentowa dla danych rynkowych. */
function pctNode(value, previous) {
  if (!isNum(previous) || previous === 0) return null;
  const pct = ((value - previous) / previous) * 100;
  if (Math.abs(pct) < 0.005) return el("span", { class: "delta same", text: "0,00%" });
  return el("span", {
    class: `delta ${pct > 0 ? "up" : "down"}`,
    text: `${pct > 0 ? "+" : "−"}${fmtPct.format(Math.abs(pct))}%`,
  });
}

function marketRow({ label, sub, value, unit, change, date, stale }) {
  const when = date ? `${stale ? "nieaktualne, " : ""}${fmtShort.format(parseDay(date))}` : "";
  return el("li", { class: stale ? "stale" : "" }, [
    el("span", { class: "what" }, [label, el("small", { text: [sub, when].filter(Boolean).join(", ") })]),
    el("span", { class: "val" }, [`${value} ${unit}`, change]),
  ]);
}

function renderMarket(market) {
  const items = market?.items ?? {};
  const rows = [];
  const ok = (item) => item && isNum(item.value);
  const { brent, usdpln, orlen_wholesale: hurt, orlen_shares: shares } = items;

  if (hurt?.products) {
    for (const fuel of FUELS) {
      const p = hurt.products[fuel.key];
      if (!ok(p)) continue;
      rows.push(marketRow({
        label: `Hurt ORLEN, ${fuel.badge === "ON" ? "olej napędowy" : `benzyna ${fuel.badge}`}`,
        sub: "netto, bez VAT",
        value: fmtPrice.format(p.value),
        unit: "zł/l",
        date: p.date,
        stale: hurt.stale,
      }));
    }
  }
  if (ok(brent)) {
    rows.push(marketRow({
      label: "Ropa Brent",
      sub: isNum(brent.value_pln) ? `${fmtPrice.format(brent.value_pln)} zł za baryłkę` : "",
      value: fmtPrice.format(brent.value),
      unit: "$",
      change: pctNode(brent.value, brent.previous),
      date: brent.date,
      stale: brent.stale,
    }));
  }
  if (ok(usdpln)) {
    rows.push(marketRow({
      label: "Dolar (USD/PLN)",
      sub: "kurs średni NBP",
      value: fmtRate.format(usdpln.value),
      unit: "zł",
      change: pctNode(usdpln.value, usdpln.previous),
      date: usdpln.date,
      stale: usdpln.stale,
    }));
  }
  if (ok(shares)) {
    rows.push(marketRow({
      label: "Akcje ORLEN",
      sub: "GPW",
      value: fmtPrice.format(shares.value),
      unit: "zł",
      change: pctNode(shares.value, shares.previous),
      date: shares.date,
      stale: shares.stale,
    }));
  }

  $("market-section").hidden = rows.length === 0;
  $("market").replaceChildren(...rows);
}

const SOURCE_ORIGINS = ["https://monitorpolski.gov.pl", "https://api.sejm.gov.pl", "https://www.gov.pl"];

/** Link do źródła tylko w obrębie API Sejmu – nawet gdyby plik danych został podmieniony. */
function safeSourceUrl(value) {
  try {
    const url = new URL(value);
    if (SOURCE_ORIGINS.includes(url.origin)) return url.href;
  } catch {
    /* nieprawidłowy URL */
  }
  return "https://monitorpolski.gov.pl/MP";
}

const isNum = (v) => typeof v === "number" && Number.isFinite(v);

function startOfToday() {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return today;
}

/**
 * Dzieli historię (od najnowszego) na obwieszczenie obowiązujące dziś,
 * poprzednie (do porównania) i ogłoszone na kolejne dni.
 */
function splitByToday(history) {
  const today = startOfToday();
  const upcoming = history.filter((n) => parseDay(n.valid_from) > today).reverse();
  const pastIndex = history.findIndex((n) => parseDay(n.valid_from) <= today);
  // Brak obwieszczenia sprzed dziś (np. tylko jedno, na jutro) – pokaż najstarsze znane.
  const currentIndex = pastIndex === -1 ? history.length - 1 : pastIndex;
  return {
    current: history[currentIndex],
    previous: history[currentIndex + 1],
    upcoming: pastIndex === -1 ? upcoming.slice(1) : upcoming,
  };
}

/**
 * Cena na jutro dla danego paliwa:
 *  - z obwieszczenia ogłoszonego na jutro, jeśli już jest,
 *  - w sobotę i niedzielę z obwieszczenia obowiązującego dziś (piątkowe obowiązuje
 *    do poniedziałku włącznie, a poniedziałkowe dopiero od wtorku),
 *  - w pozostałe dni nieznana, dopóki minister nie ogłosi nowej.
 */
function tomorrowInfo(data) {
  const { current, upcoming } = splitByToday(data.history);
  const tomorrow = new Date(startOfToday());
  tomorrow.setDate(tomorrow.getDate() + 1);
  const next = upcoming.find((n) => parseDay(n.valid_from) <= tomorrow);
  if (next) return { notice: next, state: "announced", day: tomorrow };
  const weekend = [0, 6].includes(startOfToday().getDay());
  if (weekend) return { notice: current, state: "unchanged", day: tomorrow };
  return { notice: null, state: "pending", day: tomorrow };
}

const fmtDay = new Intl.DateTimeFormat("pl-PL", { weekday: "short", day: "numeric", month: "numeric" });

function priceCell(price, change, cls = "") {
  return el("td", { class: `price-cell ${cls}`.trim() }, [
    el("span", { class: "price-value", text: fmtPrice.format(price) }),
    change,
  ]);
}

function renderSigns(data) {
  const { current, previous } = splitByToday(data.history);
  const tm = tomorrowInfo(data);
  const known = tm.state !== "pending" && tm.notice;

  $("head-tomorrow").textContent = `jutro, ${fmtDay.format(tm.day)}`;
  const rows = FUELS.filter((f) => current.prices[f.key]).map((fuel) => {
    const p = current.prices[fuel.key];
    const label = fuel.badge === "ON" ? "Olej napędowy" : `Benzyna ${fuel.badge}`;
    let next;
    if (known && tm.notice.prices[fuel.key]) {
      const t = tm.notice.prices[fuel.key].gross;
      next = priceCell(
        t,
        tm.state === "unchanged" ? el("span", { class: "delta same", text: "bez zmian" }) : changeNode(t, p.gross),
        "col-next",
      );
    } else {
      next = el("td", { class: "price-cell col-next empty" }, [el("span", { class: "price-value", text: "–" })]);
    }
    return el("tr", {}, [
      el("th", { scope: "row" }, [el("span", { class: "code", "aria-label": label, text: fuel.badge })]),
      priceCell(p.gross, changeNode(p.gross, previous?.prices[fuel.key]?.gross)),
      next,
    ]);
  });
  $("board-rows").replaceChildren(...rows);
}

function renderValidity(data) {
  const tm = tomorrowInfo(data);
  const texts = {
    announced: "Ceny maksymalne za litr, z VAT.",
    unchanged: "Ceny maksymalne za litr, z VAT. W weekend i w poniedziałek obowiązuje cena z piątkowego obwieszczenia.",
    pending: "Ceny maksymalne za litr, z VAT. Cenę na jutro ministerstwo podaje w dni robocze, zwykle po południu.",
  };
  $("validity").textContent = texts[tm.state];
  $("today-date").textContent = fmtLong.format(startOfToday());

  const newest = data.latest;
  $("source-link").href = safeSourceUrl(newest.source_url);
  $("source-link").textContent = newest.eli.startsWith("MP/")
    ? `Monitor Polski ${newest.eli.replace("MP/", "").replace("/", ", poz. ")}`
    : "komunikat Ministerstwa Energii na gov.pl";
  $("updated").textContent = `dane sprawdzone ${fmtTime.format(new Date(data.updated_at))}`;
}

function renderTabs() {
  const tabs = FUELS.map((fuel) => {
    const button = el("button", {
      class: "tab",
      type: "button",
      role: "tab",
      "aria-selected": String(fuel.key === state.fuel),
      "aria-label": fuel.badge === "ON" ? "Olej napędowy" : `Benzyna ${fuel.badge}`,
      text: fuel.badge,
    });
    button.addEventListener("click", () => {
      state.fuel = fuel.key;
      saveFuelPreference(fuel.key);
      renderTabs();
      renderHistory(state.data);
    });
    return button;
  });
  $("tabs").replaceChildren(...tabs);
}

function renderHistory(data) {
  const fuel = FUELS.find((f) => f.key === state.fuel);
  const points = data.history
    .filter((n) => n.prices[fuel.key])
    .slice(0, HISTORY_POINTS)
    .reverse()
    .map((n) => ({ day: parseDay(n.valid_from), value: n.prices[fuel.key].gross }));

  $("history-section").hidden = points.length === 0;
  if (points.length === 0) return;

  // wykres
  const chart = $("chart");
  const width = chart.clientWidth || 448;
  const height = 160;
  const pad = { top: 14, right: 10, bottom: 24, left: 40 };
  chart.setAttribute("viewBox", `0 0 ${width} ${height}`);

  const values = points.map((p) => p.value);
  let min = Math.min(...values);
  let max = Math.max(...values);
  if (max - min < 0.1) {
    min -= 0.05;
    max += 0.05;
  }
  const x = (i) =>
    pad.left + (points.length === 1 ? 0.5 : i / (points.length - 1)) * (width - pad.left - pad.right);
  const y = (v) => pad.top + (1 - (v - min) / (max - min)) * (height - pad.top - pad.bottom);

  const nodes = [];
  for (const v of [max, (min + max) / 2, min]) {
    nodes.push(svg("line", { class: "grid", x1: pad.left, x2: width - pad.right, y1: y(v), y2: y(v) }));
    const label = svg("text", { x: pad.left - 6, y: y(v) + 4, "text-anchor": "end" });
    label.textContent = fmtPrice.format(v);
    nodes.push(label);
  }
  const line = points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join("");
  nodes.push(svg("path", { class: "line", d: line }));
  const last = points.length - 1;
  nodes.push(svg("circle", { class: "dot", cx: x(last), cy: y(points[last].value), r: 4.5 }));
  for (const [i, anchor] of [[0, "start"], [points.length - 1, "end"]]) {
    const label = svg("text", { x: x(i), y: height - 6, "text-anchor": anchor });
    label.textContent = fmtShort.format(points[i].day);
    nodes.push(label);
  }
  chart.replaceChildren(...nodes);

  // lista ostatnich zmian
  const newestFirst = points.slice().reverse();
  const items = newestFirst.slice(0, 7).map((p, i) =>
    el("li", {}, [
      el("span", { class: "day", text: fmtDate.format(p.day) }),
      el("span", { class: "val" }, [
        `${fmtPrice.format(p.value)} zł`,
        changeNode(p.value, newestFirst[i + 1]?.value),
      ]),
    ]),
  );
  $("history-list").replaceChildren(...items);
}

function render(data) {
  if (!data?.latest) {
    $("board-rows").replaceChildren(el("tr", {}, [el("td", { colspan: "3", class: "board-note", text: "Brak danych. Ceny pojawią się po pierwszym obwieszczeniu." })]));
    return;
  }
  state.data = data;
  renderValidity(data);
  renderSigns(data);
  renderTabs();
  renderHistory(data);
}

async function load() {
  const button = $("refresh");
  button.classList.add("spinning");
  $("error").hidden = true;
  try {
    const response = await fetch(DATA_URL, { cache: "no-cache" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    $("offline").hidden = response.headers.get("X-Served-From") !== "cache";
    render(await response.json());
  } catch (error) {
    $("error").textContent = `Nie udało się pobrać cen (${error.message}). Spróbuj odświeżyć.`;
    $("error").hidden = false;
  } finally {
    button.classList.remove("spinning");
  }
  loadMarket(); // niezależnie od cen paliw; błąd tylko ukrywa sekcję
}

async function loadMarket() {
  try {
    const response = await fetch(MARKET_URL, { cache: "no-cache" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    renderMarket(await response.json());
  } catch {
    $("market-section").hidden = true;
  }
}

function setupInstallHints() {
  const standalone =
    window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);
  $("install-ios").hidden = standalone || !isIos;

  let deferredPrompt = null;
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredPrompt = event;
    $("install-android").hidden = false;
  });
  $("install-android").addEventListener("click", async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    deferredPrompt = null;
    $("install-android").hidden = true;
  });
}

$("today-date").textContent = fmtLong.format(startOfToday());
$("refresh").addEventListener("click", load);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") load();
});
window.addEventListener("resize", () => state.data && renderHistory(state.data));
setupInstallHints();
load();

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").catch((error) => console.warn("SW:", error));
}
