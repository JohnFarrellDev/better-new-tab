/** Small helpers that change the page only where it differs, so redrawing is cheap and focus stays put. */

export function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

export function setText(node: Node, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}

export function setAttribute(element: Element, name: string, value: string): void {
  if (element.getAttribute(name) !== value) element.setAttribute(name, value);
}

export function show(element: HTMLElement, visible: boolean): void {
  if (element.hidden === visible) element.hidden = !visible;
}

/** Fill an element with text, or hide it when there is none. */
export function showText(element: HTMLElement, text: string | null): void {
  if (text !== null) setText(element, text);
  show(element, text !== null);
}

export function cloneTemplate<T extends HTMLElement>(id: string): T {
  return byId<HTMLTemplateElement>(id).content.firstElementChild!.cloneNode(true) as T;
}

/** Make `parent` hold one element per item, reusing the element an item had before. Its key is in `data-key`. */
export function drawList<T, E extends HTMLElement>(
  parent: HTMLElement,
  items: readonly T[],
  keyOf: (item: T) => string,
  create: () => E,
  update: (element: E, item: T) => void,
): void {
  const old = new Map<string, E>();
  for (const child of parent.children) old.set((child as E).dataset.key!, child as E);
  const wanted = items.map((item) => {
    const key = keyOf(item);
    let element = old.get(key);
    if (element) old.delete(key);
    else {
      element = create();
      element.dataset.key = key;
    }
    update(element, item);
    return element;
  });
  // Remove first: then a list that only lost items has nothing to move, and moving loses focus.
  for (const element of old.values()) element.remove();
  wanted.forEach((element, i) => {
    if (parent.children[i] !== element) parent.insertBefore(element, parent.children[i] ?? null);
  });
}
