import { all, one, browserStorage, registerSiteInteractions } from "./site.mjs";

const config = JSON.parse(one("#shop-config").textContent);
const { business, catalogue, reservationHours, titles } = config;
const productById = new Map(catalogue.map((product) => [product.id, product]));
const standalone = document.body.hasAttribute("data-standalone");
const cart = one("#carrito");
const form = one("[data-order-form]");
const keyPrefix = "cot-cut-v1-" + (standalone ? "preview-" : "shop-");
const storage = browserStorage(keyPrefix);
const { read, write } = storage;
const renderMaps = registerSiteInteractions(business, storage);
const uuidPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;

const currency = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 2 });
const money = (cents) => currency.format(cents / 100) + "€";
const shopperDate = new Intl.DateTimeFormat("es-ES", {
  timeZone: business.timeZone, dateStyle: "long", timeStyle: "short"
});
const cartItems = () => [...new Set(read("cart", []))].filter((id) => productById.has(id));
let stock = null;
let paymentMode = "disabled";
let demo = true;
let currentOrder = null;
let activeKey = null;
let busy = false;
let lastFocus = null;
let statusTimer = null;

function applyToggle() {
  if (!standalone) return;
  const target = location.hash;
  const view = ["#rincon", "#recogida"].includes(target) ? "boutique"
    : target === "#peluqueria" || !target ? "salon" : document.body.dataset.page;
  const changed = document.body.dataset.page !== view;
  document.body.dataset.page = view;
  all("[data-view]").forEach((el) => { el.hidden = el.dataset.view !== view; });
  all("[data-nav]").forEach((el) => {
    if (el.dataset.nav === view) el.setAttribute("aria-current", "page");
    else el.removeAttribute("aria-current");
  });
  document.title = titles[view];
  renderMaps();
  if (changed) {
    window.scrollTo(0, 0);
    one("#contenido").focus({ preventScroll: true });
  }
}
function announce(message) {
  one("[data-announcer]").textContent = message;
}
function setError(message = "") {
  const el = one("[data-cart-error]");
  el.hidden = !message;
  el.textContent = message;
}
function element(tag, text, className = "") {
  const el = document.createElement(tag);
  if (text) el.textContent = text;
  if (className) el.className = className;
  return el;
}
function productImage(product) {
  const el = element("img");
  el.src = standalone
    ? one("[data-add='" + product.id + "']").closest("article").querySelector("img").src
    : "/assets/" + product.image;
  el.alt = "";
  el.width = 64;
  el.height = 64;
  return el;
}
function renderCart() {
  const ids = cartItems();
  one("[data-cart-count]").textContent = String(ids.length);
  one("[data-cart-open]").setAttribute("aria-label", "Abrir carrito, " + ids.length + (ids.length === 1 ? " prenda" : " prendas"));
  for (const button of all("[data-add]")) {
    const id = button.dataset.add;
    const added = ids.includes(id);
    const available = !!stock && stock[id] > 0;
    const text = added ? "En el carrito" : stock === null ? "Consultando…" : available ? "Añadir al carrito" : "No disponible";
    button.disabled = added || !available;
    button.dataset.added = String(added);
    button.textContent = text;
    button.setAttribute("aria-label", text + (available && !added ? ": " : " · ") + productById.get(id).title);
  }
  const lines = ids.map((id) => {
    const product = productById.get(id);
    const details = element("div");
    details.append(element("b", product.title), element("span", money(product.cents), "fine"));
    const remove = element("button", "Quitar", "text-link");
    remove.type = "button";
    remove.dataset.remove = id;
    remove.setAttribute("aria-label", "Quitar " + product.title);
    const line = element("div", "", "cart-line");
    line.append(productImage(product), details, remove);
    return line;
  });
  one("[data-cart-items]").replaceChildren(...(lines.length ? lines : [element("p", "Tu carrito está vacío.", "cart-empty")]));
  one("[data-cart-checkout]").hidden = !ids.length;
  one("[data-total]").textContent = money(ids.reduce((sum, id) => sum + productById.get(id).cents, 0));
  one("[data-track-last]").hidden = !read("last", null);
  updateCheckout();
}
function updateCheckout() {
  const paidChoice = one("[data-pay-choice]");
  paidChoice.hidden = paymentMode === "disabled";
  one('input[value="pay"]', form).disabled = paidChoice.hidden;
  if (paidChoice.hidden) one('input[value="reserve"]', form).checked = true;
  one("[data-pay-choice-title]").textContent = paymentMode === "simulated" ? "Simular pago online" : "Pagar online";
  one("[data-pay-choice-caption]").textContent = paymentMode === "simulated" ? "Sin tarjeta ni cobro" : "Tarjeta mediante Stripe";
  one("[data-reservation-duration]").textContent = "Guardamos tus prendas durante " + reservationHours + " horas.";
  one("[data-demo-note]").hidden = !demo;
  one("[data-demo-note]").textContent = paymentMode === "stripe-test"
    ? "Entorno de pruebas de Stripe. Usa datos y tarjeta de prueba."
    : "Modo prueba. Usa datos ficticios. El pago es simulado.";
  const wantsPay = form.elements.method.value === "pay";
  one("[data-submit]").textContent = busy ? "Un momento…" : wantsPay
    ? (paymentMode === "simulated" ? "Probar el pago online" : "Continuar al pago") : "Reservar para recoger";
  one("[data-submit]").disabled = busy || !stock;
}
function showPanel(panel) {
  all("[data-panel]").forEach((el) => { el.hidden = el.dataset.panel !== panel; });
}
function openCart(panel) {
  if (!cart.open) {
    lastFocus = document.activeElement;
    cart.showModal();
  }
  showPanel(panel);
  setError();
  one("#cart-heading").focus();
}
function showOrder(order) {
  currentOrder = order;
  activeKey = order.key;
  write("last", order.key);
  const known = ["paid", "reserved", "collected"].includes(order.status);
  if (known) {
    write("cart", cartItems().filter((id) => !order.items.includes(id)));
    if (read("intent", null)?.key === order.key) write("intent", null);
  } else if (order.status !== "pending" && read("intent", null)?.key === order.key) {
    write("intent", null);
  }
  renderCart();
  showPanel("order");
  const content = element("div", "", "order-status-card");
  content.dataset.good = String(known);
  const titlesByState = {
    reserved: "Reserva registrada", paid: "Pago confirmado", collected: "Pedido recogido",
    pending: "Pago pendiente de confirmación", failed: "Pago rechazado", expired: "Plazo agotado",
    cancelled: "Pedido cancelado"
  };
  content.append(element("h3", titlesByState[order.status]));
  if (known) {
    const code = element("b", order.code, "order-code");
    const line = element("p", "Código de recogida ");
    line.append(code);
    content.append(line);
    if (order.status === "reserved") {
      content.append(element("p", "Paga " + money(order.cents) + " al recoger. Reserva válida hasta el " +
        shopperDate.format(new Date(order.expiresAt)) + ". Recoge tu pedido en horario de apertura."));
    }
    if (order.status === "paid") content.append(element("p", money(order.cents) + " confirmados. Recoge tu pedido en horario de apertura."));
    if (order.status !== "collected") content.append(element("p", business.street + ", Cambrils."));
  } else if (order.status === "pending") {
    content.append(element("p", "El pedido quedará listo para recoger cuando se confirme el pago. Puedes volver a consultar el estado desde el carrito."));
  } else {
    content.append(element("p", "Puedes volver al carrito para intentarlo de nuevo."));
  }
  one("[data-order-status]").replaceChildren(content);
  const pending = order.status === "pending";
  all("[data-mock-action]").forEach((button) => { button.hidden = !(pending && paymentMode === "simulated"); });
  one("[data-resume-payment]").hidden = !(pending && paymentMode.startsWith("stripe") && order.checkoutUrl);
  one("[data-refresh-order]").hidden = !pending;
  const cancel = one("[data-cancel-order]");
  cancel.hidden = !pending && order.status !== "reserved";
  cancel.textContent = pending ? "Cancelar el intento de pago" : "Cancelar reserva";
  if (statusTimer) clearInterval(statusTimer);
  statusTimer = pending && paymentMode.startsWith("stripe") ? setInterval(() => {
    if (cart.open && !one('[data-panel="order"]').hidden && !busy) track(order.key, false);
  }, 4_000) : null;
}

