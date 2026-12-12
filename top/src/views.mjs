import { business, catalogue, reservationHours } from "./config.mjs";

export const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
})[char]);

const cash = (cents) => (cents / 100).toLocaleString("es-ES", { maximumFractionDigits: 2 }) + "€";
const titles = {
  salon: "Cot & Cut by Raquel · Peluquería en Cambrils",
  boutique: "El rincón de Raquel · Boutique artesanal en Cambrils"
};
const descriptions = {
  salon: "Peluquería Cot & Cut by Raquel en Cambrils. Consulta el horario, descubre ideas de corte y llama para pedir cita en Plaça Marquès Marianao.",
  boutique: "Descubre El rincón de Raquel, la boutique de prendas hechas por Raquel en Cambrils. Añade al carrito y recoge tu pedido en Cot & Cut."
};
const regularHours = hoursSummary(business.week);

function hoursSummary(week) {
  const labels = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];
  const lines = [];
  for (let index = 0; index < labels.length; index += 1) {
    const ranges = week[(index + 1) % labels.length];
    const value = ranges.length ? ranges.map(([from, to]) => from + "–" + to).join(" y ") : "Cerrado";
    const previous = lines.at(-1);
    if (previous?.value === value) previous.last = labels[index].toLowerCase();
    else lines.push({ first: labels[index], last: "", value });
  }
  return lines;
}
const status = () => '<div class="opening" data-opening><span class="opening-state"><i></i><span data-opening-label>Horario del local</span></span><span class="opening-detail" data-opening-detail></span></div>';

function header(page, standalone) {
  const salon = standalone ? "#peluqueria" : "/";
  const boutique = standalone ? "#rincon" : "/rincon/";
  return `
    <a class="skip" href="#contenido">Saltar al contenido</a>
    <header class="site-header">
      <div class="header-inner wrap">
        <a class="brand" href="${salon}" aria-label="Cot &amp; Cut by Raquel, inicio"><b>Cot <em>&amp;</em> Cut</b><span>by Raquel</span></a>
        <nav class="switch" aria-label="Secciones de Cot &amp; Cut">
          <a data-nav="salon" href="${salon}" ${page === "salon" ? 'aria-current="page"' : ""}>Peluquería</a>
          <a data-nav="boutique" href="${boutique}" ${page === "boutique" ? 'aria-current="page"' : ""}>El rincón de Raquel</a>
        </nav>
        <div class="header-actions">
          <a class="header-phone" href="tel:${business.phone}">${business.phoneLabel}</a>
          <button type="button" class="bag" aria-label="Abrir carrito, 0 prendas" data-cart-open><span class="bag-icon" aria-hidden="true"></span><span data-cart-count>0</span></button>
        </div>
      </div>
    </header>`;
}

function contact(pickup = false) {
  return `
    <section class="contact-panel wrap" id="${pickup ? "recogida" : "contacto"}" aria-labelledby="${pickup ? "recogida-titulo" : "contacto-titulo"}">
      <div class="contact-description">
        <p class="eyebrow">${pickup ? "Recogida en tienda" : "Estamos en Cambrils"}</p>
        <h2 id="${pickup ? "recogida-titulo" : "contacto-titulo"}">${pickup ? "Recoge tus prendas" : "Ven a vernos"}</h2>
        <p>${pickup ? "Pasa por la peluquería en horario de apertura y enseña el código de tu pedido." : "Llámanos para pedir cita y cuéntanos qué corte tienes en mente."}</p>
        <address>${escapeHtml(business.street)}<br>${business.postalCode} ${business.city}, ${business.region}</address>
        <div class="contact-actions">
          <a class="button button-outline" href="tel:${business.phone}">${business.phoneLabel}</a>
        </div>
      </div>
      <section class="location-widget" aria-label="Mapa del establecimiento" data-map>
        <div class="location-stage">
          <div class="location-consent" data-map-prompt>
            <h3>Mapa de ubicación</h3>
            <p class="fine">Acepta las cookies de Google Maps para ver el mapa aquí. <a href="https://policies.google.com/privacy?hl=es" target="_blank" rel="noopener noreferrer">Privacidad de Google</a>.</p>
            <div class="location-actions">
              <button type="button" class="button button-outline" data-map-choice="accepted">Aceptar cookies</button>
              <button type="button" class="button button-outline" data-map-choice="rejected">Rechazar cookies</button>
            </div>
          </div>
          <div class="location-consent" data-map-rejected hidden>
            <h3>Mapa desactivado</h3>
            <p class="fine">Puedes activar el mapa aquí cuando lo necesites.</p>
            <button type="button" class="button button-outline" data-map-choice="prompt">Cambiar preferencia</button>
          </div>
          <div class="location-frame" data-map-frame hidden></div>
        </div>
        <button type="button" class="text-link location-revoke" data-map-choice="rejected" data-map-revoke hidden>Retirar permiso del mapa</button>
      </section>
      <div class="contact-hours">
        <h3>Horario de apertura</h3>
        ${status()}
        <dl class="hours-list">${regularHours.map(({ first, last, value }) => `<div><dt>${first}${last ? " a " + last : ""}</dt><dd>${value}</dd></div>`).join("")}</dl>
        ${Object.keys(business.exceptions).length ? '<p class="fine">El indicador de apertura tiene en cuenta los horarios especiales configurados.</p>' : ''}
      </div>
    </section>`;
}

