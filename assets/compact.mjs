import { one, browserStorage, registerSiteInteractions } from "./site.mjs";

const { business } = JSON.parse(one("#shop-config").textContent);
const storage = browserStorage("cot-cut-v1-compact-");
const renderMaps = registerSiteInteractions(business, storage);
renderMaps();
