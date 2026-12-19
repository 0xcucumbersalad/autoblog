// Minimal DOM, just enough for the embed widget. No innerHTML support on purpose:
// if the widget ever tried to use it, tests would see the raw string, not elements.
export class FakeNode {
  tagName: string;
  attrs = new Map<string, string>();
  children: FakeNode[] = [];
  parentNode: FakeNode | null = null;
  shadowRoot: FakeNode | null = null;
  text: string | null = null;
  constructor(tag: string) {
    this.tagName = tag.toUpperCase();
  }
  get firstChild() {
    return this.children[0] ?? null;
  }
  setAttribute(k: string, v: unknown) {
    this.attrs.set(k, String(v));
  }
  getAttribute(k: string) {
    return this.attrs.has(k) ? this.attrs.get(k)! : null;
  }
  removeAttribute(k: string) {
    this.attrs.delete(k);
  }
  appendChild(c: FakeNode) {
    if (c.parentNode) c.parentNode.removeChild(c);
    c.parentNode = this;
    this.text = null;
    this.children.push(c);
    return c;
  }
  removeChild(c: FakeNode) {
    const i = this.children.indexOf(c);
    if (i < 0) throw new Error("not a child");
    this.children.splice(i, 1);
    c.parentNode = null;
    return c;
  }
  get textContent(): string {
    return this.text ?? this.children.map((c) => c.textContent).join("");
  }
  set textContent(v: string) {
    for (const c of this.children) c.parentNode = null;
    this.children = [];
    this.text = String(v);
  }
  attachShadow(_: { mode: string }) {
    if (this.shadowRoot) throw new Error("already has shadow");
    this.shadowRoot = new FakeNode("#shadow-root");
    return this.shadowRoot;
  }
  descendants(): FakeNode[] {
    return this.children.flatMap((c) => [c, ...c.descendants()]);
  }
  querySelectorAll(sel: string) {
    const m = /^\[([\w-]+)\]$/.exec(sel);
    if (m) return this.descendants().filter((n) => n.attrs.has(m[1]));
    const tag = sel.toUpperCase();
    return this.descendants().filter((n) => n.tagName === tag);
  }
  querySelector(sel: string) {
    return this.querySelectorAll(sel)[0] ?? null;
  }
}

export class FakeDocument extends FakeNode {
  readyState: string;
  listeners: Record<string, Array<() => void>> = {};
  body = new FakeNode("body");
  constructor(readyState = "complete") {
    super("#document");
    this.readyState = readyState;
    this.appendChild(this.body);
  }
  createElement(tag: string) {
    return new FakeNode(tag);
  }
  addEventListener(type: string, fn: () => void) {
    (this.listeners[type] ??= []).push(fn);
  }
  fire(type: string) {
    for (const fn of this.listeners[type] ?? []) fn();
  }
}