function salon(asset) {
  return `
    <div data-view="salon" class="salon">
      <section class="salon-hero wrap" aria-labelledby="salon-title">
        <div class="salon-copy">
          <p class="eyebrow">Peluquería en Cambrils</p>
          <h1 id="salon-title">Cortes con<br>tu <em>estilo.</em></h1>
          <p class="hero-description">Un corte que te siente bien y que puedas llevar a tu manera. Cuéntale a Raquel qué tienes en mente.</p>
          <div class="hero-actions"><a class="button button-primary" href="tel:${business.phone}">Llamar para pedir cita</a><a class="text-link" href="#contacto">Horario y ubicación</a></div>
          ${status()}
        </div>
        <figure class="salon-photo">
          <img src="${asset("salon.webp")}" alt="Referencia de un corte bob castaño con movimiento" width="960" height="720" fetchpriority="high">
        </figure>
      </section>
      <section class="styles wrap" aria-labelledby="styles-title">
        <div class="section-heading">
          <h2 id="styles-title">Ideas para tu próximo corte</h2>
          <p>Imágenes de referencia</p>
        </div>
        <div class="style-grid">
          ${[
            ["corte-bob.webp", "Bob recto castaño a la altura de la mandíbula", "Bob a la mandíbula"],
            ["corte-capas.webp", "Melena castaña larga con capas alrededor del rostro", "Melena a capas"],
            ["corte-rizos.webp", "Melena media con rizos castaños definidos", "Media melena rizada"]
          ].map(([file, alt, label]) => `<figure><img src="${asset(file)}" alt="${alt}" loading="lazy" width="540" height="540"><figcaption>${label}</figcaption></figure>`).join("")}
        </div>
      </section>
      ${contact()}
    </div>`;
}

function boutique(asset) {
  return `
    <div data-view="boutique" class="boutique">
      <section class="boutique-hero wrap" aria-labelledby="boutique-title">
        <div class="boutique-copy">
          <p class="eyebrow">Boutique en Cambrils</p>
          <h1 id="boutique-title">El rincón <em>de Raquel</em></h1>
          <p>Prendas hechas por Raquel. Elige la tuya, resérvala y recógela en la peluquería.</p>
          ${status()}
        </div>
        <div class="boutique-texture" aria-hidden="true"><img src="${asset("textura-punto.webp")}" alt="" width="645" height="430"></div>
      </section>
      <section class="collection wrap" aria-labelledby="collection-title">
        <div class="section-heading">
          <h2 id="collection-title">La colección</h2>
          <a class="text-link" href="#recogida">Información de recogida</a>
        </div>
        <p class="fine stock-error" data-catalogue-error hidden></p>
        <div class="product-grid">
          ${catalogue.map(({ id, title, detail, cents, image, alt }) => `
            <article class="product">
              <figure class="product-photo"><img src="${asset(image)}" alt="${escapeHtml(alt)}" width="640" height="640"${id !== "jersey-rosa" && id !== "jersey-verde" ? ' loading="lazy"' : ""}></figure>
              <div class="product-meta"><h3>${escapeHtml(title)}</h3><span class="product-price">${cash(cents)}</span></div>
              <p class="product-detail">${escapeHtml(detail)}</p>
              <button type="button" class="button button-product" data-add="${id}" aria-label="Añadir ${escapeHtml(title)} al carrito" disabled>Añadir al carrito</button>
            </article>`).join("")}
        </div>
      </section>
      ${contact(true)}
    </div>`;
}

