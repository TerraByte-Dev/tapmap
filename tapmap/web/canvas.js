import { bounds, connector, indexRoutes, layout, routeTo } from "./layout.js";
import { icon, svg } from "./icons.js";

const $ = (id) => document.getElementById(id);
const clamp = (n, low, high) => Math.max(low, Math.min(high, n));
const rect = ({ x, y, w, h }) => [x, y, w, h].join(" ");
function label(tag, text, cls) {
  const el = document.createElement(tag);
  el.textContent = text;
  if (cls) el.className = cls;
  return el;
}

export class Canvas {
  constructor(pick, photo, notify) {
    this.pick = pick;
    this.photo = photo;
    this.notify = notify;
    this.canvas = $("canvas");
    this.cards = new Map();
    this.scale = 1;
    this.offsets = {};
    this.autoFit = true;
    this.bindControls();
    this.bindGestures();
    new ResizeObserver(() => {
      if (!this.map || !this.canvas.clientWidth) return;
      if (this.autoFit) this.fit();
      else this.paint();
    }).observe(this.canvas);
  }

  render(map, name, selected, plan) {
    const storage = "tapmap:layout:1:" + name + ":" + map.start;
    const fresh = storage !== this.storage;
    if (fresh) {
      this.storage = storage;
      this.autoFit = true;
      this.offsets = {};
      try {
        this.offsets = JSON.parse(localStorage.getItem(storage)) || {};
      } catch {
        /* Layout is optional when storage is blocked. */
      }
      this.cards.clear();
      $("nodes").replaceChildren();
    }
    this.map = map;
    this.selected = selected;
    const { outgoing, parent } = indexRoutes(map);
    const target = plan ? plan.end : selected;
    const route = plan ? plan.steps : routeTo(parent, target);
    this.parent = parent;
    this.plan = plan;
    const active = new Set([map.start, ...route.map((e) => e.to)]);
    const topology = name + ":" + Object.keys(map.screens).join(",");
    if (this.topology !== topology || fresh) {
      this.topology = topology;
      this.auto = layout(map);
      this.place();
    }
    const screens = Object.values(map.screens);
    screens.forEach((s, i) => {
      const start = s.key === map.start;
      const reached = parent.has(s.key);
      let node = this.cards.get(s.key);
      if (!node) {
        node = label("button", "", "node" + (start ? " launch" : ""));
        node.dataset.key = s.key;
        const img = document.createElement("img");
        img.alt = "";
        img.loading = "lazy";
        img.decoding = "async";
        img.src = this.photo(s.key, !start);
        const preview = label("span", "", "thumb");
        preview.append(img);
        const info = label("span", "", "nodeInfo");
        const tag = label(
          "small",
          start ? "Launch" : "Screen " + String(i + 1).padStart(2, "0"),
        );
        if (start) tag.prepend(icon("start"));
        info.append(tag, label("strong", ""), label("span", "", "meta"));
        node.append(preview, info);
        node.onclick = (e) => {
          if (e.detail && this.suppressClick) return;
          this.pick(s.key);
        };
        node.onpointerenter = () => this.hover(s.key);
        node.onpointerleave = () => this.hover(null);
        node.addEventListener("focus", () => {
          if (node.matches(":focus-visible")) this.reveal(s.key);
        });
        this.cards.set(s.key, node);
        $("nodes").append(node);
      }
      node.classList.toggle("selected", target === s.key);
      node.classList.toggle("excluded", !reached);
      node.classList.toggle("faded", !!plan && !active.has(s.key));
      const count = outgoing.get(s.key).filter((e) => e.enabled).length;
      node.classList.toggle("out", outgoing.get(s.key).length > 0);
      node.classList.toggle(
        "in",
        !start || map.edges.some((e) => e.to === s.key),
      );
      node.setAttribute("aria-pressed", String(target === s.key));
      node.querySelector("strong").textContent = s.title || "Untitled";
      node.title = s.title;
      const meta = node.querySelector(".meta");
      const type = !reached ? "off" : count ? "branch" : "flag";
      const text = !reached
        ? "Excluded"
        : count
          ? count + (count === 1 ? " route" : " routes")
          : "Destination";
      if (text !== meta.textContent) meta.replaceChildren(icon(type), text);
      this.position(s.key);
    });
    this.lines = map.edges.map((edge) => {
      const on = edge.enabled && parent.has(edge.from);
      const highlighted =
        on &&
        route.some(
          (step) =>
            step.from === edge.from &&
            step.to === edge.to &&
            step.name === edge.name,
        );
      const path = svg("path", {
        class: highlighted ? "traced" : !on ? "disabled" : plan ? "dim" : "",
      });
      const title = svg("title");
      title.textContent = edge.name;
      path.append(title);
      return { edge, path };
    });
    $("links").replaceChildren(...this.lines.map((l) => l.path));
    this.connect();
    this.overview(target);
    if (this.autoFit) this.fit();
    else this.paint();
    $("package").textContent = map.package;
    $("stats").textContent = [
      screens.length + (screens.length === 1 ? " screen" : " screens"),
      map.edges.length + (map.edges.length === 1 ? " route" : " routes"),
      parent.size + " reachable",
    ].join("   ·   ");
  }

