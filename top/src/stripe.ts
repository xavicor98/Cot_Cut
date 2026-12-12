import { createHmac, timingSafeEqual } from "node:crypto";
import { ShopError, type Order, type Orders } from "./orders.ts";

type Session = {
  object: "checkout.session";
  id: string;
  client_reference_id: string;
  metadata: Record<string, string>;
  livemode: boolean;
  status: "open" | "complete" | "expired";
  payment_status: "paid" | "unpaid" | "no_payment_required";
  mode: string;
  amount_total: number;
  currency: string;
  url: string | null;
};

const origin = "https://api.stripe.com";
const shopName = "cot-cut-raquel";
const apiVersion = "2026-11-18.endive";

export class StripeCheckout {
  secret: string;
  webhookSecret: string;
  publicOrigin: string;
  live: boolean;
  transport: typeof fetch;

  constructor({ secret, webhookSecret, publicOrigin, live, transport = fetch }: {
    secret: string; webhookSecret: string; publicOrigin: string; live: boolean; transport?: typeof fetch;
  }) {
    this.secret = secret;
    this.webhookSecret = webhookSecret;
    this.publicOrigin = publicOrigin;
    this.live = live;
    this.transport = transport;
  }

  async api(path: string, form?: URLSearchParams, idempotencyKey?: string): Promise<Session> {
    const headers: Record<string, string> = {
      Authorization: "Bearer " + this.secret,
      "Stripe-Version": apiVersion
    };
    if (form) headers["Content-Type"] = "application/x-www-form-urlencoded";
    if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;
    try {
      const response = await this.transport(origin + "/v1/checkout/sessions" + path, {
        method: form ? "POST" : "GET",
        body: form, headers,
        signal: AbortSignal.timeout(8_000),
        redirect: "error"
      });
      if (!response.ok) throw new Error("Stripe returned HTTP " + response.status);
      return await response.json() as Session;
    } catch {
      throw new ShopError(502, "No se pudo consultar la pasarela. Vuelve a intentarlo en unos instantes.");
    }
  }

  async create(order: Order, lines: { title: string; cents: number }[], store: Orders) {
    const returnUrl = this.publicOrigin + "/rincon/#pedido=" + order.key;
    const params = new URLSearchParams({
      mode: "payment",
      "payment_method_types[0]": "card",
      "adaptive_pricing[enabled]": "false",
      success_url: returnUrl,
      cancel_url: returnUrl,
      client_reference_id: order.key,
      "metadata[shop]": shopName,
      customer_email: order.email,
      locale: "es",
      expires_at: String(Math.floor(order.expires_at / 1_000)),
      "custom_text[submit][message]": "Recogida en Cot & Cut by Raquel durante el horario de apertura."
    });
    lines.forEach(({ title, cents }, index) => {
      const prefix = "line_items[" + index + "]";
      params.set(prefix + "[quantity]", "1");
      params.set(prefix + "[price_data][currency]", "eur");
      params.set(prefix + "[price_data][unit_amount]", String(cents));
      params.set(prefix + "[price_data][product_data][name]", title);
    });
    const session = await this.api("", params, "cot-cut-order-" + order.key);
    this.assertSession(order, session);
    const url = session.url ? new URL(session.url) : null;
    if (session.status !== "open" || !url || url.origin !== "https://checkout.stripe.com") {
      throw new ShopError(502, "La pasarela no devolvió una sesión de pago abierta.");
    }
    return store.attachStripe(order.key, session.id, url.href);
  }

  assertSession(order: Order, session: Session) {
    if (session?.object !== "checkout.session" || !/^cs_(test|live)_[a-zA-Z0-9]+$/.test(session.id) ||
        session.metadata?.shop !== shopName || session.client_reference_id !== order.key ||
        session.mode !== "payment" || session.livemode !== this.live || order.method !== "pay" ||
        (order.stripe_id && session.id !== order.stripe_id) ||
        session.amount_total !== order.cents || session.currency !== "eur") {
      throw new ShopError(422, "Los datos de la pasarela no coinciden con el pedido.");
    }
  }

  reconcile(order: Order, session: Session, store: Orders, eventId?: string) {
    this.assertSession(order, session);
    const state = session.status === "complete" && session.payment_status === "paid" ? "paid"
      : session.status === "expired" && session.payment_status === "unpaid" ? "expired" : null;
    return store.applyStripe(order.key, session.id, state, eventId);
  }

  async refresh(order: Order, store: Orders) {
    if (!order.stripe_id || order.status !== "pending") return order;
    const session = await this.api("/" + order.stripe_id);
    this.reconcile(order, session, store);
    return store.get(order.key)!;
  }

  async cancel(order: Order, store: Orders) {
    if (!order.stripe_id || order.status !== "pending") return order;
    try {
      const session = await this.api("/" + order.stripe_id + "/expire", new URLSearchParams(), "cot-cut-cancel-" + order.key);
      this.reconcile(order, session, store);
    } catch {
      return this.refresh(order, store);
    }
    return store.get(order.key)!;
  }

  webhook(signature: string, body: Buffer, store: Orders, now = Date.now()) {
    const parts = signature.split(",").map((part) => part.trim());
    const timestamps = parts.filter((part) => part.startsWith("t="));
    const time = timestamps[0]?.slice(2);
    if (timestamps.length !== 1 || !time || !/^\d+$/.test(time) ||
        Math.abs(Math.floor(now / 1_000) - Number(time)) > 300) {
      throw new ShopError(400, "Firma de webhook no válida.");
    }
    const expected = createHmac("sha256", this.webhookSecret).update(time + ".").update(body).digest();
    const verified = parts.some((part) => {
      const match = /^v1=([a-f0-9]{64})$/i.exec(part);
      return !!match && timingSafeEqual(expected, Buffer.from(match[1], "hex"));
    });
    if (!verified) throw new ShopError(400, "Firma de webhook no válida.");

    let event: { id?: string; type?: string; livemode?: boolean; data?: { object?: Session } };
    try { event = JSON.parse(body.toString("utf8")); } catch {
      throw new ShopError(400, "Evento de webhook no válido.");
    }
    if (!event || !["checkout.session.completed", "checkout.session.expired", "checkout.session.async_payment_succeeded"].includes(event.type ?? "")) return;
    if (!event.id || event.livemode !== this.live) return;
    const session = event.data?.object;
    if (session?.metadata?.shop !== shopName || !session.client_reference_id) return;
    const order = store.get(session.client_reference_id);
    if (!order?.stripe_id) return;
    this.reconcile(order, session, store, event.id);
  }
}