function cart() {
  return `
    <dialog id="carrito" class="cart" aria-labelledby="cart-heading">
      <div class="cart-header"><h2 id="cart-heading" tabindex="-1">Tu carrito</h2><button class="close" type="button" aria-label="Cerrar carrito" data-cart-close autofocus></button></div>
      <div class="cart-body">
        <p class="notice" data-demo-note hidden>Modo prueba. Usa datos ficticios. El pago es simulado.</p>
        <div data-panel="cart">
          <div data-cart-items></div>
          <div data-cart-checkout hidden>
            <div class="total"><b>Total</b><strong data-total></strong></div>
            <p class="pickup-label">Recogida en Cot &amp; Cut, ${escapeHtml(business.street)}, Cambrils.</p>
            <form data-order-form class="order-form">
              <fieldset><legend>Cómo quieres pagar</legend>
                <label class="choice"><input type="radio" name="method" value="reserve" checked> <span><b>Pagar al recoger</b><small data-reservation-duration></small></span></label>
                <label class="choice" data-pay-choice><input type="radio" name="method" value="pay"> <span><b data-pay-choice-title>Pagar online</b><small data-pay-choice-caption>Tarjeta mediante Stripe</small></span></label>
              </fieldset>
              <label>Nombre<input name="name" autocomplete="given-name" maxlength="80" required></label>
              <label>Email de contacto<input name="email" type="email" autocomplete="email" maxlength="150" required></label>
              <button class="button button-primary full" type="submit" data-submit>Reservar para recoger</button>
            </form>
          </div>
          <button type="button" class="button button-outline full" data-track-last hidden>Ver mi último pedido</button>
        </div>
        <section data-panel="order" hidden>
          <div data-order-status role="status" aria-live="polite"></div>
          <div class="order-actions">
            <button type="button" class="button button-primary full" data-mock-action="paid" hidden>Simular pago aprobado</button>
            <button type="button" class="button button-outline full" data-mock-action="failed" hidden>Simular pago rechazado</button>
            <button type="button" class="button button-outline full" data-resume-payment hidden>Continuar al pago</button>
            <button type="button" class="button button-outline full" data-refresh-order hidden>Comprobar el estado</button>
            <button type="button" class="text-link" data-cancel-order hidden></button>
            <button type="button" class="text-link" data-back-cart>Volver al carrito</button>
          </div>
        </section>
        <p data-cart-error class="form-error" role="alert" hidden></p>
      </div>
    </dialog>
    <p class="sr-only" aria-live="polite" data-announcer></p>`;
}

export function renderPage({ page, asset, standalone = false, demo = true, origin = "" }) {
  const path = page === "boutique" ? "/rincon/" : "/";
  const schema = {
    "@context": "https://schema.org",
    "@type": "HairSalon",
    "@id": origin + "/#peluqueria",
    url: origin + "/",
    name: business.name,
    telephone: business.phone,
    address: {
      "@type": "PostalAddress", streetAddress: business.street, addressLocality: business.city,
      postalCode: business.postalCode, addressRegion: business.region, addressCountry: "ES"
    },
    hasMap: business.maps,
    openingHoursSpecification: business.week.flatMap((intervals, day) => intervals.map(([opens, closes]) => ({
      "@type": "OpeningHoursSpecification",
      dayOfWeek: "https://schema.org/" + ["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"][day],
      opens, closes
    })))
  };
  const config = JSON.stringify({ business, catalogue, reservationHours, titles }).replaceAll("<", "\\u003c");
  const mainContent = standalone ? salon(asset) + boutique(asset).replace('data-view="boutique"', 'data-view="boutique" hidden')
    : page === "salon" ? salon(asset) : boutique(asset);
  return `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${titles[page]}</title>
  <meta name="description" content="${descriptions[page]}">
  ${demo ? '<meta name="robots" content="noindex, nofollow">' : '<link rel="canonical" href="' + escapeHtml(origin + path) + '">' }
  ${!demo && page === "salon" ? '<script type="application/ld+json">' + JSON.stringify(schema).replaceAll("<", "\\u003c") + '</script>' : ""}
  <!-- COT_STYLES -->
</head>
<body data-page="${page}" ${standalone ? "data-standalone" : ""}>
  ${header(page, standalone)}
  <main id="contenido" tabindex="-1">${mainContent}</main>
  <footer class="footer wrap">
    <small>Cot &amp; Cut by Raquel · Cambrils</small>
    ${demo ? "<small>Demo privada · Imágenes y prendas de muestra</small>" : ""}
  </footer>
  ${cart()}
  <script id="shop-config" type="application/json">${config}</script>
  <!-- COT_SCRIPT -->
</body>
</html>`;
}
