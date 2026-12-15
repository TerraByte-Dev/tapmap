import { Canvas } from "./canvas.js";
import { indexRoutes } from "./layout.js";
import { icon } from "./icons.js";

const $ = (id) => document.getElementById(id);
let map,
  name,
  selected,
  dirty = false,
  draft,
  connecting = false,
  resumeSetup = false,
  working = false;
const api = () => "/api/maps/" + encodeURIComponent(name);
const shot = (key, thumbnail = false) =>
  api() + "/screen/" + key + (thumbnail ? "?thumbnail=true" : "");
const canvas = new Canvas(pick, shot, notice);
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
  $("connected").hidden = !list.length;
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
      $("avds").value,
    );
    $("emulators").showModal();
  }),
);
click("boot", () =>
  pending("launch", "Booting…", async () => {
    $("emulators").close();
    connecting = true;
    $("new").disabled = true;
    try {
      await request("/api/launch", {
        avd: $("avds").value,
        headless: $("headless").checked,
      });
      for (let i = 0; i < 90; i++) {
        await new Promise((r) => setTimeout(r, 4000));
        if (await devices()) {
          if (resumeSetup) openSetup();
          return;
        }
      }
      throw Error(
        "Device is still unavailable. Check the emulator window and refresh.",
      );
    } finally {
      $("new").disabled = working;
      connecting = resumeSetup = false;
    }
  }),
);
async function openSetup() {
  const serial = $("serial").value;
  $("packages").replaceChildren();
  $("packageHint").textContent = "Looking for launchable apps…";
  $("setup").showModal();
  try {
    const apps = await request(
      "/api/packages?serial=" + encodeURIComponent(serial),
    );
    if (serial !== $("serial").value) return;
    $("packages").replaceChildren(...apps.map((pkg) => new Option(pkg, pkg)));
    $("packageHint").textContent = apps.length
      ? "Choose from " +
        apps.length +
        " launchable packages or type a package name."
      : "Enter a launchable package name.";
  } catch {
    $("packageHint").textContent =
      "Couldn’t list apps. Enter a package name manually.";
  }
}
function pick(key) {
  if ($("inspector").hidden) $("togglePanel").click();
  if (!$("scripts").hidden) tab(false);
  select(key);
}
function draw() {
  if (!map) return;
  const plan = !$("scripts").hidden && draft?.plan;
  canvas.render(map, name, selected, plan);
  badge();
}
function badge() {
  const approved = map.approved && !dirty;
  $("badge").hidden = false;
  $("badge").textContent = working
    ? "Mapping…"
    : dirty
      ? "Unsaved changes"
      : approved
        ? "Approved"
        : map.complete
          ? "Needs review"
          : "Partial map";
  $("badge").classList.toggle("approved", approved);
  $("approvalHint").hidden = approved;
  $("generate").disabled =
    !approved || working || $("generate").hasAttribute("aria-busy");
  $("title").disabled = $("notes").disabled = working;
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
  if ($("large").getAttribute("src") !== shot(key)) $("large").src = shot(key);
  const children = map.edges.filter((e) => e.from === key);
  $("outgoing").hidden = !children.length;
  $("outgoing").replaceChildren(make("h3", "Outgoing routes"));
  for (const edge of children) {
    const link = make(
      "button",
      map.screens[edge.to].title,
      edge.enabled ? "" : "muted",
    );
    link.title = edge.name;
    link.prepend(icon(edge.enabled ? "branch" : "off"));
    link.append(icon("next"));
    link.onclick = () => {
      pick(edge.to);
      canvas.reveal(edge.to);
    };
    $("outgoing").append(link);
  }
  const { parent } = indexRoutes(map);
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
  const incoming = map.edges.filter((e) => e.to === key);
  incoming.sort(
    (a, b) => Number(parent.has(b.from)) - Number(parent.has(a.from)),
  );
  for (const edge of incoming) {
    const row = make("div", null, "edge"),
      allow = make("label", null, "check"),
      box = make("input");
    box.type = "checkbox";
    box.checked = edge.enabled;
    box.disabled = working;
    box.onchange = () => {
      edge.enabled = box.checked;
      edited();
    };
    allow.append(box, "Include route from " + map.screens[edge.from].title);
    if (!parent.has(edge.from))
      row.append(
        make("small", "Source screen is excluded. This route cannot run."),
      );
    const label = make("label", "Action name"),
      field = make("input");
    field.value = edge.name;
    field.disabled = working;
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
    if (edge.enabled && parent.has(edge.from) && !working) {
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
          canvas.reveal(response.target);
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
  $("prompt").placeholder = $("exact").checked
    ? "Enter an exact screen name"
    : "Describe a screen or information to find…";
}
function show(data, key) {
  map = data;
  dirty = false;
  draft = null;
  $("output").hidden = true;
  $("empty").hidden = true;
  document.querySelector("main").hidden = false;
  selected = null;
  tab(false);
  select(key || map.start);
}
let loadId = 0;
async function load(target, follow = false) {
  const id = ++loadId;
  const data = await request("/api/maps/" + encodeURIComponent(target));
  if (id !== loadId) return;
  const same = target === name;
  if (
    working &&
    same &&
    data.edges.length === map.edges.length &&
    data.skipped.length === map.skipped.length &&
    data.complete === map.complete
  )
    return;
  const latest = Object.keys(data.screens).at(-1);
  if (!same) {
    $("photo").close();
    $("search").close();
    $("prompt").value = "";
    if (data.model) $("genModel").value = data.model;
  }
  name = target;
  $("maps").value = name;
  const followKey =
    follow && (canvas.autoFit || !same) && !$("photo").open ? latest : null;
  show(data, followKey || (same && data.screens[selected] && selected));
}
function discard() {
  return !dirty || confirm("Discard unsaved map changes?");
}
async function poll() {
  const state = await request("/api/state");
  const wasMapping = working;
  working = state.active;
  $("busy").hidden = !working;
  $("new").disabled = working || connecting;
  $("mapPicker").hidden = !state.maps.length;
  $("maps").disabled = working;
  $("progress").textContent = state.message;
  options(
    $("maps"),
    Object.fromEntries(
      state.maps.map((x) => [
        x,
        state.labels[x] ||
          x.replace(/[-_]/g, " ").replace(/\b[a-z]/g, (c) => c.toUpperCase()),
      ]),
    ),
    name,
  );
  if (state.error) notice(state.error);
  const target =
    working && state.maps.includes(state.name) ? state.name : state.maps[0];
  if (working && !state.maps.includes(state.name)) {
    $("empty").hidden = document.querySelector("main").hidden = true;
    $("badge").hidden = true;
  } else if (target) await load(target, working || wasMapping);
  else $("empty").hidden = false;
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
  const before = map;
  const data = await request(api() + "/review", {
    screens,
    edges,
    approve,
    revision: map.revision,
  });
  if (before !== map) return;
  show(data, selected);
  notice("");
  if (approve) tab(true);
}
async function pending(id, text, fn) {
  const button = $(id),
    label = [...button.childNodes];
  button.disabled = true;
  button.setAttribute("aria-busy", "true");
  button.textContent = text;
  notice("");
  try {
    await fn();
  } finally {
    button.disabled = false;
    button.replaceChildren(...label);
    button.removeAttribute("aria-busy");
    if (map && id === "generate") badge();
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
      prompt = $("prompt").value,
      model = $("exact").checked ? "" : $("genModel").value;
    const response = await request(api() + "/generate", {
      prompt,
      model,
    });
    if (
      before !== map ||
      dirty ||
      prompt !== $("prompt").value ||
      model !== ($("exact").checked ? "" : $("genModel").value)
    )
      return;
    draft = response;
    draw();
    const plan = draft.plan;
    if (!$("scripts").hidden)
      canvas.fit([map.start, ...plan.steps.map((step) => step.to)]);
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
    if (!$("scripts").hidden) $("run").scrollIntoView({ block: "nearest" });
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
    if (old === map && !dirty) {
      show(data.map, data.target);
      canvas.reveal(data.target);
    } else notice("Route captured. Reload to see the latest map.");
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
  tab(true);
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
click("backToReview", () => tab(false));
for (const [id, delta] of [
  ["next", 1],
  ["prev", -1],
]) {
  click(id, () => {
    const keys = Object.keys(map.screens);
    const key =
      keys[(keys.indexOf(selected) + delta + keys.length) % keys.length];
    select(key);
    canvas.reveal(key);
  });
}
click("exportMap", () => {
  const { parent } = indexRoutes(map);
  const graph = {
    format: "tapmap/1",
    package: map.package,
    start: map.start,
    revision: map.revision,
    approved: map.approved && !dirty,
    screens: Object.values(map.screens).map(({ key, title, depth, notes }) => ({
      key,
      title,
      depth,
      notes,
      reachable: parent.has(key),
    })),
    edges: map.edges.map(({ from, to, name, enabled, selector }) => ({
      from,
      to,
      name,
      enabled,
      selector,
    })),
  };
  const a = document.createElement("a");
  a.download = name + ".json";
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(graph, null, 2)], { type: "application/json" }),
  );
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
// These are links between saved observations. Only the explicit emulator
// operations call ADB. Never use stored screenshot coordinates for replay.
click("zoom", async () => {
  const screen = map.screens[selected],
    preview = $("photo").querySelector("img");
  const version = map;
  preview.src = shot(selected);
  await preview.decode();
  if (screen.key !== selected || version !== map) return;
  $("targets").replaceChildren();
  for (const edge of map.edges) {
    if (!edge.enabled || edge.from !== screen.key) continue;
    const matching = screen.controls.filter((c) =>
      ["label", "role", "resource"].every(
        (k) => c.selector[k] === edge.selector[k],
      ),
    );
    if (matching.length !== 1) continue;
    const [x, y, right, bottom] = matching[0].bounds;
    const target = make("button");
    const pct = (value, size) => (value / size) * 100 + "%";
    Object.assign(target.style, {
      left: pct(x, preview.naturalWidth),
      top: pct(y, preview.naturalHeight),
      width: pct(right - x, preview.naturalWidth),
      height: pct(bottom - y, preview.naturalHeight),
    });
    target.title = "View " + map.screens[edge.to].title;
    target.setAttribute("aria-label", target.title);
    target.onclick = () => {
      $("photo").close();
      pick(edge.to);
      canvas.reveal(edge.to);
    };
    $("targets").append(target);
  }
  const empty = !$("targets").childElementCount;
  $("showTargets").closest("label").hidden = empty;
  $("photo").querySelector("small").hidden = empty;
  $("photo").showModal();
});
$("showTargets").onchange = () => {
  $("targets").hidden = !$("showTargets").checked;
};
click("closePhoto", () => $("photo").close());
click("dismiss", () => notice(""));
click("refresh", devices);
for (const id of ["new", "begin"])
  click(id, () => {
    if (connecting || !discard()) return;
    if (!$("serial").value) {
      resumeSetup = true;
      $("launch").click();
    } else openSetup();
  });
$("emulators").oncancel = () => {
  resumeSetup = false;
};
click("closeEmulators", () => {
  resumeSetup = false;
  $("emulators").close();
});
click("closeSetup", () => $("setup").close());
window.addEventListener("beforeunload", (e) => {
  if (dirty) {
    e.preventDefault();
    e.returnValue = true;
  }
});
Promise.all([poll(), devices()]).catch((e) => notice(e.message));
