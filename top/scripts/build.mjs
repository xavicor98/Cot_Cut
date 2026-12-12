import { cp, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { renderPage } from "../src/views.mjs";

const project = new URL("../", import.meta.url);
const compact = new URL("../", project);
const dist = new URL("dist/", project);
const compactDist = new URL("compact/", dist);
const assetDir = new URL("assets/", compact);
const topAssets = new URL("assets/", dist);
const src = new URL("src/", project);
const stylesheet = new URL("styles.css", src);
const imageFiles = (await readdir(assetDir)).filter((file) => file.endsWith(".webp"));
const clientModules = [
  ["hours.mjs", assetDir],
  ["site.mjs", assetDir],
  ["storefront.mjs", src]
];

await Promise.all([
  mkdir(new URL("rincon/", dist), { recursive: true }),
  mkdir(topAssets, { recursive: true }),
  cp(assetDir, new URL("assets/", compactDist), { recursive: true })
]);

function externalPage(page) {
  return renderPage({ page, asset: (file) => "/assets/" + file })
    .replace("<!-- COT_STYLES -->", '<link rel="stylesheet" href="/assets/styles.css">')
    .replace("<!-- COT_SCRIPT -->", '<script type="module" src="/assets/storefront.mjs"></script>');
}

await Promise.all([
  ...imageFiles.map((file) => cp(new URL(file, assetDir), new URL(file, topAssets))),
  ...clientModules.map(([file, folder]) => cp(new URL(file, folder), new URL(file, topAssets))),
  cp(stylesheet, new URL("styles.css", topAssets)),
  cp(new URL("index.html", compact), new URL("index.html", compactDist)),
  writeFile(new URL("index.html", dist), externalPage("salon")),
  writeFile(new URL("rincon/index.html", dist), externalPage("boutique"))
]);

const previewTarget = process.argv[2];
if (previewTarget) {
  const images = new Map(await Promise.all(imageFiles.map(async (file) => [
    file, "data:image/webp;base64," + (await readFile(new URL(file, assetDir))).toString("base64")
  ])));
  const styles = await readFile(stylesheet, "utf8");
  const source = await Promise.all(clientModules.map(([file, folder]) => readFile(new URL(file, folder), "utf8")));
  const inline = source.join("\n").replace(/^import [^\n]*\n/gm, "").replace(/^export (?=(const|function)\b)/gm, "");
  const html = renderPage({ page: "salon", asset: (file) => {
    const image = images.get(file);
    if (!image) throw new Error("Falta la imagen " + file);
    return image;
  }, standalone: true })
    .replace("<!-- COT_STYLES -->", () => "<style>\n" + styles + "</style>")
    .replace("<!-- COT_SCRIPT -->", () => '<script type="module">\n' + inline + "</script>");
  if (previewTarget === "--demos") {
    const demos = new URL("demos/", compact);
    await mkdir(demos, { recursive: true });
    await writeFile(new URL("top.html", demos), html);
  } else {
    await writeFile(previewTarget, html);
  }
}
