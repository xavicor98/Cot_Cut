# Top · Reservas y recogida

La [comparativa de la raíz](../README.md) explica cómo generar las dos demos portátiles. Para probar Top con inventario y pedidos compartidos entre sesiones locales, abre un servidor de pruebas desde la raíz del repositorio:

```sh
npm --prefix top run dev
```

- Peluquería Top en [localhost:3000](http://localhost:3000/).
- Boutique Top en [localhost:3000/rincon/](http://localhost:3000/rincon/).
- La versión Compact en [localhost:3000/compact/](http://localhost:3000/compact/).

Usa datos ficticios. El modo predeterminado escucha en la propia máquina y guarda las reservas en `top/data/demo.sqlite`. Para probar el panel de recogidas en `/gestion/`, copia `top/.env.example` a `top/.env` y configura `ORDER_ADMIN_TOKEN`. Entra con el usuario `raquel` y esa contraseña.

## Configuración

- `src/config.mjs` reúne las prendas, existencias, precios en céntimos, horario, excepciones por fecha y dirección. Revisa los datos equivalentes de `../index.html` cuando actualices ambas demos.
- La reserva dura 48 horas y descuenta la prenda de las existencias. En el panel, registra «Cobrado y recogido» una vez recibido el pago en tienda.
- El modo `reservation` está previsto para cobrar al recoger. Para publicar, requiere un origen HTTPS, una contraseña de gestión y almacenamiento persistente con copias de seguridad.

## Pasarela de pago opcional

El servidor calcula el importe y crea la sesión con una clave de idempotencia por pedido. Para dar un pago por confirmado, comprueba el importe, la moneda y el estado de la sesión a partir de Stripe. La vuelta de la pasarela consulta el estado del pedido.

Para una prueba integrada, usa `SHOP_MODE=stripe-test` con credenciales autorizadas de prueba, `PUBLIC_ORIGIN`, `STRIPE_SECRET_KEY` y `STRIPE_WEBHOOK_SECRET`. El webhook `POST /api/stripe/webhook` recibe `checkout.session.completed` y `checkout.session.expired`.

La activación real queda pendiente de la aprobación de Raquel y de una prueba de principio a fin en Stripe. Mantén las claves y los datos de pedidos fuera del repositorio.

## Comprobaciones

```sh
npm ci
npm run check
npm run typecheck
npm test
npm run build
```

Ejecuta estos comandos dentro de `top/`. Las pruebas de pago usan una pasarela simulada local.
