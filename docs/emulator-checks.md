# Emulator checks

Tested on 15 December 2026 with a Pixel 5 Android Virtual Device, Android 15 AOSP x86_64 (API 35), Windows and local Ollama with `qwen3.5:2b`. The emulator contained no signed-in accounts. The stock apps came from the system image.

These checks describe observed paths. Device language, OS version, available controls, model output and app state affect discovery. Always use a test emulator and review the observations.

## Android Settings

1. Open the studio, select an emulator and map `com.android.settings`. Set a limit of 9 screens, depth 2 and enable screenshots. Ask for Storage, Battery, Apps, Notifications and network details.
2. The initial run recorded 9 screens and 8 transitions. The model skipped Storage. Using **Explore a missed control** on the Settings launch screen captured Storage and verified the additional tap. The resulting draft had 10 screens and 9 transitions.
3. Rename “See all” to “Saved devices” and add notes about disk capacity on Storage. Disable the Notifications route. Save the draft and reload. The reachable count fell to 9 and persisted. Re-enable the route and approve the map.
4. Ask “Show me installed applications” and check the proposed path through Apps to All apps. Ask “Check how much disk space is taken up by pictures and videos” and check the path to Storage. Download each generated script under a distinct filename.
5. Confirm that each export runs in an isolated Python process without site packages. Substitute the current emulator serial from `adb devices`.

```sh
python -I -S installed-apps.py --serial emulator-5554
python -I -S disk-usage.py --serial emulator-5554
```

Both scripts returned verified JSON. All apps reported entries on the visible page. Storage reported the on-screen category names and sizes. The UI tree can contain repeated values, such as two separate categories with zero bytes. Replay preserves them.

## Android Clock

With the Clock tab showing, run this experiment in a fresh workspace.

```sh
python -m tapmap map com.android.deskclock --name android-clock --serial emulator-5554 --limit 4 --depth 1 --goal "Explore navigation tabs Clock, Alarm, Timer and Stopwatch only. Do not change timers or alarms."
```

The final crawl captured the Clock screen and three transitions to Alarm, Timer and Stopwatch. No alarms were added and no timer was started. The explorer checks that a newly selected tab matches the tap before it attempts to restore the previously selected tab. A different launch tab can require manually returning to the original tab before running a script.

## Failures that shaped the checks

- Android Storage moved the Apps row after calculating sizes. TapMap now compares control collections independent of row order, preserves duplicate counts and resolves the live bounds for each tap.
- A temporary Clock notification added a Change button and disappeared. The driver waits for an Android snackbar to clear before recording a screen. A persistent bar stops that observation.
- A cold boot produced a system dialog. Foreground verification stopped the capture. Wait for the device to finish starting and resolve any system dialog yourself before retrying.
- The initial model returned an incomplete list of tabs. The planner now requests a classification for each eligible control. Screen and depth budgets still apply.

## Repairing an app update or a new layout

After Clock had been opened, Android changed the Settings → Apps page. A recent-apps section appeared and the “All apps” button became “See all 14 apps”. The original script stopped at Apps.

Select Apps and choose **Recheck route on emulator**. Inspect the captured replacement, then use **Explore a missed control** to visit the new button. The old Apps screen remains visible with its incoming edge disabled. The new branch connects to the existing All apps destination. TapMap rejects attempts to enable both outcomes for the same control. Review and generate a fresh script after repairs.

Do not commit maps, exported scripts or run artifacts from personal devices. The README screenshot shows a clean test emulator.
