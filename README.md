# Active Analog — Wear OS Watch Face (WFF v2)

A classic analog watch face for Wear OS 5+, built entirely in the declarative **Watch Face Format v2** — no Kotlin, no Java, `android:hasCode="false"`.

![Active Analog preview](previews/preview.png)

![Active Analog in Ambient mode](previews/e2e_ambient.png)

## Design

- **Matte black dial** with a subtle brushed-silver bezel ring, a small inverted black triangle at 12 o'clock, and bezel numerals `10 / 20 / 30 / 40 / 50`.
- **Slender silver Roman numerals** at `XII`, `III` and `IX`, with thin uniform baton markers on every other hour — no arrowheads.
- **Date** written as `THU` above `FEB 08` just below the XII, with the day of month in crimson `#E53935` and **no box or border**.
- **Straight baton hands** — silver border, white luminous fill — hour 115 px, minute 162 px.
- **Sweeping crimson seconds hand** (`#D32F2F`) with a white-ringed centre boss.
- **6 o'clock step subdial** with a thin ring, 36 inner ticks, a walking-activity glyph and the live step count.
- **Ambient / AOD:** the seconds hand is hidden and the dial is dimmed — measured at **6.2 % lit pixels**, comfortably inside Wear OS's 15 % AOD budget.

All artwork is generated procedurally at 450x450 by `tools/generate-assets.js`.

## How It Was Built — Multi-Agent Vibe Coding Workflow

The project was produced end-to-end by an orchestrated multi-agent pipeline in **OpenCode**, optimised for token cost:

| Role | Model | Responsibility |
|---|---|---|
| `@architect` | **DeepSeek V4.1 Flash** | Orchestrator: decomposed the build into atomic tasks, routed them, and verified every artefact on disk |
| `@coder` / `@coder-backup` | **Flint 40B** / **HY4 Flash** (free cloud) | Asset generation, Gradle scaffolding, WFF XML authoring, emulator bring-up and automated E2E runs |
| `@ui-debugger` | **Nemotron 3.5 Super VL** | Multimodal QA of rendered screenshots — caught a date-string ordering bug purely from pixels |
| `@local-worker` | **Qwen 3.5 9B** via **LM Studio** (local, $0) | Deterministic single-file edits with exact copy-paste content |

Key techniques:

- **Node.js + Sharp**: every PNG is drawn as an SVG string and rasterised at 450x450; hands are rotated *inside* the SVG (`transform="rotate(...)"`) because Sharp's raster rotate expands the canvas and breaks equal-size compositing.
- **Pure declarative WFF v2**: `res/raw/watchface.xml` binds `[DAY_OF_WEEK_S]`, `[MONTH_S]`, `[DAY_Z]` and `[STEP_COUNT]`, and drives the hands through `<AnalogClock>` with `<Sweep frequency="15"/>`; `<Variant mode="AMBIENT">` hides the seconds hand and dims the dial.
- **Schema-first correctness**: the XML was validated against the WFF v2 XSD, which caught three invalid constructs (`frequency="30"`, `[DAY_0_31]`, and a `<Template>` with no `<Parameter>`).

## Project Structure & Automated Testing

```
tools/generate-assets.js             procedural 450x450 PNG generator (Sharp)
app/src/main/res/raw/watchface.xml   WFF v2 face definition
app/src/main/res/drawable-nodpi/     dial + hands + preview PNGs
tests/unit-test.js                   12 unit / schema / geometry assertions
tests/e2e-emulator.ps1               AVD boot, install, activation, logcat, screenshots
```

**`npm test`** runs both suites:

- **`tests/unit-test.js`** (`node --test`) — 12 assertions: manifest flags (`hasCode="false"`, watch feature, `format.version=2`), XML well-formedness and required data sources, the ambient variant, red day colour, 450x450 dimensions with transparent hand corners, and APK / `aapt2` badging.
- **`tests/e2e-emulator.ps1`** — boots a Wear OS 5 (API 34) `WearOS_Test_AVD`, waits for `sys.boot_completed`, installs the APK, activates the face through the `DEBUG_SURFACE` broadcast, scans logcat for WFF fatals, and captures `previews/e2e_interactive.png` and `previews/e2e_ambient.png`, polling up to 150 s for the renderer's first frame.

## How to Build & Install on Your Watch

### Build from source

```powershell
.\gradlew.bat assembleDebug
```

Output: `app\build\outputs\apk\debug\app-debug.apk`

Requirements: JDK 17+, Android SDK platform 34 with build-tools 34.0.0, and `ANDROID_HOME` set.

### Wireless ADB sideload (Galaxy Watch 8 / Pixel Watch 3)

1. On the watch: **Settings → About → Software**, then tap **Build number** seven times to unlock **Developer options**.
2. **Settings → Developer options → Wireless debugging** → enable it, then choose **Pair new device** to obtain `<IP>:<PAIR_PORT>`.
3. On your PC:

   ```powershell
   adb pair <IP>:<PAIR_PORT>
   adb connect <IP>:<CONNECT_PORT>
   adb install -r app\build\outputs\apk\debug\app-debug.apk
   ```

4. Long-press the current watch face on the watch, open the watch face picker, and select **Active Analog**.

> Requires Wear OS 5 / API 34 or newer (Watch Face Format v2).

## License

MIT — do whatever you like, attribution appreciated.
