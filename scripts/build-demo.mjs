import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";

const root = new URL("../", import.meta.url);
const assets = new URL("assets/", root);
const target = new URL("demos/", root);
const html = await readFile(new URL("index.html", root), "utf8");
const styles = await readFile(new URL("styles.css", assets), "utf8");
const sources = await Promise.all(["hours.mjs", "site.mjs", "compact.mjs"].map((file) =>
  readFile(new URL(file, assets), "utf8")
));
const browserCode = sources.join("\n")
  .replace(/^import [^\n]*\n/gm, "")
  .replace(/^export (?=(const|function)\b)/gm, "");

const filenames = (await readdir(assets)).filter((file) => file.endsWith(".webp"));
const images = new Map(await Promise.all(filenames.map(async (file) => [
  file, "data:image/webp;base64," + (await readFile(new URL(file, assets))).toString("base64")
])));

const styleTag = '<link rel="stylesheet" href="assets/styles.css">';
const scriptTag = '<script type="module" src="assets/compact.mjs"></script>';
if (!html.includes(styleTag) || !html.includes(scriptTag)) {
  throw new Error("Conserva las referencias al CSS y al módulo Compact en index.html.");
}

const demo = html
  .replace(styleTag, () => "<style>\n" + styles + "</style>")
  .replace(scriptTag, () => '<script type="module">\n' + browserCode + "</script>")
  .replace(/src="assets\/([^"]+\.webp)"/g, (_, file) => {
    const uri = images.get(file);
    if (!uri) throw new Error("Falta la imagen " + file);
    return 'src="' + uri + '"';
  });

await mkdir(target, { recursive: true });
await writeFile(new URL("compact.html", target), demo);
