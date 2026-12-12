import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { business, catalogue } from "../src/config.mjs";
import { openingAt } from "../../assets/hours.mjs";
import { Orders, parseOrder } from "../src/orders.ts";
import { startShop } from "../src/server.ts";
import { StripeCheckout } from "../src/stripe.ts";
import { renderPage } from "../src/views.mjs";

const date = (it) => new Date(it);

test("apertura, cierre exacto y próxima apertura de Cambrils", () => {
  const opening = (timestamp) => openingAt(date(timestamp), business);
  assert.deepEqual(opening("2026-12-09T08:29:59Z"), { open: false, detail: "Abre hoy a las 09:30" });
  assert.deepEqual(opening("2026-12-09T08:30:00Z"), { open: true, detail: "Hasta las 16:00" });
  assert.deepEqual(opening("2026-12-09T15:00:00Z"), { open: false, detail: "Abre mañana a las 09:30" });
  assert.deepEqual(opening("2026-12-12T15:00:00Z"), { open: false, detail: "Abre lunes a las 09:30" });
  assert.deepEqual(opening("2026-12-13T10:00:00Z"), { open: false, detail: "Abre mañana a las 09:30" });
});
test("el indicador aplica el horario de verano y los cierres configurados", () => {
  assert.equal(openingAt(date("2026-07-07T07:30:00Z"), business).open, true);
  assert.deepEqual(openingAt(date("2026-07-07T08:00:00Z"), {
    ...business, exceptions: { "2026-07-07": [] }
  }), { open: false, detail: "Abre mañana a las 09:30" });
});

const sku = "jersey-rosa";
function input(id = sku, method = "reserve", more = {}) {
  return {
    key: randomUUID(), items: [id], expectedCents: catalogue.find((p) => p.id === id).cents,
    method, name: "Cliente de prueba", email: "cliente@example.com", ...more
  };
}

test("la reserva dura 48 horas, persiste tras reiniciar y libera inventario al vencer", async () => {
  const folder = await mkdtemp(join(tmpdir(), "cot-cut-test-"));
  const file = join(folder, "shop.sqlite");
  const now = Date.now();
  const request = parseOrder(input(), true);
  let store;
  try {
    store = new Orders(file);
    const order = store.place(request, now);
    assert.equal(order.expires_at - now, 48 * 3_600_000);
    assert.equal(store.stock(now)[sku], 0);
    store.close();
    store = new Orders(file);
    assert.equal(store.get(order.key).code, order.code);
    assert.equal(store.stock(order.expires_at - 1)[sku], 0);
    assert.equal(store.stock(order.expires_at)[sku], 1);
    assert.equal(store.get(order.key).status, "expired");
  } finally {
    store?.close();
    await rm(folder, { recursive: true, force: true });
  }
});
test("importe y productos se validan en el servidor", () => {
  const store = new Orders(":memory:");
  try {
    assert.throws(() => store.place(parseOrder(input(sku, "pay", { expectedCents: 1 }), true)), { status: 409 });
    assert.throws(() => parseOrder(input(sku, "reserve", { items: [sku, sku] }), true), { status: 400 });
    assert.throws(() => parseOrder(input(sku, "reserve", { items: ["inventado"] }), true), { status: 400 });
    assert.throws(() => parseOrder(input(sku, "pay"), false), { status: 400 });
    assert.equal(store.stock()[sku], 1);
  } finally { store.close(); }
});

async function shop(t, options = {}) {
  const { server, store } = startShop({
    mode: "demo", dbFile: ":memory:", publicOrigin: "http://localhost:3000",
    adminToken: "contraseña-ficticia-solo-test", ...options
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((done, reject) => server.close((error) => error ? reject(error) : done())));
  const base = "http://127.0.0.1:" + server.address().port;
  const get = (path, opts) => fetch(base + path, opts);
  const post = (path, value) => get(path, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(value)
  });
  return { store, get, post };
}

test("compiten dos carritos y solo uno consigue la última unidad", async (t) => {
  const { get, post } = await shop(t);
  const requests = [input(), input()];
  const submitted = await Promise.all(requests.map((order) => post("/api/orders", order)));
  assert.deepEqual(submitted.map((response) => response.status).sort(), [200, 409]);
  const winner = submitted.findIndex((response) => response.ok);
  const first = await submitted[winner].json();
  const retry = await (await post("/api/orders", requests[winner])).json();
  assert.equal(retry.code, first.code);
  assert.equal((await (await get("/api/catalogue")).json()).stock[sku], 0);
  assert.equal((await (await post("/api/orders/" + first.key + "/cancel", {})).json()).status, "cancelled");
  assert.equal((await (await get("/api/catalogue")).json()).stock[sku], 1);
});

