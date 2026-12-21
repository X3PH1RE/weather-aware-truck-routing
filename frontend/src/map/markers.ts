/** DOM elements for the map's origin/destination pins and the A/B/C route chips. */
export function pin(className: string): HTMLElement {
  const node = document.createElement("div");
  node.className = className;
  return node;
}

export function chip(selected: boolean, label: string): HTMLButtonElement {
  const node = document.createElement("button");
  node.type = "button";
  node.className = selected ? "chip is-selected" : "chip";
  node.textContent = label;
  node.setAttribute("aria-label", `Select route ${label}`);
  return node;
}
