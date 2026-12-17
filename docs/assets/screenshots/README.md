# Screenshots

Both shots are the real Studio at 1550×968, showing a Settings map crawled on an Android 15 (API 35) emulator.

| File | View | What it shows |
|---|---|---|
| `studio-review.png` | Review map | 11 captured Settings screens. The stale Apps route is excluded and the repaired path to All apps is highlighted. |
| `studio-generate.png` | Generate script | The approved map with "All apps" entered and the exact-title option on. The planned route is Settings → Apps → See all 14 apps. |

Rules: app window only, one window size, default theme, PNG at native resolution. Recapture `studio-generate.png` by serving a copy of a map with `tapmap.server.studio(root)`, approving it, opening **Generate script**, checking **Match an exact title without a model** and generating. Never capture a map that holds personal data.