function localOrders() {
  const orders = read("orders", {});
  for (const order of Object.values(orders)) {
    if (["pending", "reserved"].includes(order.status) && order.expiresAt <= Date.now()) order.status = "expired";
  }
  return orders;
}
function localStock(orders = localOrders()) {
  const remaining = Object.fromEntries(catalogue.map((p) => [p.id, p.stock]));
  for (const order of Object.values(orders)) {
    if (["pending", "reserved", "paid"].includes(order.status)) {
      for (const id of order.items) remaining[id] -= 1;
    }
  }
  return remaining;
}
async function request(path, payload) {
  const response = await fetch("/api/" + path, payload === undefined ? { cache: "no-store" } : {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload)
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "No se pudo completar la consulta.");
  return result;
}
async function refreshStock() {
  const warning = one("[data-catalogue-error]");
  try {
    const result = standalone ? { stock: localStock(), mode: "simulated", demo: true } : await request("catalogue");
    stock = result.stock;
    paymentMode = result.mode;
    demo = result.demo;
    if (warning) warning.hidden = true;
  } catch {
    stock = null;
    if (warning) {
      warning.textContent = "No se pudo consultar la disponibilidad. Recarga la página para volver a intentarlo.";
      warning.hidden = false;
    }
  }
  renderCart();
}
async function newOrder(input) {
  if (!standalone) return request("orders", input);
  const orders = localOrders();
  if (orders[input.key]) return orders[input.key];
  const remaining = localStock(orders);
  if (input.items.some((id) => remaining[id] < 1)) throw new Error("Una prenda ya no está disponible. Quita esa prenda y vuelve a intentarlo.");
  const reserved = input.method === "reserve";
  const order = {
    key: input.key, code: "CC-" + input.key.slice(0, 8).toUpperCase(),
    status: reserved ? "reserved" : "pending", cents: input.expectedCents,
    items: input.items, expiresAt: Date.now() + (reserved ? reservationHours : 2 / 3) * 3_600_000
  };
  orders[input.key] = order;
  write("orders", orders);
  return order;
}
async function changeOrder(key, action) {
  if (!standalone) return request("orders/" + key + "/" + action, {});
  const orders = localOrders();
  const order = orders[key];
  if (!order) throw new Error("No hemos encontrado el pedido.");
  if (order.status === "pending" || (order.status === "reserved" && action === "cancel")) {
    order.status = action === "cancel" ? "cancelled" : action;
    write("orders", orders);
  }
  return order;
}
async function track(key, manual = true) {
  if (!uuidPattern.test(key ?? "")) return;
  if (manual) {
    if (busy) return;
    openCart("order");
    one("[data-order-status]").textContent = "Consultando el pedido…";
    one("[data-resume-payment]").hidden = true;
    one("[data-refresh-order]").hidden = false;
    one("[data-cancel-order]").hidden = true;
    all("[data-mock-action]").forEach((button) => { button.hidden = true; });
  }
  activeKey = key;
  busy = true;
  try {
    const order = standalone ? localOrders()[key] : await request("orders/" + key);
    if (!order) throw new Error("No hemos encontrado el pedido.");
    showOrder(order);
    await refreshStock();
  } catch (error) {
    if (manual) {
      one("[data-order-status]").textContent = "No se pudo consultar el pedido.";
      setError(error.message);
    }
  } finally {
    busy = false;
    updateCheckout();
  }
}
async function setOrderState(action) {
  if (busy || !currentOrder) return;
  busy = true;
  setError();
  try {
    showOrder(await changeOrder(currentOrder.key, action));
    await refreshStock();
  } catch (error) {
    setError(error.message);
  } finally {
    busy = false;
    updateCheckout();
  }
}

