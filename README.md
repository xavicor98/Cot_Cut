# Cot & Cut by Raquel

Dos demos de la peluquería y El rincón de Raquel en Cambrils. Las dos muestran la misma galería, cuatro prendas de ejemplo, el horario en tiempo real y un mapa de Google Maps que se activa al aceptar las cookies.

| | Compact | Top |
| --- | --- | --- |
| Navegación | Una página con acceso al catálogo y a la ubicación | Dos páginas con selector de peluquería y boutique |
| Disponibilidad | La clienta llama y Raquel confirma si queda la prenda | La boutique comprueba existencias y permite añadir al carrito |
| Recogida | Raquel acuerda la recogida por teléfono | La clienta reserva 48 horas, recibe un código y paga al recoger |
| Gestión | Raquel atiende las consultas | Con el servidor, hay un panel de pedidos y recogidas |
| Pago online | El pago se acuerda con el salón | La demo simula el pago. La pasarela real requiere activación |

## Comparar en el navegador

Con Node.js 24 o superior, ejecuta desde la raíz:

```sh
npm run build:demos
```

Abre `demos/compact.html` y `demos/top.html` en pestañas separadas. Los archivos llevan imágenes, estilos y JavaScript. Google Maps requiere conexión.

1. En Compact, entra en El rincón de Raquel y enseña el botón «Consultar disponibilidad».
2. En Top, añade el mismo jersey al carrito y prueba «Pagar al recoger» con datos ficticios. La demo simula una reserva de 48 horas.
3. Si quieres mostrar el pago online, añade otra prenda y elige «Simular pago online». Puedes mostrar un pago aprobado o rechazado, sin introducir una tarjeta.

Las reservas, pagos y existencias del HTML de Top se simulan en el navegador. Una ventana privada permite repetir la presentación con un carrito nuevo.

## Código y pruebas

- `index.html` y `assets/` contienen Compact. Las imágenes y los módulos de horario y consentimiento también se usan en Top.
- `top/` contiene las dos páginas de Top, la gestión de reservas y el servidor de pruebas. La configuración de Top y las instrucciones para probar el servidor están en su [README](top/README.md).

```sh
npm test
```

Antes de publicar, valida con Raquel las fotos, prendas, precios, horario, datos de contacto y canal de consulta. Quedan por revisar los textos en castellano y catalán, los avisos de privacidad y cookies y la ubicación del mapa. Acordad el dominio y el mantenimiento antes de dar acceso público a la web.
