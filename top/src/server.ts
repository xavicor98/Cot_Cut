import { createHash, timingSafeEqual } from "node:crypto";
import { mkdirSync, existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Orders, ShopError, parseOrder, publicOrder, uuidPattern, type Order, type Status } from "./orders.ts";
import { StripeCheckout } from "./stripe.ts";
import { business } from "./config.mjs";
import { escapeHtml, renderPage } from "./views.mjs";

type Mode = "demo" | "reservation" | "stripe-test" | "stripe-live";
type Options = {
  mode: Mode;
  dbFile: string;
  publicOrigin: string;
  adminToken: string;
  stripe?: StripeCheckout;
};

const root = new URL("../", import.meta.url);
const dist = new URL("dist/", root);
const types: Record<string, string> = {
  mjs: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8", webp: "image/webp"
};

const framePolicy = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; " +
  "connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; " +
  "frame-src " + new URL(business.mapEmbed).origin;

function headers(response: ServerResponse) {
  response.setHeader("Content-Security-Policy", framePolicy);
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Referrer-Policy", "no-referrer");
  response.setHeader("Cache-Control", "no-store");
}

function send(response: ServerResponse, status: number, content: string | Buffer, mime = "text/plain; charset=utf-8") {
  response.writeHead(status, { "Content-Type": mime });
  response.end(content);
}

function json(response: ServerResponse, status: number, value: unknown) {
  send(response, status, JSON.stringify(value), "application/json; charset=utf-8");
}

async function body(request: IncomingMessage, limit = 8_192) {
  const size = Number(request.headers["content-length"] ?? 0);
  if (size > limit) throw new ShopError(413, "Solicitud demasiado grande.");
  const chunks: Buffer[] = [];
  let readSize = 0;
  // Do not destroy the socket on early exit. This lets Node return a 413.
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    readSize += bytes.length;
    if (readSize > limit) throw new ShopError(413, "Solicitud demasiado grande.");
    chunks.push(bytes);
  }
  return Buffer.concat(chunks);
}

async function jsonBody(request: IncomingMessage) {
  if (!request.headers["content-type"]?.startsWith("application/json")) {
    throw new ShopError(415, "Se esperaba una solicitud JSON.");
  }
  const bytes = await body(request);
  try { return JSON.parse(bytes.toString("utf8")) as unknown; } catch {
    throw new ShopError(400, "La solicitud no tiene un formato válido.");
  }
}

function sameOriginRequest(request: IncomingMessage) {
  if (request.headers["sec-fetch-site"] === "cross-site") {
    throw new ShopError(403, "Abre la boutique para completar esta operación.");
  }
}

function secureEqual(candidate: string, expected: string) {
  const digest = (text: string) => createHash("sha256").update(text).digest();
  return timingSafeEqual(digest(candidate), digest(expected));
}

function limiter() {
  const buckets = new Map<string, { count: number; deadline: number }>();
  return (key: string, limit: number, duration: number) => {
    const now = Date.now();
    if (buckets.size > 2_000) {
      for (const [id, bucket] of buckets) if (bucket.deadline <= now) buckets.delete(id);
    }
    const previous = buckets.get(key);
    const bucket = previous && previous.deadline > now ? previous : { count: 0, deadline: now + duration };
    if (!previous && buckets.size >= 10_000) throw new ShopError(429, "Hay demasiadas solicitudes. Vuelve a intentarlo en unos minutos.");
    bucket.count += 1;
    buckets.set(key, bucket);
    if (bucket.count > limit) throw new ShopError(429, "Espera unos minutos antes de volver a intentarlo.");
  };
}

const labels: Record<Status, string> = {
  reserved: "Reservado · cobrar al recoger", pending: "Pago pendiente", paid: "Pago confirmado",
  collected: "Recogido", expired: "Caducado", failed: "Pago rechazado", cancelled: "Cancelado"
};
const pickupDate = new Intl.DateTimeFormat("es-ES", {
  timeZone: business.timeZone, dateStyle: "short", timeStyle: "short"
});
const euro = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" });

