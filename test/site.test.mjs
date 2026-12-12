import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { openingAt } from "../assets/hours.mjs";

const root = new URL("../", import.meta.url);
const html = await readFile(new URL("index.html", root), "utf8");
const { business } = JSON.parse(/id="shop-config"[^>]*>([^<]+)<\/script>/.exec(html)[1]);

test("el catálogo usa anclas, consulta telefónica y un mapa sujeto a consentimiento", async () => {
  for (const section of ["peluqueria", "rincon", "contacto"]) {
    assert.ok(html.includes('href="#' + section + '"'));
    assert.ok(html.includes('id="' + section + '"'));
  }
  assert.ok(html.includes('href="tel:' + business.phone + '"'));
  assert.ok(html.includes('data-map-choice="accepted"'));
  assert.doesNotMatch(html, /data-order-form|data-cart-open|<iframe\b/);
  const localAssets = [...html.matchAll(/(?:src|href)="(assets\/[^"]+)"/g)];
  assert.ok(localAssets.length >= 3);
  for (const [, path] of localAssets) assert.ok((await stat(new URL(path, root))).isFile());
});

test("el horario incluye próxima apertura en la zona del salón", () => {
  assert.equal(openingAt(new Date("2026-12-09T08:30:00Z"), business).open, true);
  assert.deepEqual(openingAt(new Date("2026-12-12T15:00:00Z"), business), {
    open: false, detail: "Abre lunes a las 09:30"
  });
});

test("la demo portátil lleva las imágenes y un script válido sin imports externos", async () => {
  execFileSync(process.execPath, [fileURLToPath(new URL("scripts/build-demo.mjs", root))]);
  const demo = await readFile(new URL("demos/compact.html", root), "utf8");
  assert.doesNotMatch(demo, /(?:src|href)="assets\//);
  assert.match(demo, /src="data:image\/webp;base64,/);
  const script = /<script type="module">([\s\S]*?)<\/script>/.exec(demo)[1];
  assert.doesNotMatch(script, /^import\s/m);
  execFileSync(process.execPath, ["--input-type=module", "--check"], { input: script });
});