  hover(key) {
    if (this.plan) return;
    const edges = new Set(routeTo(this.parent, key));
    for (const { edge, path } of this.lines)
      path.classList.toggle("hovered", edges.has(edge));
  }
  place() {
    this.positions = new Map();
    for (const [key, p] of this.auto) {
      const q = this.offsets[key];
      this.positions.set(
        key,
        Number.isFinite(q?.x) && Number.isFinite(q?.y)
          ? { ...p, x: q.x, y: q.y }
          : { ...p },
      );
    }
  }
  position(key) {
    const p = this.positions.get(key);
    Object.assign(this.cards.get(key).style, {
      transform: `translate(${p.x}px,${p.y}px)`,
      width: p.w + "px",
      height: p.h + "px",
    });
  }
  connect(key) {
    for (const { edge, path } of this.lines) {
      if (!key || edge.from === key || edge.to === key)
        path.setAttribute(
          "d",
          connector(this.positions.get(edge.from), this.positions.get(edge.to)),
        );
    }
  }
  save() {
    try {
      localStorage.setItem(this.storage, JSON.stringify(this.offsets));
    } catch {
      this.notify(
        "Your browser couldn't save this layout. Map edits still work.",
      );
    }
  }
  fit(keys) {
    const b = bounds(
      keys ? keys.map((k) => this.positions.get(k)) : this.positions.values(),
    );
    const { clientWidth: w, clientHeight: h } = this.canvas;
    if (!w || !h) return;
    this.autoFit = !keys;
    const horizontal = w < 600 ? 30 : 102;
    const vertical = w < 600 ? 138 : 118;
    this.minimum = Math.max(
      0.00001,
      Math.min(
        0.1,
        (w - horizontal) / this.extent.w,
        (h - vertical) / this.extent.h,
      ),
    );
    this.scale = clamp(
      Math.min((w - horizontal) / b.w, (h - vertical) / b.h),
      this.minimum,
      1.25,
    );
    // A fit must clear floating tools, including on small laptop displays.
    const rects = keys
      ? keys.map((k) => this.positions.get(k))
      : Array.from(this.positions.values());
    const overlays = ["identity", "actions", "tools", "mini"]
      .map($)
      .filter((e) => e.clientWidth)
      .map((e) => ({
        x: e.offsetLeft - 12,
        y: e.offsetTop - 12,
        right: e.offsetLeft + e.offsetWidth + 12,
        bottom: e.offsetTop + e.offsetHeight + 12,
      }));
    const overlaps = (p) => {
      const x = w / 2 + (p.x - b.x - b.w / 2) * this.scale,
        y = h / 2 + (p.y - b.y - b.h / 2) * this.scale;
      return overlays.some(
        (r) =>
          x < r.right &&
          x + p.w * this.scale > r.x &&
          y < r.bottom &&
          y + p.h * this.scale > r.y,
      );
    };
    while (this.scale > this.minimum && rects.some(overlaps))
      this.scale *= 0.97;
    this.center(b.x + b.w / 2, b.y + b.h / 2);
  }
  center(x, y) {
    this.x = this.canvas.clientWidth / 2 - x * this.scale;
    this.y = this.canvas.clientHeight / 2 - y * this.scale;
    this.paint();
  }
  reveal(key, focus = false) {
    const p = this.positions.get(key);
    const left = p.x * this.scale + this.x,
      top = p.y * this.scale + this.y;
    if (
      focus ||
      this.scale < 0.6 ||
      left < 0 ||
      top < 48 ||
      left + p.w * this.scale > this.canvas.clientWidth ||
      top + p.h * this.scale > this.canvas.clientHeight - 56
    ) {
      this.autoFit = false;
      this.scale = Math.max(
        this.scale,
        Math.min(
          1,
          (this.canvas.clientWidth - 36) / p.w,
          (this.canvas.clientHeight - 110) / p.h,
        ),
      );
      this.center(p.x + p.w / 2, p.y + p.h / 2);
    }
  }
  zoom(by, x = this.canvas.clientWidth / 2, y = this.canvas.clientHeight / 2) {
    this.autoFit = false;
    const next = clamp(this.scale * by, this.minimum, 3);
    this.x = x - ((x - this.x) * next) / this.scale;
    this.y = y - ((y - this.y) * next) / this.scale;
    this.scale = next;
    this.paint();
  }
  paint() {
    $("graph").style.transform =
      `translate(${this.x}px,${this.y}px) scale(${this.scale})`;
    $("percent").textContent =
      (this.scale < 0.01 ? "<1" : Math.round(this.scale * 100)) + "%";
    let spacing = 24 * this.scale;
    while (spacing < 14) spacing *= 2;
    while (spacing > 33) spacing /= 2;
    this.canvas.style.backgroundSize = spacing + "px " + spacing + "px";
    this.canvas.style.backgroundPosition = this.x + "px " + this.y + "px";
    const windowRect = {
      x: -this.x / this.scale,
      y: -this.y / this.scale,
      w: this.canvas.clientWidth / this.scale,
      h: this.canvas.clientHeight / this.scale,
    };
    for (const [i, k] of ["x", "y", "width", "height"].entries())
      this.viewport.setAttribute(k, Object.values(windowRect)[i]);
  }
  overview(target) {
    const b = (this.extent = bounds(this.positions.values()));
    const padding = Math.max(b.w, b.h) * 0.12;
    const mini = $("mini");
    mini.setAttribute(
      "viewBox",
      rect({
        x: b.x - padding,
        y: b.y - padding,
        w: b.w + 2 * padding,
        h: b.h + 2 * padding,
      }),
    );
    this.viewport = svg("rect", { class: "viewport", rx: 15 });
    mini.replaceChildren(
      ...Array.from(this.positions, ([key, p]) =>
        svg("rect", {
          x: p.x,
          y: p.y,
          width: p.w,
          height: p.h,
          rx: 18,
          class: key === target ? "selected" : "",
        }),
      ),
      this.viewport,
    );
  }