function adminPage(store: Orders, notice: string, demo: boolean) {
  const rows = store.list().map((order) => {
    const items = store.lineItems(order.key).map((item) => escapeHtml(item.title)).join(", ");
    const date = order.status === "reserved" ? "<br>Hasta el " + pickupDate.format(order.expires_at) : "";
    const collect = order.status === "reserved" || order.status === "paid"
      ? `<form action="/gestion/recoger" method="post"><input type="hidden" name="code" value="${order.code}">
           <button class="button button-outline" type="submit">${order.status === "reserved" ? "Cobrado y recogido" : "Recogido"}</button></form>`
      : "";
    return `<tr><th scope="row">${order.code}</th><td>${items}</td><td>${escapeHtml(order.name)}<br>${escapeHtml(order.email)}</td>
      <td>${labels[order.status]}${date}</td><td>${euro.format(order.cents / 100)}</td><td>${collect}</td></tr>`;
  }).join("");
  return `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="robots" content="noindex"><title>Pedidos · Cot &amp; Cut</title><link rel="stylesheet" href="/assets/styles.css">
    <main class="wrap styles"><h1>Pedidos</h1>
      ${demo ? "<p>Entorno de prueba</p>" : ""}
      ${notice ? '<p role="status">' + escapeHtml(notice) + '</p>' : ''}
      ${rows ? '<div class="admin-table"><table><thead><tr><th scope="col">Código</th><th scope="col">Prendas</th><th scope="col">Contacto</th><th scope="col">Estado</th><th scope="col">Importe</th><th scope="col">Entrega</th></tr></thead><tbody>' +
        rows + '</tbody></table></div>' : '<p>Todavía no hay pedidos.</p>'}
    </main></html>`;
}

