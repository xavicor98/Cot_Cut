export const business = {
  name: "Cot & Cut by Raquel",
  street: "Plaça Marquès Marianao",
  city: "Cambrils",
  postalCode: "43850",
  region: "Tarragona",
  phone: "+34646940223",
  phoneLabel: "646 94 02 23",
  maps: "https://www.google.com/maps/search/?api=1&query=Cot%20%26%20Cut%20by%20Raquel%2C%20Cambrils&query_place_id=ChIJ2aJXP9ZEoRIRpIYal8a5MYU",
  mapEmbed: "https://www.google.com/maps?" + new URLSearchParams({
    q: "Cot & Cut by Raquel, Plaça Marquès Marianao, 43850 Cambrils",
    z: "17", hl: "es", output: "embed"
  }).toString(),
  timeZone: "Europe/Madrid",
  // Weekdays use Sunday = 0. Date overrides replace the regular schedule.
  week: [
    [], [["09:30", "16:00"]], [["09:30", "16:00"]], [["09:30", "16:00"]],
    [["09:30", "16:00"]], [["09:30", "16:00"]], [["09:30", "16:00"]]
  ],
  exceptions: {}
};

export const catalogue = [
  { id: "jersey-rosa", title: "Jersey rosa pastel", detail: "Punto · Rosa pastel", cents: 4000, stock: 1, image: "jersey-rosa.webp", alt: "Jersey rosa pastel de punto con cuello redondo" },
  { id: "jersey-verde", title: "Jersey verde oscuro", detail: "Punto · Verde bosque", cents: 4000, stock: 1, image: "jersey-verde.webp", alt: "Jersey de punto verde oscuro con cuello redondo" },
  { id: "vaquero-estrella", title: "Vaquero con estrella", detail: "Denim · Lentejuelas", cents: 3500, stock: 1, image: "vaquero-estrella.webp", alt: "Vaquero azul con una estrella de lentejuelas centrada en la rodilla izquierda y orientada hacia el exterior" },
  { id: "camiseta-rostro", title: "Camiseta Rostro", detail: "Crudo · Pinceladas negras", cents: 2500, stock: 1, image: "camiseta-rostro.webp", alt: "Camiseta básica color crudo con un rostro pintado a pinceladas negras" }
];

export const reservationHours = 48;
