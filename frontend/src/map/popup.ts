import type { Checkpoint } from "../api/types";
import { formatEta } from "../lib/format";
import { levelInfo } from "../lib/risk";

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function row(label: string, value: string): HTMLElement {
  const wrapper = element("div", "popup__row");
  wrapper.append(element("dt", undefined, label), element("dd", "figures", value));
  return wrapper;
}

/** Popup content for a checkpoint. Built with textContent only, so no API text becomes HTML. */
export function buildCheckpointPopup(checkpoint: Checkpoint, routeLabel: string): HTMLElement {
  const info = levelInfo(checkpoint.level);
  const root = element("div", "popup");

  const title = element("p", "popup__level");
  const swatch = element("span", "popup__swatch");
  swatch.style.background = info.colour;
  title.append(swatch, document.createTextNode(info.name));

  root.append(
    title,
    element("p", "popup__where", `Route ${routeLabel}, mile ${Math.round(checkpoint.mile)}`),
    element("p", "popup__when", `Expected here ${formatEta(checkpoint.eta)}`),
  );

  if (checkpoint.wind_mph === null || checkpoint.rain_in_hr === null || checkpoint.snow_in_hr === null) {
    root.append(element("p", "popup__note", "Weather is not available for this time."));
    return root;
  }

  const list = element("dl", "popup__list");
  const gusts = checkpoint.gust_mph === null ? "" : `, gusts ${Math.round(checkpoint.gust_mph)}`;
  list.append(
    row("Wind", `${Math.round(checkpoint.wind_mph)} mph${gusts}`),
    row("Rain", `${checkpoint.rain_in_hr.toFixed(2)} in/hr`),
    row("Snow", `${checkpoint.snow_in_hr.toFixed(2)} in/hr`),
  );
  root.append(list);

  if (checkpoint.reasons.length > 0) {
    const reasons = element("ul", "popup__reasons");
    for (const reason of checkpoint.reasons) reasons.append(element("li", undefined, reason));
    root.append(reasons);
  }
  return root;
}