export function startShop({ mode, dbFile, publicOrigin, adminToken, stripe }: Options) {
  if ((mode === "stripe-test" || mode === "stripe-live") && !stripe) throw new Error("Falta configurar Stripe.");
  if (dbFile !== ":memory:") mkdirSync(dirname(dbFile), { recursive: true, mode: 0o700 });
  const store = new Orders(dbFile);
  if (dbFile !== ":memory:") store.db.exec("PRAGMA synchronous = FULL");
  const demo = mode === "demo" || mode === "stripe-test";
  const rate = limiter();
  const clientIp = (request: IncomingMessage) => request.socket.remoteAddress ?? "local";
  const lookup = (key: string): Order => {
    store.releaseStale();
    const order = store.get(key.toLowerCase());
    if (!order) throw new ShopError(404, "No hemos encontrado el pedido.");
    return order;
  };
  const pageHtml = (page: "salon" | "boutique") => renderPage({
    page, origin: publicOrigin, demo, asset: (file: string) => "/assets/" + file
  })
    .replace("<!-- COT_STYLES -->", '<link rel="stylesheet" href="/assets/styles.css">')
    .replace("<!-- COT_SCRIPT -->", '<script type="module" src="/assets/storefront.mjs"></script>');

  async function handle(request: IncomingMessage, response: ServerResponse) {
    headers(response);
    const path = new URL(request.url ?? "/", "http://localhost").pathname;
    const method = request.method;

    if (path === "/api/stripe/webhook" && method === "POST") {
      if (!stripe) throw new ShopError(404, "No disponible.");
      stripe.webhook(String(request.headers["stripe-signature"] ?? ""), await body(request, 262_144), store);
      return json(response, 200, { received: true });
    }
    if (path === "/api/catalogue" && method === "GET") {
      return json(response, 200, { stock: store.stock(), demo, mode: mode === "demo" ? "simulated" : mode === "reservation" ? "disabled" : mode });
    }
    if (path === "/api/orders" && method === "POST") {
      sameOriginRequest(request);
      rate("create:" + clientIp(request), 16, 15 * 60_000);
      const input = parseOrder(await jsonBody(request), mode !== "reservation");
      let order = store.place(input);
      if (stripe && order.status === "pending" && !order.stripe_id) {
        order = await stripe.create(order, store.lineItems(order.key), store);
      }
      return json(response, 200, publicOrder(order));
    }
    const orderPath = /^\/api\/orders\/([0-9a-f-]+)(?:\/(cancel|paid|failed))?$/i.exec(path);
    if (orderPath && uuidPattern.test(orderPath[1])) {
      const [, key, action] = orderPath;
      if (method === "GET" && !action) {
        rate("status:" + clientIp(request), 120, 60_000);
        let order = lookup(key);
        if (stripe && order.status === "pending" && order.stripe_id) {
          try { order = await stripe.refresh(order, store); } catch (error) {
            if (!(error instanceof ShopError) || error.status !== 502) throw error;
          }
        }
        return json(response, 200, publicOrder(order));
      }
      if (method === "POST" && action) {
        sameOriginRequest(request);
        rate("update:" + clientIp(request), 25, 60_000);
        await jsonBody(request);
        let order = lookup(key);
        if (action === "cancel") {
          order = stripe && order.status === "pending" && order.stripe_id
            ? await stripe.cancel(order, store) : store.cancelUnpaid(order.key)!;
        } else {
          if (mode !== "demo" || (action !== "paid" && action !== "failed")) throw new ShopError(404, "No disponible.");
          order = store.simulate(order.key, action)!;
        }
        return json(response, 200, publicOrder(order));
      }
    }
    if (path === "/gestion/" || path === "/gestion/recoger") {
      if (!adminToken) throw new ShopError(404, "No disponible.");
      const auth = request.headers.authorization ?? "";
      const value = auth.startsWith("Basic ") ? Buffer.from(auth.slice(6), "base64").toString("utf8") : "";
      if (!secureEqual(value, "raquel:" + adminToken)) {
        rate("admin:" + clientIp(request), 12, 15 * 60_000);
        response.setHeader("WWW-Authenticate", 'Basic realm="Cot & Cut"');
        return send(response, 401, "Se requiere acceso a la gestión de pedidos.");
      }
      if (path === "/gestion/recoger" && method === "POST") {
        sameOriginRequest(request);
        if (request.headers.origin && request.headers.origin !== publicOrigin) throw new ShopError(403, "Origen de gestión no permitido.");
        const form = new URLSearchParams((await body(request)).toString("utf8"));
        const code = form.get("code") ?? "";
        const collected = /^CC-[A-F0-9]{10}$/.test(code) && store.collect(code);
        response.writeHead(303, { Location: "/gestion/?resultado=" + (collected ? "recogido" : "pendiente") });
        return response.end();
      }
      if (path === "/gestion/" && method === "GET") {
        const result = new URL(request.url!, "http://localhost").searchParams.get("resultado");
        const notice = result === "recogido" ? "Recogida registrada."
          : result === "pendiente" ? "El pedido no está disponible para entrega." : "";
        return send(response, 200, adminPage(store, notice, demo), "text/html; charset=utf-8");
      }
    }
    if ((method === "GET" || method === "HEAD") && (path === "/" || path === "/rincon/")) {
      return send(response, 200, pageHtml(path === "/" ? "salon" : "boutique"), "text/html; charset=utf-8");
    }
    if (demo && path === "/compact/" && (method === "GET" || method === "HEAD")) {
      const local = new URL("compact/index.html", dist);
      if (!existsSync(local)) throw new ShopError(404, "Genera la demo con npm run build.");
      return send(response, 200, await readFile(local), "text/html; charset=utf-8");
    }
    if (method === "GET" && (path === "/rincon" || (demo && path === "/compact"))) {
      response.writeHead(308, { Location: path + "/" });
      return response.end();
    }
    const asset = /^\/(compact\/)?assets\/([a-z0-9-]+\.(mjs|css|webp))$/.exec(path);
    if (asset && (!asset[1] || demo) && (method === "GET" || method === "HEAD")) {
      const [ , prefix = "", filename, extension] = asset;
      const local = new URL(prefix + "assets/" + filename, dist);
      if (!existsSync(local)) throw new ShopError(404, "Archivo no encontrado.");
      response.setHeader("Cache-Control", "public, max-age=3600");
      return send(response, 200, await readFile(local), types[extension]);
    }
    if (method === "GET" && path === "/robots.txt") {
      return send(response, 200, demo ? "User-agent: *\nDisallow: /\n" :
        "User-agent: *\nDisallow: /gestion/\nDisallow: /api/\nSitemap: " + publicOrigin + "/sitemap.xml\n");
    }
    if (method === "GET" && path === "/sitemap.xml" && !demo) {
      return send(response, 200, '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
        ["/", "/rincon/"].map((item) => "<url><loc>" + escapeHtml(publicOrigin + item) + "</loc></url>").join("") +
        "</urlset>", "application/xml; charset=utf-8");
    }
    throw new ShopError(404, "Página no encontrada.");
  }

  const server = createServer({ requestTimeout: 15_000, headersTimeout: 10_000, maxHeaderSize: 12_288 }, (request, response) => {
    void handle(request, response).catch((error: unknown) => {
      const known = error instanceof ShopError;
      if (!known || error.status === 422 || error.status >= 500) console.error("Operación de tienda fallida:", known ? error.status : "error interno");
      if (!response.headersSent) json(response, known ? error.status : 500, {
        error: known ? error.message : "La tienda no puede completar esta operación en este momento."
      });
      else response.end();
    });
  });
  let refreshing = false;
  const timer = setInterval(async () => {
    if (!stripe || refreshing) return;
    refreshing = true;
    try {
      store.releaseStale();
      const results = await Promise.allSettled(store.staleStripeKeys().map(({ key }) => stripe.refresh(lookup(key), store)));
      if (results.some((result) => result.status === "rejected")) console.warn("Quedan pagos pendientes de verificar.");
    } finally { refreshing = false; }
  }, 60_000);
  timer.unref();
  server.once("close", () => { clearInterval(timer); store.close(); });
  return { server, store };
}

