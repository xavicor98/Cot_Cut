# Cot & Cut by Raquel · Compact

Demo de una página para la peluquería y El rincón de Raquel en Cambrils. Incluye galería, catálogo con precios de muestra, consulta por teléfono, horario dinámico y mapa de Google Maps que se activa dentro del recuadro al aceptar las cookies.

## Abrir la demo sin servidor

Necesitas Node.js 24 o superior. Desde la carpeta del repositorio:

```sh
npm run build:demos
```

Abre `demos/compact.html` en el navegador. El archivo incluye imágenes, estilos y JavaScript. El mapa requiere conexión.

## Editar la página

`index.html` reúne el contenido, los precios de muestra, los enlaces de consulta y la configuración del horario y el mapa. Las imágenes, estilos y scripts están en `assets/`. Después de editar, genera otra vez la demo portátil con el mismo comando.

```sh
npm test
```

## Antes de publicar

- Validar con Raquel las fotos, prendas, precios, horario y datos de contacto.
- Acordar cómo se consultará la disponibilidad. La demo enlaza al teléfono del salón.
- Revisar los textos en castellano y catalán, los avisos de privacidad y cookies y la ubicación del mapa.
- Confirmar dominio, alojamiento y permiso de publicación. La página lleva `noindex` mientras se usa como demo.