one("[data-cart-open]").addEventListener("click", () => openCart("cart"));
one("[data-cart-close]").addEventListener("click", () => cart.close());
cart.addEventListener("close", () => {
  if (statusTimer) clearInterval(statusTimer);
  if (lastFocus instanceof HTMLElement && document.contains(lastFocus)) lastFocus.focus();
});
all("[data-add]").forEach((button) => button.addEventListener("click", () => {
  if (!stock?.[button.dataset.add]) return;
  write("cart", [...cartItems(), button.dataset.add]);
  renderCart();
  announce(productById.get(button.dataset.add).title + " en el carrito.");
}));
one("[data-cart-items]").addEventListener("click", (event) => {
  const button = event.target.closest("[data-remove]");
  if (!button || busy) return;
  write("cart", cartItems().filter((id) => id !== button.dataset.remove));
  write("intent", null);
  renderCart();
  (one("[data-remove]") ?? one("#cart-heading")).focus();
});
one("[data-track-last]").addEventListener("click", () => track(read("last", "")));
one("[data-refresh-order]").addEventListener("click", () => track(activeKey));
one("[data-back-cart]").addEventListener("click", () => openCart("cart"));
one("[data-resume-payment]").addEventListener("click", () => {
  if (currentOrder?.checkoutUrl) location.assign(currentOrder.checkoutUrl);
});
one("[data-cancel-order]").addEventListener("click", () => setOrderState("cancel"));
all("[data-mock-action]").forEach((button) => button.addEventListener("click", () => setOrderState(button.dataset.mockAction)));
form.addEventListener("change", updateCheckout);
form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const items = cartItems().sort();
  if (busy || !items.length || !stock) return;
  const details = new FormData(form);
  const method = details.get("method");
  const fingerprint = [method, ...items].join("/");
  const previous = read("intent", null);
  const key = previous?.fingerprint === fingerprint ? previous.key : crypto.randomUUID();
  const expectedCents = items.reduce((sum, id) => sum + productById.get(id).cents, 0);
  write("intent", { fingerprint, key });
  busy = true;
  setError();
  updateCheckout();
  try {
    const order = await newOrder({
      key, items, method, expectedCents,
      name: String(details.get("name")).trim(), email: String(details.get("email")).trim()
    });
    write("last", key);
    if (order.status === "pending" && order.checkoutUrl) {
      location.assign(order.checkoutUrl);
      return;
    }
    showOrder(order);
    await refreshStock();
  } catch (error) {
    setError(error.message);
    await refreshStock();
  } finally {
    busy = false;
    updateCheckout();
  }
});

applyToggle();
if (!standalone) renderMaps();
window.addEventListener("hashchange", applyToggle);
window.addEventListener("storage", (event) => {
  if (["cart", "orders", "last", "intent"].some((key) => event.key === storage.key(key))) refreshStock();
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) refreshStock();
});
await refreshStock();
const returnKey = /^#pedido=([0-9a-f-]+)$/i.exec(location.hash)?.[1];
if (!standalone && returnKey && uuidPattern.test(returnKey)) {
  history.replaceState(null, "", location.pathname);
  await track(returnKey);
}
