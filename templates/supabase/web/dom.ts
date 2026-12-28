/** An element with attributes and children. Text goes in as text, never as markup. */
export function el<Tag extends keyof HTMLElementTagNameMap>(tag: Tag, attributes: Record<string, string> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[Tag] {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  element.append(...children);
  return element;
}

export const field = (label: string, attributes: Record<string, string>) => el("label", {}, label, el("input", attributes));

/** Shows a page of this template's own, in place of the inspector. */
export function door(title: string, ...children: Node[]): void {
  document.getElementById("root")!.replaceChildren(el("main", { class: children.length > 3 ? "door wide" : "door" }, el("h1", {}, title), ...children));
}