function launch() {
  const mode = (process.env.SHOP_MODE ?? "demo") as Mode;
  if (!["demo", "reservation", "stripe-test", "stripe-live"].includes(mode)) throw new Error("SHOP_MODE no reconocido.");
  const port = Number(process.env.PORT ?? 3000);
  const local = "http://localhost:" + port;
  const configuredOrigin = new URL(process.env.PUBLIC_ORIGIN ?? local);
  const publicOrigin = configuredOrigin.origin;
  const adminToken = process.env.ORDER_ADMIN_TOKEN ?? "";
  const live = mode === "stripe-live";
  const servePublic = live || mode === "reservation";
  if (servePublic && (configuredOrigin.protocol !== "https:" || adminToken.length < 24)) {
    throw new Error("Para el modo público, configura PUBLIC_ORIGIN HTTPS y una contraseña de gestión de al menos 24 caracteres.");
  }
  const secret = process.env.STRIPE_SECRET_KEY ?? "";
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET ?? "";
  const useStripe = live || mode === "stripe-test";
  if (useStripe && (!new RegExp("^(sk|rk)_" + (live ? "live" : "test") + "_[A-Za-z0-9]+$").test(secret) || !webhookSecret.startsWith("whsec_"))) {
    throw new Error("Configura las credenciales de Stripe y su secreto de webhook para el entorno elegido.");
  }
  if (!existsSync(new URL("assets/styles.css", dist))) throw new Error("Ejecuta npm run build antes de iniciar.");
  const stripe = useStripe ? new StripeCheckout({ secret, webhookSecret, publicOrigin, live }) : undefined;
  const dbFile = resolve(process.env.ORDER_DATA_DIR ?? fileURLToPath(new URL("data/", root)), mode + ".sqlite");
  process.umask(0o077);
  const { server } = startShop({ mode, dbFile, publicOrigin, adminToken, stripe });
  const bind = process.env.HOST ?? "127.0.0.1";
  server.listen(port, bind, () => console.log("Cot & Cut · " + mode + " · " + local));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) launch();