const sandboxSecret = "whsec_fixture_only";
function stripeFixture({ abortFirst = false } = {}) {
  const sessions = new Map(), idempotency = new Map(), calls = [];
  let aborted = false;
  const transport = async (endpoint, opts) => {
    assert.equal(new URL(endpoint).origin, "https://api.stripe.com");
    const path = new URL(endpoint).pathname;
    if (path === "/v1/checkout/sessions") {
      const key = opts.headers["Idempotency-Key"];
      assert.ok(key);
      calls.push(key);
      const old = idempotency.get(key);
      if (old) return Response.json(sessions.get(old));
      const form = opts.body;
      const id = "cs_test_" + String(sessions.size + 1);
      const count = form.get("payment_method_types[0]");
      assert.equal(count, "card");
      assert.match(form.get("success_url"), /\/rincon\/#pedido=/);
      const session = {
        object: "checkout.session", id, client_reference_id: form.get("client_reference_id"),
        livemode: false, mode: "payment", status: "open", payment_status: "unpaid",
        currency: "eur", amount_total: Number(form.get("line_items[0][price_data][unit_amount]")),
        metadata: { shop: form.get("metadata[shop]") }, url: "https://checkout.stripe.com/c/pay/" + id
      };
      sessions.set(id, session);
      idempotency.set(key, id);
      if (abortFirst && !aborted) {
        aborted = true;
        throw new Error("Timeout tras crear la sesión");
      }
      return Response.json(session);
    }
    const [, id, action] = /\/sessions\/([^/]+)(?:\/(expire))?$/.exec(path) ?? [];
    const session = sessions.get(id);
    if (!session) return Response.json({}, { status: 404 });
    if (action) {
      if (session.status !== "open") return Response.json({}, { status: 400 });
      session.status = "expired";
    }
    return Response.json(session);
  };
  const stripe = new StripeCheckout({
    secret: "sk_test_fixture", webhookSecret: sandboxSecret, publicOrigin: "https://demo.example", live: false, transport
  });
  return { stripe, sessions, calls };
}
function signedEvent(object, type = "checkout.session.completed", id = "evt_" + randomUUID()) {
  const payload = JSON.stringify({ id, type, livemode: false, data: { object } });
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = "t=" + timestamp + ",v1=" + createHmac("sha256", sandboxSecret).update(timestamp + "." + payload).digest("hex");
  return { payload, signature };
}
async function hook(get, { payload, signature }) {
  return get("/api/stripe/webhook", {
    method: "POST", headers: { "Content-Type": "application/json", "Stripe-Signature": signature }, body: payload
  });
}

test("un pago pendiente carece de código y un evento sin firma válida se rechaza", async (t) => {
  const { stripe, sessions } = stripeFixture();
  const { get, post, store } = await shop(t, { mode: "stripe-test", stripe });
  const order = await (await post("/api/orders", input(sku, "pay"))).json();
  const session = sessions.values().next().value;
  const falsified = signedEvent({ ...session, status: "complete", payment_status: "paid" });
  assert.equal((await hook(get, { ...falsified, signature: "" })).status, 400);
  assert.equal((await hook(get, signedEvent({ ...session, status: "complete", payment_status: "unpaid" }))).status, 200);
  assert.equal((await post("/api/orders/" + order.key + "/paid", {})).status, 404);
  assert.equal(store.collect(store.get(order.key).code), false);
  assert.equal(order.code, null);
  const pending = await (await get("/api/orders/" + order.key + "?paid=true")).json();
  assert.equal(pending.status, "pending");
  assert.equal(pending.code, null);
});

test("importe incorrecto queda pendiente; evento válido y repetido registra una sola entrega", async (t) => {
  const { stripe, sessions } = stripeFixture();
  const { get, post, store } = await shop(t, { mode: "stripe-test", stripe });
  const order = await (await post("/api/orders", input(sku, "pay"))).json();
  const paid = { ...sessions.values().next().value, status: "complete", payment_status: "paid" };
  assert.equal((await hook(get, signedEvent({ ...paid, amount_total: 4 }))).status, 422);
  assert.equal(store.get(order.key).status, "pending");
  const event = signedEvent(paid);
  assert.equal((await hook(get, event)).status, 200);
  const ready = await (await get("/api/orders/" + order.key)).json();
  assert.equal(ready.status, "paid");
  assert.match(ready.code, /^CC-[A-F0-9]{10}$/);
  assert.equal(store.collect(ready.code), true);
  assert.equal((await hook(get, event)).status, 200);
  assert.equal(store.get(order.key).status, "collected");
  assert.equal(store.collect(ready.code), false);
  assert.equal(store.stock()[sku], 0);
});

test("la consulta autenticada a Stripe recupera un pago sin esperar el webhook", async (t) => {
  const { stripe, sessions } = stripeFixture();
  const { get, post } = await shop(t, { mode: "stripe-test", stripe });
  const order = await (await post("/api/orders", input(sku, "pay"))).json();
  Object.assign(sessions.values().next().value, { status: "complete", payment_status: "paid" });
  assert.equal((await (await get("/api/orders/" + order.key)).json()).status, "paid");
});

test("se retiene el stock hasta confirmar expiración con la pasarela", async (t) => {
  const { stripe } = stripeFixture();
  const { post, store } = await shop(t, { mode: "stripe-test", stripe });
  const order = await (await post("/api/orders", input(sku, "pay"))).json();
  assert.equal(store.stock(order.expiresAt + 1)[sku], 0);
  assert.equal((await (await post("/api/orders/" + order.key + "/cancel", {})).json()).status, "expired");
  assert.equal(store.stock()[sku], 1);
});

test("un timeout tras crear sesión se reintenta con la misma clave de Stripe", async (t) => {
  const { stripe, sessions, calls } = stripeFixture({ abortFirst: true });
  const { post, store } = await shop(t, { mode: "stripe-test", stripe });
  const form = input(sku, "pay");
  assert.equal((await post("/api/orders", form)).status, 502);
  assert.equal(store.stock()[sku], 0);
  const retry = await (await post("/api/orders", form)).json();
  assert.equal(retry.status, "pending");
  assert.ok(retry.checkoutUrl);
  assert.equal(calls.length, 2);
  assert.equal(calls[0], calls[1]);
  assert.equal(sessions.size, 1);
});

test("dos rutas con metadata local y ningún indexado durante la demo", async (t) => {
  const { get } = await shop(t);
  assert.match(await (await get("/")).text(), /<meta name="robots" content="noindex, nofollow">/);
  const boutique = await (await get("/rincon/")).text();
  assert.match(boutique, /El rincón de Raquel/);
  for (const product of catalogue) assert.ok(boutique.includes(product.title));
  const liveMarkup = renderPage({ page: "salon", demo: false, asset: (file) => file, origin: "https://salon.example" });
  assert.match(liveMarkup, /"@type":"HairSalon"/);
  assert.match(liveMarkup, /rel="canonical" href="https:\/\/salon.example\/"/);
  assert.equal((await get("/gestion/")).status, 401);
});

test("las dos rutas integran Maps junto a la dirección y esperan al consentimiento", async (t) => {
  const { get } = await shop(t);
  for (const route of ["/", "/rincon/"]) {
    const response = await get(route);
    const html = await response.text();
    assert.match(response.headers.get("content-security-policy"), /frame-src https:\/\/www\.google\.com/);
    assert.match(html, /<address>[^<]+<br>[^<]+<\/address>[\s\S]*?<section class="location-widget"[^>]+data-map>/);
    assert.match(html, /data-map-choice="accepted"/);
    assert.match(html, /data-map-choice="rejected"/);
    assert.match(html, /data-map-frame hidden/);
    assert.doesNotMatch(html, /<iframe\b|<link[^>]+(?:preconnect|dns-prefetch)/i);
    assert.doesNotMatch(html, /<a\b[^>]*href="https:\/\/www\.google\.com\/maps/i);
  }
});

test("Compact muestra el mismo catálogo y contacto en una página", async () => {
  const html = await readFile(new URL("../../index.html", import.meta.url), "utf8");
  const config = JSON.parse(/id="shop-config"[^>]*>([^<]+)<\/script>/.exec(html)[1]);
  assert.deepEqual(config.business, business);
  for (const product of catalogue) {
    assert.ok(html.includes(`<h3>${product.title}</h3><span class="product-price">${product.cents / 100}€</span>`));
  }
  assert.equal((html.match(/<h1\b/g) ?? []).length, 1);
  assert.match(html, /href="#peluqueria"/);
  assert.match(html, /href="#rincon"/);
  assert.match(html, /id="peluqueria"/);
  assert.match(html, /id="rincon"/);
  assert.equal((html.match(/>Consultar disponibilidad<\/a>/g) ?? []).length, catalogue.length);
  assert.equal((html.match(/ data-map>/g) ?? []).length, 1);
  assert.ok(html.includes('href="tel:' + business.phone + '"'));
  assert.doesNotMatch(html, /<dialog|data-order-form|data-cart-open|data-add=|<iframe\b/);
});
