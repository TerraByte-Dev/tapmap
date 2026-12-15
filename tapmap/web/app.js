const $ = (id) => document.getElementById(id);
let map,
  name,
  selected,
  dirty = false,
  draft,
  scale = 1,
  autoFit = true,
  working = false;
const api = () => "/api/maps/" + encodeURIComponent(name);
const shot = (key) => api() + "/screen/" + key;
function notice(s) {
  $("notice").hidden = !s;
  $("notice").firstElementChild.textContent = s || "";
}
async function request(url, body) {
  const resp = await fetch(
    url,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-TapMap": "studio" },
          body: JSON.stringify(body),
        }
      : {},
  );
  if (!resp.ok) {
    const error = await resp.json().catch(() => ({}));
    throw Error(
      Array.isArray(error.detail)
        ? error.detail.map((x) => x.msg).join(" · ")
        : error.detail || "Unable to reach TapMap",
    );
  }
  return resp.json();
}
function click(id, fn) {
  $(id).onclick = async () => {
    try {
      await fn();
    } catch (e) {
      notice(e.message);
    }
  };
}
function make(tag, text, cls) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
function options(el, values, current) {
  el.replaceChildren(
    ...Object.entries(values).map(([v, t]) => new Option(t, v)),
  );
  if (Object.hasOwn(values, current)) el.value = current;
}
async function devices() {
  const list = await request("/api/devices");
  options(
    $("serial"),
    list.length
      ? Object.fromEntries(list.map((x) => [x, x]))
      : { "": "No emulator" },
    $("serial").value,
  );
  $("live").classList.toggle("on", !!list.length);
  $("launch").hidden = !!list.length;
  return list.length;
}
click("launch", () =>
  pending("launch", "Checking…", async () => {
    const avds = await request("/api/avds");
    if (!avds.length)
      throw Error(
        "Create a virtual device with Android Studio, then try again.",
      );
    options(
      $("avds"),
      Object.fromEntries(avds.map((x) => [x, x])),
      "TapMap_API35",
    );
    $("emulators").showModal();
  }),
);
click("closeEmulators", () => $("emulators").close());
click("boot", () =>
  pending("launch", "Booting…", async () => {
    $("emulators").close();
    await request("/api/launch", {
      avd: $("avds").value,
      headless: $("headless").checked,
    });
    for (let i = 0; i < 90; i++) {
      await new Promise((r) => setTimeout(r, 4000));
      if (await devices()) return;
    }
    throw Error(
      "Device is still unavailable. Check the emulator window and refresh.",
    );
  }),
);
function reachable() {
  const found = new Set([map.start]);
  for (const k of found)
    map.edges
      .filter((e) => e.enabled && e.from === k)
      .forEach((e) => found.add(e.to));
  return found;
}
function draw() {
  if (!map) return;
  const screens = Object.values(map.screens),
    reached = reachable();
  const planned = !$("scripts").hidden && draft && draft.plan;
  const groups = [];
  for (const s of screens) (groups[s.depth] ||= []).push(s);
  const W = 224,
    H = 108,
    X = 306,
    Y = 137;
  const width = (groups.length - 1) * X + W,
    height = Math.max(...groups.map((g) => g.length)) * Y - 29;
  const canvas = $("canvas"),
    box = $("graph");
  if (autoFit)
    scale = Math.min(
      1.19,
      (canvas.clientWidth - 44) / width,
      (canvas.clientHeight - 34) / height,
    );
  scale = Math.max(0.4, Math.min(2.5, scale));
  Object.assign(box.style, {
    width: width + "px",
    height: height + "px",
    transform: "scale(" + scale + ")",
    left: Math.max(19, (canvas.clientWidth - width * scale) / 2) + "px",
    top: Math.max(14, (canvas.clientHeight - height * scale) / 2) + "px",
  });
  $("fit").textContent = Math.round(scale * 100) + "%";
  $("links").setAttribute("width", width);
  $("links").setAttribute("height", height);
  $("nodes").replaceChildren();
  $("links").replaceChildren();
  const pos = {};
  groups.forEach((group, d) =>
    group.forEach((s, i) => {
      const x = d * X,
        y = (height - ((group.length - 1) * Y + H)) / 2 + i * Y;
      pos[s.key] = { x, y: y + H / 2 };
      const btn = make("button", null, "node");
      btn.classList.toggle(
        "selected",
        s.key === (planned ? planned.end : selected),
      );
      if (planned)
        btn.classList.toggle(
          "faded",
          s.key !== map.start && !planned.steps.some((e) => e.to === s.key),
        );
      btn.classList.toggle("excluded", !reached.has(s.key));
      btn.style.left = x + "px";
      btn.style.top = y + "px";
      const pic = make("div", null, "thumb"),
        img = make("img");
      img.src = shot(s.key);
      img.alt = "";
      pic.append(img);
      const info = make("div", null, "nodeInfo");
      const n = map.edges.filter((e) => e.from === s.key && e.enabled).length;
      info.append(
        make(
          "small",
          d
            ? "SCREEN " + String(screens.indexOf(s) + 1).padStart(2, "0")
            : "LAUNCH",
        ),
        make("strong", s.title || "Untitled"),
        make(
          "span",
          !reached.has(s.key)
            ? "Excluded"
            : n
              ? n + " route" + (n === 1 ? "" : "s")
              : "Destination",
        ),
      );
      btn.title = s.title;
      btn.append(pic, info);
      btn.onclick = () => {
        tab(false);
        select(s.key);
      };
      $("nodes").append(btn);
    }),
  );
  for (const e of map.edges) {
    const a = pos[e.from],
      b = pos[e.to],
      start = a.x + W,
      end = b.x;
    const enabled = e.enabled && reached.has(e.from);
    const highlight =
      planned && planned.steps.some((s) => s.from === e.from && s.to === e.to);
    const stroke = highlight
        ? "#28733d"
        : planned
          ? "#d5dbd3"
          : enabled
            ? "#61956a"
            : "#aeb8af",
      mid = (start + end) / 2;
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute(
      "d",
      "M " +
        start +
        " " +
        a.y +
        " C " +
        mid +
        " " +
        a.y +
        " " +
        mid +
        " " +
        b.y +
        " " +
        end +
        " " +
        b.y,
    );
    path.setAttribute("stroke", stroke);
    path.setAttribute("stroke-width", highlight ? "4" : "2");
    path.setAttribute("fill", "none");
    if (!enabled) path.setAttribute("stroke-dasharray", "4 5");
    $("links").append(path);
  }
  $("package").textContent = map.package;
  $("stats").textContent =
    screens.length +
    (screens.length === 1 ? " screen  ·  " : " screens  ·  ") +
    map.edges.length +
    (map.edges.length === 1 ? " route  ·  " : " routes  ·  ") +
    reached.size +
    " reachable";
  badge();
}
function badge() {
  const approved = map.approved && !dirty;
  $("badge").textContent = working
    ? "Mapping…"
    : dirty
      ? "Unsaved changes"
      : approved
        ? "✓ Approved"
        : map.complete
          ? "Needs review"
          : "Partial map";
  $("badge").classList.toggle("approved", approved);
  $("scriptTab").disabled = !approved || working;
  $("save").disabled = $("approve").disabled = working;
  $("extend").disabled = working || dirty;
  $("extend").textContent = dirty
    ? "Save changes first"
    : "Inspect on emulator";
}
function edited() {
  dirty = true;
  draft = null;
  $("output").hidden = true;
  draw();
}
async function select(key) {
  selected = key;
  const s = map.screens[key];
  $("title").value = s.title;
  $("notes").value = s.notes;
  $("number").textContent =
    "Screen " +
    String(Object.keys(map.screens).indexOf(key) + 1).padStart(2, "0");
  $("level").textContent = s.depth ? "Depth " + s.depth : "Launch";
  $("large").src = shot(key);
  const lines = s.lines || s.texts;
  $("visibleCount").textContent = "Visible text (" + lines.length + ")";
  $("visible").textContent = lines.join("\n");
  $("review").querySelector(".scroll").scrollTop = 0;
  $("issues").hidden = !map.skipped.length;
  $("issueCount").textContent = "Skipped controls (" + map.skipped.length + ")";
  $("skips").textContent = map.skipped
    .map((x) => x.name + " — " + x.reason)
    .join("\n");
  $("incoming").replaceChildren();
  for (const edge of map.edges.filter((e) => e.to === key)) {
    const row = make("div", null, "edge"),
      allow = make("label", null, "check"),
      box = make("input");
    box.type = "checkbox";
    box.checked = edge.enabled;
    box.onchange = () => {
      edge.enabled = box.checked;
      edited();
    };
    allow.append(box, "Include route from " + map.screens[edge.from].title);
    const label = make("label", "Action name"),
      field = make("input");
    field.value = edge.name;
    field.maxLength = 160;
    field.oninput = () => {
      edge.name = field.value;
      edited();
    };
    label.append(field);
    row.append(
      allow,
      label,
      make("small", "Observed control · " + edge.selector.label),
    );
    if (edge.enabled && reachable().has(edge.from) && !working) {
      const check = make("button", "Recheck route on emulator", "full");
      check.onclick = async () => {
        if (dirty) return notice("Save your edits before rechecking.");
        if (!$("serial").value) return notice("Start an emulator first.");
        if (
          !confirm(
            "Replay this route on the emulator? If the screen changed, TapMap will exclude the old path and add the new one for review.",
          )
        )
          return;
        const original = map;
        check.disabled = true;
        check.textContent = "Checking…";
        try {
          const response = await request(api() + "/extend", {
            serial: $("serial").value,
            key: edge.from,
            index: String(map.edges.indexOf(edge)),
            revision: map.revision,
            recheck: true,
          });
          if (original !== map || dirty)
            return notice("Route checked. Reload to see changes.");
          show(response.map, response.target);
          notice(
            key === response.target
              ? "Screen matched. Review before generating."
              : "New screen found. The previous route is excluded. Inspect the new controls.",
          );
        } catch (e) {
          notice(e.message);
        } finally {
          check.disabled = false;
          check.textContent = "Recheck route on emulator";
        }
      };
      row.append(check);
    }
    $("incoming").append(row);
  }
  $("more").hidden = true;
  $("more").open = false;
  draw();
  if (!working) {
    const version = map;
    try {
      const values = await request(api() + "/more/" + key);
      if (map === version && key === selected) {
        options($("controls"), values);
        $("more").hidden = !Object.keys(values).length;
      }
    } catch (e) {
      notice(e.message);
    }
  }
}
function tab(script) {
  $("review").hidden = script;
  $("scripts").hidden = !script;
  $("scriptTab").classList.toggle("active", script);
  $("reviewTab").classList.toggle("active", !script);
  if (selected && map.screens[selected]) draw();
  $("prompt").placeholder =
    map.package === "com.android.settings"
      ? "Show me how much free space I have"
      : "Describe a screen or information to find…";
}
function show(data, key) {
  map = data;
  dirty = false;
  draft = null;
  $("output").hidden = true;
  $("empty").hidden = true;
  document.querySelector("main").hidden = false;
  tab(false);
  select(key || map.start);
}
async function load(target) {
  name = target;
  $("maps").value = name;
  autoFit = true;
  show(await request(api()));
}
function discard() {
  return !dirty || confirm("Discard unsaved map changes?");
}
async function poll() {
  const state = await request("/api/state");
  working = state.active;
  $("busy").hidden = !working;
  $("new").disabled = working;
  $("maps").disabled = working;
  $("progress").textContent = state.message;
  options(
    $("maps"),
    Object.fromEntries(state.maps.map((x) => [x, state.labels[x] || x])),
    name,
  );
  if (state.error) notice(state.error);
  const target =
    working && state.maps.includes(state.name) ? state.name : state.maps[0];
  if (target) await load(target);
  else $("empty").hidden = working;
  if (working) setTimeout(() => poll().catch((e) => notice(e.message)), 1800);
}
async function persist(approve) {
  const screens = Object.fromEntries(
    Object.entries(map.screens).map(([k, s]) => [
      k,
      { title: s.title, notes: s.notes },
    ]),
  );
  const edges = map.edges.map(({ name, enabled }) => ({ name, enabled }));
  const data = await request(api() + "/review", {
    screens,
    edges,
    approve,
    revision: map.revision,
  });
  show(data, selected);
  notice("");
  if (approve) tab(true);
}
async function pending(id, text, fn) {
  const button = $(id),
    label = button.textContent;
  button.disabled = true;
  button.textContent = text;
  notice("");
  try {
    await fn();
  } finally {
    button.disabled = false;
    button.textContent = label;
  }
}
function clearScript() {
  draft = null;
  $("output").hidden = true;
  draw();
}
click("generate", () =>
  pending("generate", "Planning…", async () => {
    clearScript();
    const before = map,
      prompt = $("prompt").value;
    const response = await request(api() + "/generate", {
      prompt,
      model: $("exact").checked ? "" : $("genModel").value,
    });
    if (before !== map || dirty || prompt !== $("prompt").value) return;
    draft = response;
    draw();
    const plan = draft.plan;
    $("route").replaceChildren(
      ...[map.screens[map.start].title, ...plan.steps.map((s) => s.name)].map(
        (t) => make("li", t),
      ),
    );
    $("result").hidden = true;
    $("source").textContent = draft.code;
    URL.revokeObjectURL($("download").href);
    $("download").href = URL.createObjectURL(
      new Blob([draft.code], { type: "text/plain" }),
    );
    $("output").hidden = false;
    $("run").scrollIntoView({ block: "nearest" });
  }),
);
click("run", () =>
  pending("run", "Running…", async () => {
    const before = draft;
    $("result").hidden = true;
    $("result").textContent = "";
    const result = await request(api() + "/run", {
      serial: $("serial").value,
      revision: map.revision,
      token: draft.token,
    });
    if (before !== draft) return;
    $("result").textContent = JSON.stringify(result, null, 2);
    $("result").hidden = false;
    $("result").scrollIntoView({ block: "nearest" });
  }),
);
click("extend", () =>
  pending("extend", "Inspecting…", async () => {
    const old = map,
      req = {
        serial: $("serial").value,
        revision: map.revision,
        key: selected,
        index: $("controls").value,
      };
    const data = await request(api() + "/extend", req);
    if (old === map && !dirty) show(data.map, data.target);
    else notice("Route captured. Reload to see the latest map.");
  }),
);
$("capture").onsubmit = async (e) => {
  e.preventDefault();
  const f = e.target.elements;
  const payload = {
    serial: $("serial").value,
    package: f.package.value,
    goal: f.goal.value,
    model: f.structural.checked ? "" : f.model.value,
    vision: f.vision.checked && !f.structural.checked,
    limit: Number(f.limit.value),
    depth: Number(f.depth.value),
  };
  $("setup").close();
  notice("");
  try {
    await request("/api/map", payload);
    await poll();
  } catch (err) {
    notice(err.message);
  }
};
$("maps").onchange = async (e) => {
  if (!discard()) {
    $("maps").value = name;
    return;
  }
  try {
    await load(e.target.value);
  } catch (err) {
    notice(err.message);
  }
};
$("title").oninput = (e) => {
  map.screens[selected].title = e.target.value;
  edited();
};
$("notes").oninput = (e) => {
  map.screens[selected].notes = e.target.value;
  dirty = true;
  clearScript();
  badge();
};
$("prompt").oninput = $("genModel").oninput = clearScript;
$("exact").onchange = () => {
  $("genModel").disabled = $("exact").checked;
  clearScript();
};
$("capture").elements.structural.onchange = (e) => {
  const f = $("capture").elements;
  f.model.disabled = f.vision.disabled = e.target.checked;
};
click("stop", () => request("/api/stop", {}));
click("reviewTab", () => tab(false));
click("scriptTab", () => tab(true));
click("save", () => persist(false));
click("approve", () => persist(true));
click("plus", () => {
  autoFit = false;
  scale += 0.12;
  draw();
});
click("minus", () => {
  autoFit = false;
  scale -= 0.12;
  draw();
});
click("fit", () => {
  autoFit = true;
  draw();
  $("canvas").scrollTo(0, 0);
});
click("zoom", () => {
  $("photo").querySelector("img").src = shot(selected);
  $("photo").showModal();
});
click("closePhoto", () => $("photo").close());
click("dismiss", () => notice(""));
click("refresh", devices);
for (const id of ["new", "begin"])
  click(id, () => {
    if (!$("serial").value)
      throw Error("Start an Android emulator and refresh the device list.");
    if (discard()) $("setup").showModal();
  });
click("closeSetup", () => $("setup").close());
new ResizeObserver(() => {
  if (map && $("canvas").clientWidth) draw();
}).observe($("canvas"));
window.addEventListener("beforeunload", (e) => {
  if (dirty) {
    e.preventDefault();
    e.returnValue = true;
  }
});
Promise.all([poll(), devices()]).catch((e) => notice(e.message));
