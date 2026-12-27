/** Creates an element. Text is never parsed as HTML: it comes from the clipboard. */
export function el(tag: string, className = "", text = ""): HTMLElement {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}
