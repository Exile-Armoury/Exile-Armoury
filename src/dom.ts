/** Creates an element. Text is never parsed as HTML: it comes from the clipboard. */
export function el(tag: string, className = "", text = ""): HTMLElement {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

/** Makes something a heading for screen readers, which can go from one to the next. It looks the same. */
export function asHeading(node: HTMLElement, level: number) {
  node.setAttribute("role", "heading");
  node.ariaLevel = String(level);
  return node;
}
