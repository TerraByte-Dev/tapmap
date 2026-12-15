import test from "node:test";
import assert from "node:assert/strict";
import {
  layout,
  indexRoutes,
  routeTo,
  bounds,
  connector,
} from "../tapmap/web/layout.js";

function fixture(edges) {
  return {
    start: "root",
    screens: Object.fromEntries(
      ["root", ...edges.flatMap((a) => a.slice(0, 2))].map((key) => [
        key,
        { key },
      ]),
    ),
    edges: edges.map(([from, to, enabled = true]) => ({ from, to, enabled })),
  };
}
test("shared destinations, excluded paths and cycles keep one card per observation", () => {
  const map = fixture([
    ["root", "old", false],
    ["root", "new"],
    ["old", "common"],
    ["new", "common"],
    ["common", "root"],
    ["old", "blocked"],
    ["blocked", "old"],
  ]);
  const original = structuredClone(map);
  const positions = layout(map);
  assert.equal(positions.size, 5);
  assert.deepEqual(map, original);
  const { parent } = indexRoutes(map);
  assert.deepEqual(
    routeTo(parent, "common").map((e) => e.to),
    ["new", "common"],
  );
  assert.equal(parent.has("blocked"), false);
  for (const { from, to } of map.edges) {
    assert.doesNotMatch(
      connector(positions.get(from), positions.get(to)),
      /NaN|undefined|Infinity/,
    );
  }
});

test("a broad map has positive bounds and no automatic card overlaps", () => {
  const map = fixture(
    Array.from({ length: 750 }, (_, i) => [
      i < 6 ? "root" : String(Math.floor(i / 6) - 1),
      String(i),
      i % 5 !== 0,
    ]),
  );
  const all = [...layout(map).values()];
  assert.equal(all.length, 751);
  const { w, h } = bounds(all);
  assert.ok(w > 0 && h > 0);
  all.forEach((p, i) => {
    for (const q of all.slice(i + 1)) {
      assert.ok(
        p.x + p.w < q.x ||
          q.x + q.w < p.x ||
          p.y + p.h < q.y ||
          q.y + q.h < p.y,
      );
    }
  });
});
test("deep maps do not rely on recursive tree walks", () => {
  const map = fixture(
    Array.from({ length: 12000 }, (_, i) => [
      i ? String(i - 1) : "root",
      String(i),
    ]),
  );
  assert.equal(layout(map).size, 12001);
  assert.equal(routeTo(indexRoutes(map).parent, "11999").length, 12000);
});
