// Local stroke icons keep the workspace usable offline.
const paths = {
  plus: "M5 12h14M12 5v14",
  minus: "M5 12h14",
  down: "m6 9 6 6 6-6",
  next: "m9 6 6 6-6 6",
  prev: "m15 6-6 6 6 6",
  arrow: "M4 12h16m-6-6 6 6-6 6",
  search: "M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 1 1 13 0ZM15 15l6 6",
  layers: "m3 7 9-4 9 4-9 4Zm0 5 9 4 9-4M3 17l9 4 9-4",
  phone:
    "M7 2.5h10q1.5 0 1.5 1.5v16q0 1.5-1.5 1.5H7q-1.5 0-1.5-1.5V4Q5.5 2.5 7 2.5ZM11 18.5h2",
  refresh: "M20 9a8.5 8.5 0 1 0-.4 7M20 4v5h-5",
  graph:
    "M4 9H2v6h6V9ZM16 3h6v6h-6ZM16 15h6v6h-6ZM8 12h2q2 0 2-2V8q0-2 2-2h2M10 12q2 0 2 2v2q0 2 2 2h2",
  panel:
    "M4 4h16a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1ZM14 4v16",
  fit: "M3 9V5a2 2 0 0 1 2-2h4m6 0h4a2 2 0 0 1 2 2v4M3 15v4a2 2 0 0 0 2 2h4m6 0h4a2 2 0 0 0 2-2v-4",
  expand: "M14 4h6v6M4 14v6h6M20 4l-6 6m-4 4-6 6",
  branch:
    "M8 5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0ZM5.5 7.5v9M8 19a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0ZM21 5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0ZM18.5 7.5c0 6.5-13 2-13 9",
  flag: "M5 21V4c5-4 9 4 15 0v10c-6 4-10-4-15 0",
  start: "M6 4.8Q6 3 7.5 4l12 7q1.5 1 0 2l-12 7Q6 21 6 19Z",
  stop: "M4 4h16v16H4Z",
  check: "m4 12 5 5L20 6",
  close: "M6 6l12 12M6 18 18 6",
  script: "m4 5 6 6-6 6m9 1h7",
  download: "M4 15v4q0 1 1 1h14q1 0 1-1v-4M12 3v12m-5-5 5 5 5-5",
  review:
    "M3 7h3m6 0h9M3 17h9m6 0h3M12 7a3 3 0 1 1-6 0 3 3 0 1 1 6 0Zm6 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z",
  cursor: "M4 3l16 9-7 1.5L10 21Z",
  hand: "M8 12V4a1.6 1.6 0 1 1 3.2 0v6-7a1.6 1.6 0 1 1 3.2 0v7-5.5a1.6 1.6 0 1 1 3.2 0v6-3a1.6 1.6 0 1 1 3.2 0V14a7.8 7.8 0 0 1-14 5L2 12a1.8 1.8 0 0 1 2.8-2.2L8 13Z",
  off: "M4 4l16 16M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0Z",
  map: "m3 5 6-2 6 2 6-2v16l-6 2-6-2-6 2ZM9 3v16M15 5v16",
  android: "M3 16a9 9 0 0 1 18 0ZM6 5l2 3m10-3-2 3M8 12h.2m7.6 0h.2",
};
export function svg(tag, attrs = {}) {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
  return el;
}
export function icon(name) {
  const el = svg("svg", {
    viewBox: "0 0 24 24",
    class: "icon",
    "aria-hidden": true,
  });
  el.append(svg("path", { d: paths[name] }));
  return el;
}
for (const el of document.querySelectorAll("[data-icon]")) {
  el.prepend(icon(el.dataset.icon));
  if (el.title && !el.textContent.trim())
    el.setAttribute("aria-label", el.title);
}