  bindControls() {
    $("fit").onclick = () => this.fit();
    $("plus").onclick = () => this.zoom(1.25);
    $("minus").onclick = () => this.zoom(0.8);
    $("percent").onclick = () => this.zoom(1 / this.scale);
    $("arrange").onclick = () => {
      this.offsets = {};
      this.auto = layout(this.map);
      this.place();
      for (const key of this.cards.keys()) this.position(key);
      this.save();
      this.connect();
      this.overview(this.selected);
      this.fit();
    };
    $("togglePanel").onclick = () => {
      $("inspector").hidden = !$("inspector").hidden;
      $("togglePanel").setAttribute(
        "aria-expanded",
        String(!$("inspector").hidden),
      );
    };
    $("overview").onclick = () => {
      $("mini").style.display =
        $("overview").getAttribute("aria-pressed") === "true"
          ? "none"
          : "block";
      $("overview").setAttribute(
        "aria-pressed",
        String($("mini").style.display === "block"),
      );
    };
    const mode = (hand) => {
      this.hand = hand;
      $("hand").setAttribute("aria-pressed", String(hand));
      $("pointer").setAttribute("aria-pressed", String(!hand));
      this.canvas.classList.toggle("hand", hand);
    };
    $("hand").onclick = () => mode(true);
    $("pointer").onclick = () => mode(false);
    $("find").onclick = () => {
      $("query").value = "";
      this.search();
      $("search").showModal();
    };
    $("closeSearch").onclick = () => $("search").close();
    $("query").oninput = () => this.search();
    $("query").onkeydown = (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        $("matches").querySelector("button")?.click();
      }
      if (e.key === "ArrowDown") {
        e.preventDefault();
        $("matches").querySelector("button")?.focus();
      }
    };
    $("matches").onkeydown = (e) => {
      if (e.key === "ArrowDown") e.target.nextElementSibling?.focus();
      if (e.key === "ArrowUp")
        (e.target.previousElementSibling || $("query")).focus();
    };
    window.addEventListener("keydown", (e) => {
      if (
        !this.map ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        document.querySelector("dialog[open]") ||
        e.target.closest("input,textarea,select,[contenteditable]")
      )
        return;
      const key = e.key.toLowerCase();
      if (key === " " && !e.target.closest("button,a,summary")) {
        e.preventDefault();
        this.space = true;
        this.canvas.classList.add("hand");
      }
      const id = {
        f: "fit",
        h: "hand",
        v: "pointer",
        "/": "find",
        "+": "plus",
        "=": "plus",
        "-": "minus",
        0: "percent",
      }[key];
      if (id && typeof id === "string") {
        e.preventDefault();
        $(id).click();
      }
    });
    const release = () => {
      this.space = false;
      this.canvas.classList.toggle("hand", !!this.hand);
    };
    window.addEventListener("keyup", (e) => {
      if (e.key === " ") release();
    });
    window.addEventListener("blur", release);
  }
  search() {
    const q = $("query").value.trim().toLocaleLowerCase();
    const results = [];
    for (const [i, s] of Object.values(this.map.screens).entries()) {
      const title = s.title.toLocaleLowerCase();
      const rank =
        !q || title === q
          ? 0
          : title.includes(q)
            ? 1
            : s.notes.toLocaleLowerCase().includes(q)
              ? 2
              : 3;
      if (rank === 3 && !s.texts.some((t) => t.toLocaleLowerCase().includes(q)))
        continue;
      const btn = label("button", s.title);
      btn.prepend(label("small", String(i + 1).padStart(2, "0")));
      btn.append(icon("arrow"));
      btn.onclick = () => {
        $("search").close();
        this.pick(s.key);
        this.reveal(s.key, true);
      };
      results.push({ rank, btn });
    }
    const sorted = results
      .sort((a, b) => a.rank - b.rank)
      .map(({ btn }) => btn);
    $("matches").replaceChildren(
      ...(sorted.length ? sorted : [label("p", "No matching screens.")]),
    );
  }

  bindGestures() {
    const c = this.canvas,
      mini = $("mini");
    const pointers = new Map();
    const point = (e) => {
      const box = c.getBoundingClientRect();
      return { x: e.clientX - box.left, y: e.clientY - box.top };
    };
    c.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        const p = point(e);
        this.zoom(
          Math.exp(
            -clamp(e.deltaY * (e.deltaMode ? 18 : 1), -160, 160) * 0.0017,
          ),
          p.x,
          p.y,
        );
      },
      { passive: false },
    );
    const pinch = () => {
      const [a, b] = pointers.values();
      return {
        x: (a.x + b.x) / 2,
        y: (a.y + b.y) / 2,
        d: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
      };
    };
    let drag;
    c.onpointerdown = (e) => {
      if (e.button > 1 || pointers.size >= 2) return;
      const p = point(e);
      pointers.set(e.pointerId, p);
      if (pointers.size === 2) {
        if (drag?.moved && drag.key) this.save();
        c.setPointerCapture(e.pointerId);
        this.suppressClick = true;
        drag = { pinch: pinch() };
        return;
      }
      const node = e.target.closest(".node");
      const key =
        !this.hand && !this.space && e.button === 0 ? node?.dataset.key : null;
      (node || c).setPointerCapture(e.pointerId);
      this.suppressClick = false;
      drag = {
        key,
        p,
        origin: key ? { ...this.positions.get(key) } : { x: this.x, y: this.y },
      };
    };
    c.onpointermove = (e) => {
      if (!drag || !pointers.has(e.pointerId)) return;
      const p = point(e);
      pointers.set(e.pointerId, p);
      if (drag.pinch) {
        const prev = drag.pinch,
          next = pinch();
        this.x += next.x - prev.x;
        this.y += next.y - prev.y;
        this.zoom(next.d / prev.d, next.x, next.y);
        drag.pinch = next;
        return;
      }
      const dx = p.x - drag.p.x,
        dy = p.y - drag.p.y;
      if (!drag.moved && Math.hypot(dx, dy) < 4) return;
      drag.moved = this.suppressClick = true;
      this.autoFit = false;
      c.classList.add("dragging");
      const { key, origin } = drag;
      if (key) {
        const dest = {
          x: Math.round(origin.x + dx / this.scale),
          y: Math.round(origin.y + dy / this.scale),
        };
        this.offsets[key] = dest;
        Object.assign(this.positions.get(key), dest);
        this.position(key);
        this.connect(key);
      } else {
        this.x = origin.x + dx;
        this.y = origin.y + dy;
        this.paint();
      }
    };
    c.onpointerup = c.onpointercancel = (e) => {
      if (!pointers.delete(e.pointerId)) return;
      if (drag?.moved && drag.key) {
        this.save();
        this.overview(this.selected);
        this.paint();
      }
      drag = pointers.size
        ? {
            p: pointers.values().next().value,
            origin: { x: this.x, y: this.y },
            moved: true,
          }
        : null;
      c.classList.remove("dragging");
    };
    const navigate = (e) => {
      const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(
        mini.getScreenCTM().inverse(),
      );
      this.autoFit = false;
      this.center(p.x, p.y);
    };
    mini.onpointerdown = (e) => {
      mini.setPointerCapture(e.pointerId);
      navigate(e);
    };
    mini.onpointermove = (e) => {
      if (mini.hasPointerCapture(e.pointerId)) navigate(e);
    };
  }
}
