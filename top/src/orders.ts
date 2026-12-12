import { randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { catalogue, reservationHours } from "./config.mjs";

export const checkoutMinutes = 40;
export const uuidPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;

export type Status = "reserved" | "pending" | "paid" | "expired" | "failed" | "cancelled" | "collected";
type Method = "reserve" | "pay";
type Product = (typeof catalogue)[number];
const products = new Map(catalogue.map((product) => [product.id, product]));

export type Order = {
  key: string;
  code: string;
  method: Method;
  status: Status;
  name: string;
  email: string;
  created_at: number;
  expires_at: number;
  cents: number;
  stripe_id: string | null;
  stripe_url: string | null;
  items: string[];
};

export type OrderInput = {
  key: string;
  method: Method;
  items: string[];
  name: string;
  email: string;
  expectedCents: number;
};

export class ShopError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseOrder(value: unknown, acceptPay: boolean): OrderInput {
  if (!isRecord(value) || typeof value.key !== "string" || !uuidPattern.test(value.key)) {
    throw new ShopError(400, "La solicitud de pedido no es válida.");
  }
  if (value.method !== "reserve" && (value.method !== "pay" || !acceptPay)) {
    throw new ShopError(400, "La modalidad de pago no está disponible.");
  }
  const ids = value.items;
  if (!Array.isArray(ids) || !ids.length || ids.length > products.size ||
      ids.some((id) => typeof id !== "string" || !products.has(id)) || new Set(ids).size !== ids.length) {
    throw new ShopError(400, "Revisa las prendas del carrito.");
  }
  const name = typeof value.name === "string" ? value.name.trim() : "";
  const email = typeof value.email === "string" ? value.email.trim().toLowerCase() : "";
  if (name.length < 2 || name.length > 80 || /[\u0000-\u001f]/.test(name) ||
      email.length > 150 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new ShopError(400, "Escribe un nombre y un email de contacto válidos.");
  }
  if (typeof value.expectedCents !== "number" || !Number.isSafeInteger(value.expectedCents)) {
    throw new ShopError(400, "El total indicado no es válido.");
  }
  return { key: value.key.toLowerCase(), method: value.method, items: ids.toSorted(), name, email, expectedCents: value.expectedCents };
}

export class Orders {
  db: DatabaseSync;

  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA busy_timeout = 5000;
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS orders (
        key TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE,
        method TEXT NOT NULL CHECK(method IN ('reserve', 'pay')),
        status TEXT NOT NULL CHECK(status IN ('reserved', 'pending', 'paid', 'expired', 'failed', 'cancelled', 'collected')),
        name TEXT NOT NULL, email TEXT NOT NULL,
        created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL,
        cents INTEGER NOT NULL CHECK(cents > 0),
        stripe_id TEXT UNIQUE, stripe_url TEXT
      ) STRICT;
      CREATE TABLE IF NOT EXISTS order_items (
        order_key TEXT NOT NULL REFERENCES orders(key), product_id TEXT NOT NULL,
        title TEXT NOT NULL, cents INTEGER NOT NULL CHECK(cents > 0),
        PRIMARY KEY(order_key, product_id)
      ) STRICT;
      CREATE INDEX IF NOT EXISTS order_items_by_product ON order_items(product_id);
      CREATE INDEX IF NOT EXISTS order_state_and_expiry ON orders(status, expires_at);
      CREATE TABLE IF NOT EXISTS stripe_events (id TEXT PRIMARY KEY) STRICT;
    `);
  }

  transaction<T>(operation: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = operation();
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  releaseStale(now = Date.now()) {
    this.db.prepare(`UPDATE orders SET status = 'expired'
      WHERE expires_at <= ? AND (status = 'reserved' OR (status = 'pending' AND stripe_id IS NULL))`).run(now);
  }

  get(key: string): Order | null {
    const row = this.db.prepare("SELECT * FROM orders WHERE key = ?").get(key);
    if (!row) return null;
    const items = this.lineItems(key).map((line) => line.id);
    return { ...(row as Omit<Order, "items">), items };
  }

  lineItems(key: string) {
    return this.db.prepare(`SELECT product_id AS id, title, cents FROM order_items
      WHERE order_key = ? ORDER BY product_id`).all(key) as Pick<Product, "id" | "title" | "cents">[];
  }

  stock(now = Date.now()): Record<string, number> {
    this.releaseStale(now);
    const used = this.db.prepare(`SELECT order_items.product_id AS id, count(*) AS quantity
      FROM order_items JOIN orders ON orders.key = order_items.order_key
      WHERE orders.status IN ('reserved','pending','paid','collected') GROUP BY order_items.product_id`).all() as { id: string; quantity: number }[];
    const remaining = Object.fromEntries(catalogue.map((product) => [product.id, product.stock]));
    for (const { id, quantity } of used) {
      if (id in remaining) remaining[id] = Math.max(0, remaining[id] - quantity);
    }
    return remaining;
  }

  place(input: OrderInput, now = Date.now()): Order {
    return this.transaction(() => {
      const available = this.stock(now);
      const existing = this.get(input.key);
      if (existing) {
        if (existing.method !== input.method || existing.name !== input.name ||
            existing.email !== input.email || existing.cents !== input.expectedCents ||
            existing.items.join(",") !== input.items.join(",")) {
          throw new ShopError(409, "Ya existe un intento con ese carrito. Consulta el estado del pedido antes de volver a intentarlo.");
        }
        return existing;
      }
      const selected = input.items.map((id) => products.get(id)!);
      const total = selected.reduce((sum, product) => sum + product.cents, 0);
      if (input.expectedCents !== total) throw new ShopError(409, "El importe ha cambiado. Recarga la boutique para ver los precios actuales.");
      const missing = selected.find((product) => !available[product.id]);
      if (missing) throw new ShopError(409, missing.title + " ya no está disponible. Quita la prenda del carrito.");
      const reserved = input.method === "reserve";
      const deadline = now + (reserved ? reservationHours * 60 : checkoutMinutes) * 60_000;
      const code = "CC-" + randomBytes(5).toString("hex").toUpperCase();
      this.db.prepare(`INSERT INTO orders (key, code, method, status, name, email, created_at, expires_at, cents)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
        input.key, code, input.method, reserved ? "reserved" : "pending", input.name, input.email, now, deadline, total
      );
      const add = this.db.prepare("INSERT INTO order_items (order_key, product_id, title, cents) VALUES (?, ?, ?, ?)");
      for (const product of selected) add.run(input.key, product.id, product.title, product.cents);
      return this.get(input.key)!;
    });
  }

  attachStripe(key: string, id: string, url: string): Order {
    return this.transaction(() => {
      this.releaseStale();
      const order = this.get(key)!;
      if (order.status !== "pending") return order;
      if (order.stripe_id && order.stripe_id !== id) {
        throw new ShopError(502, "No se pudo asociar la sesión de pago.");
      }
      this.db.prepare("UPDATE orders SET stripe_id = ?, stripe_url = ? WHERE key = ?").run(id, url, key);
      return this.get(key)!;
    });
  }

  applyStripe(key: string, stripeId: string, state: "paid" | "expired" | null, eventId?: string) {
    return this.transaction(() => {
      const order = this.get(key);
      if (!order || order.stripe_id !== stripeId) return false;
      if (eventId && !this.db.prepare("INSERT OR IGNORE INTO stripe_events (id) VALUES (?)").run(eventId).changes) return true;
      if (order.status === "pending" && state) {
        this.db.prepare("UPDATE orders SET status = ?, stripe_url = NULL WHERE key = ?").run(state, key);
      }
      return true;
    });
  }

  cancelUnpaid(key: string) {
    this.db.prepare(`UPDATE orders SET status = 'cancelled' WHERE key = ? AND
      (status = 'reserved' OR (status = 'pending' AND stripe_id IS NULL))`).run(key);
    return this.get(key);
  }

  simulate(key: string, state: "paid" | "failed") {
    this.releaseStale();
    this.db.prepare(`UPDATE orders SET status = ? WHERE key = ? AND status = 'pending' AND stripe_id IS NULL`).run(state, key);
    return this.get(key);
  }

  staleStripeKeys(now = Date.now()) {
    return this.db.prepare(`SELECT key FROM orders WHERE status = 'pending' AND stripe_id IS NOT NULL AND expires_at <= ?
      ORDER BY expires_at LIMIT 20`).all(now) as { key: string }[];
  }

  list() {
    this.releaseStale();
    const rows = this.db.prepare("SELECT key FROM orders ORDER BY created_at DESC LIMIT 100").all() as { key: string }[];
    return rows.map(({ key }) => this.get(key)!);
  }

  collect(code: string) {
    return this.transaction(() => {
      this.releaseStale();
      return this.db.prepare("UPDATE orders SET status = 'collected' WHERE code = ? AND status IN ('reserved', 'paid')").run(code).changes > 0;
    });
  }

  close() {
    this.db.close();
  }
}

export function publicOrder(order: Order) {
  return {
    key: order.key,
    code: ["reserved", "paid", "collected"].includes(order.status) ? order.code : null,
    status: order.status,
    items: order.items,
    expiresAt: order.expires_at,
    cents: order.cents,
    checkoutUrl: order.status === "pending" ? order.stripe_url : null
  };
}
