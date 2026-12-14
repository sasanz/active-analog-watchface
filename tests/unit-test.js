'use strict';

/*
 * ActiveAnalog - unit / static verification suite
 * Run with: node --test tests/unit-test.js
 *
 * All paths are resolved from the repository root (parent of __dirname) so the
 * suite behaves identically regardless of the current working directory.
 * The tests are read-only with the single documented exception of the APK
 * build fallback in test D (which only runs if the APK is missing).
 */

const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const REPO = path.resolve(__dirname, '..');
const MANIFEST = path.join(REPO, 'app', 'src', 'main', 'AndroidManifest.xml');
const WATCHFACE_XML = path.join(REPO, 'app', 'src', 'main', 'res', 'raw', 'watchface.xml');
const RES_DIR = path.join(REPO, 'app', 'src', 'main', 'res', 'drawable-nodpi');
const APK = path.join(REPO, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
const PKG = 'com.activeanalog.watchface';

const SHARP_CACHE =
  'C:/Users/sasan/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/sharp';

/* ------------------------- tiny counting helpers ------------------------- */
let passCount = 0;
let skipCount = 0;
let failCount = 0;

function note(t, msg) {
  if (typeof t.diagnostic === 'function') t.diagnostic(msg);
  else console.log(`  note: ${msg}`);
}

function skipTest(t, msg) {
  t.__countedSkip = true;
  skipCount += 1;
  console.warn(`\n*** SKIPPED: ${msg} ***`);
  t.skip(msg);
}

/** Wrap a test so our own pass/fail counters stay in sync with node:test. */
function counted(name, fn) {
  test(name, (t) => {
    let result;
    try {
      result = fn(t);
    } catch (e) {
      failCount += 1;
      throw e;
    }
    if (result && typeof result.then === 'function') {
      return result.then(
        () => { if (!t.__countedSkip) passCount += 1; },
        (e) => { failCount += 1; throw e; }
      );
    }
    if (!t.__countedSkip) passCount += 1;
  });
}

/** Load sharp: local node_modules first, then the Codex runtime cache. */
function resolveSharp() {
  try {
    return require('sharp');
  } catch (_) {
    try {
      return require(SHARP_CACHE);
    } catch (_) {
      return null;
    }
  }
}

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function expressionRe(source) {
  // Anchored with the closing bracket so [DAY] cannot match [DAY_OF_WEEK_S].
  return new RegExp('expression="\\s*' + escapeRegex(source) + '\\s*"');
}

after(() => {
  console.log('\n--- ActiveAnalog unit test summary ---');
  console.log(`pass=${passCount} skip=${skipCount} fail=${failCount} (total=${passCount + skipCount + failCount})`);
  if (skipCount > 0) {
    console.log(`NOTE: ${skipCount} test(s) were SKIPPED - see "*** SKIPPED" lines above.`);
  }
});

/* ================================ A. Manifest ============================ */

counted('manifest: declares android:hasCode="false" and watch hardware feature', () => {
  const xml = fs.readFileSync(MANIFEST, 'utf8');
  assert.match(xml, /android:hasCode="false"/,
    'application must declare android:hasCode="false"');
  assert.match(xml, /android\.hardware\.type\.watch/,
    'manifest must declare the android.hardware.type.watch feature');
});

counted('manifest: WFF v2 format version property has value 2', () => {
  const xml = fs.readFileSync(MANIFEST, 'utf8');
  assert.match(xml, /<property\b/i, 'expected a WFF v2 <property> element (not <meta-data>)');
  assert.match(
    xml,
    /name="com\.google\.wear\.watchface\.format\.version"\s+android:value="2"/,
    'expected format.version property with value "2" (any whitespace between attributes)'
  );
});

/* =========================== B. Watch face XML =========================== */

counted('watchface.xml: is well-formed XML', (t) => {
  const xml = fs.readFileSync(WATCHFACE_XML, 'utf8');
  const cmd = `[xml](Get-Content -Raw '${WATCHFACE_XML}') | Out-Null; 'ok'`;
  const r = spawnSync('powershell', ['-NoProfile', '-Command', cmd], {
    encoding: 'utf8',
    windowsHide: true,
  });

  if (r.error && r.error.code === 'ENOENT') {
    // PowerShell unavailable: fall back to a modest structural assertion.
    note(t, 'PowerShell unavailable; using structural well-formedness fallback');
    assert.match(xml, /^\s*<\?xml\s+version=/, 'missing XML declaration');
    const open = (xml.match(/<WatchFace\b/g) || []).length;
    const close = (xml.match(/<\/WatchFace>/g) || []).length;
    assert.equal(open, 1, 'expected exactly one <WatchFace> root');
    assert.equal(close, 1, 'expected exactly one </WatchFace> close tag');
    assert.match(xml, /<\/Scene>/, 'missing </Scene>');
    assert.match(xml, /<\/WatchFace>\s*$/, 'XML does not end with </WatchFace>');
    return;
  }

  assert.equal(r.status, 0, `PowerShell XML parse failed: ${(r.stderr || '').trim()}`);
  assert.match(r.stdout || '', /ok/, 'PowerShell parse did not report "ok"');
});

counted('watchface.xml: declares a 450x450 surface on the root WatchFace element', () => {
  const xml = fs.readFileSync(WATCHFACE_XML, 'utf8');
  const widthThenHeight = /<WatchFace\b[^>]*width="450"[^>]*height="450"/.test(xml);
  const heightThenWidth = /<WatchFace\b[^>]*height="450"[^>]*width="450"/.test(xml);
  assert.ok(widthThenHeight || heightThenWidth,
    'expected <WatchFace width="450" height="450"> (width/height are on the ROOT, not <Scene>)');
});

counted('watchface.xml: declares a Scene element', () => {
  const xml = fs.readFileSync(WATCHFACE_XML, 'utf8');
  assert.match(xml, /<Scene\b/, 'expected a <Scene> element');
});

counted('watchface.xml: binds all required WFF data sources', () => {
  /*
   * Architect decision: time sources are bound implicitly by <AnalogClock>
   * plus <HourHand>/<MinuteHand>/<SecondHand>, which read the device clock.
   * WFF v2 documents exactly this analog form; [HOUR_0_11_Z]/[MINUTE]/
   * [SECOND] do NOT need explicit expression= parameters here. Smooth sweep
   * is declared by <Sweep frequency="15"/> inside <SecondHand>.
   * The four non-time sources below remain strictly explicit.
   */
  const xml = fs.readFileSync(WATCHFACE_XML, 'utf8');

  // Non-time sources are now inline text bindings inside <Font> elements
  // (the WFF v2 text-content form), not expression= attributes.
  const sources = [
    '[DAY_OF_WEEK_S]',
    '[MONTH_S]',
    '[DAY_Z]',
  ];
  for (const source of sources) {
    assert.ok(xml.includes(source), `missing inline data binding for ${source}`);
  }

  // The hardcoded [STEP_COUNT] text was replaced by a real ComplicationSlot.
  assert.ok(!/\[\s*STEP_COUNT\s*\]/.test(xml),
    'raw [STEP_COUNT] text binding must be replaced by a ComplicationSlot');
  assert.match(xml, /defaultSystemProvider="STEP_COUNT"/,
    'expected a ComplicationSlot whose default provider is STEP_COUNT');

  // Time sources: implicit analog-clock binding instead of expression= params.
  const analogClock = xml.match(/<AnalogClock\b[^>]*>[\s\S]*?<\/AnalogClock>/);
  assert.ok(analogClock, 'expected an <AnalogClock>...</AnalogClock> block');
  for (const hand of ['HourHand', 'MinuteHand', 'SecondHand']) {
    assert.match(analogClock[0], new RegExp('<' + hand + '\\b'),
      `<AnalogClock> must contain <${hand}> to bind time implicitly`);
  }
  // pivotX/pivotY are asserted on each hand in the dedicated hand test above.

  const secondHand = analogClock[0].match(/<SecondHand\b[^>]*>[\s\S]*?<\/SecondHand>/);
  assert.ok(secondHand, 'expected <SecondHand>...</SecondHand> inside <AnalogClock>');
  const sweep = secondHand[0].match(/<Sweep\s+([^>]*?)\s*\/?>/);
  assert.ok(sweep, 'expected <Sweep> inside <SecondHand>');
  const freq = sweep[1].match(/frequency="(\d+)"/);
  if (freq) {
    const value = Number(freq[1]);
    assert.ok(Number.isFinite(value) && value <= 15,
      `implicit sweep frequency ${freq[1]} must be <= 15`);
  } else {
    assert.match(sweep[1], /SYNC_TO_DEVICE/,
      'expected <Sweep frequency="N"> with N <= 15 or SYNC_TO_DEVICE');
  }

  console.log('note: [HOUR_0_11_Z]/[MINUTE]/[SECOND] are bound implicitly via AnalogClock (WFF v2 analog form); smooth sweep via <Sweep frequency="15"/>');
});

counted('watchface.xml: AnalogClock has all three hands pivoted at 0.5/0.5', () => {
  const xml = fs.readFileSync(WATCHFACE_XML, 'utf8');
  assert.match(xml, /<AnalogClock\b/, 'expected an <AnalogClock> element');
  for (const hand of ['HourHand', 'MinuteHand', 'SecondHand']) {
    const m = xml.match(new RegExp('<' + hand + '\\b[^>]*>'));
    assert.ok(m, `expected <${hand}>`);
    assert.match(m[0], /pivotX="0\.5"/, `<${hand}> must set pivotX="0.5"`);
    assert.match(m[0], /pivotY="0\.5"/, `<${hand}> must set pivotY="0.5"`);
  }
});

counted('watchface.xml: declares a smooth sweep with frequency <= 15', () => {
  const xml = fs.readFileSync(WATCHFACE_XML, 'utf8');
  const sweep = xml.match(/<Sweep\s+frequency="(\d+)"/);
  if (sweep) {
    const freq = Number(sweep[1]);
    assert.ok(Number.isFinite(freq) && freq <= 15,
      `sweep frequency ${sweep[1]} must be <= 15`);
  } else {
    assert.match(xml, /SYNC_TO_DEVICE/,
      'expected <Sweep frequency="N"> with N <= 15 or literal SYNC_TO_DEVICE');
  }
});

counted('watchface.xml: SecondHand hides itself in AMBIENT via alpha=0', () => {
  const xml = fs.readFileSync(WATCHFACE_XML, 'utf8');
  assert.match(xml, /<Variant\s+mode="AMBIENT"/, 'expected at least one AMBIENT variant');
  const block = xml.match(/<SecondHand\b[^>]*>[\s\S]*?<\/SecondHand>/);
  assert.ok(block, 'expected a <SecondHand>...</SecondHand> block to inspect');
  assert.match(block[0], /mode="AMBIENT"/, 'SecondHand must have an AMBIENT variant');
  assert.match(block[0], /target="alpha"/, 'SecondHand AMBIENT variant must target alpha');
  assert.match(block[0], /value="0"/, 'SecondHand AMBIENT variant must set value="0"');
});

counted('watchface.xml: day-of-month color uses red #FFE53935', () => {
  const xml = fs.readFileSync(WATCHFACE_XML, 'utf8');
  assert.match(xml, /#FF?E53935/i, 'expected red color #FFE53935 (or #E53935)');
});

counted('watchface.xml: defines a customizable ComplicationSlot with slotId="1"', (t) => {
  const xml = fs.readFileSync(WATCHFACE_XML, 'utf8');
  const m = xml.match(/<ComplicationSlot\b[^>]*>/);
  assert.ok(m, 'expected a <ComplicationSlot> element');
  const tag = m[0];
  assert.match(tag, /slotId="1"/, 'ComplicationSlot must declare slotId="1"');
  assert.match(tag, /isCustomizable="TRUE"/, 'ComplicationSlot must be customizable');
  assert.match(tag, /x="171"/, 'ComplicationSlot x must be 171');
  assert.match(tag, /y="268"/, 'ComplicationSlot y must be 268');
  assert.match(tag, /width="108"/, 'ComplicationSlot width must be 108');
  assert.match(tag, /height="108"/, 'ComplicationSlot height must be 108');
  const typesAttr = tag.match(/supportedTypes="([^"]*)"/);
  assert.ok(typesAttr, 'ComplicationSlot must declare supportedTypes');
  const types = typesAttr[1].split(/\s+/);
  for (const t of ['SHORT_TEXT', 'RANGED_VALUE', 'SMALL_IMAGE', 'EMPTY']) {
    assert.ok(types.includes(t), `supportedTypes must include ${t}; got "${typesAttr[1]}"`);
  }
  assert.match(xml, /<BoundingOval\b/, 'slot must declare a <BoundingOval>');
  assert.match(xml, /defaultSystemProvider="STEP_COUNT"/, 'default provider must be STEP_COUNT');
  assert.match(xml, /<Complication\s+type="SHORT_TEXT"/, 'expected a SHORT_TEXT layout');
  assert.match(xml, /\[COMPLICATION\.TEXT\]/, 'expected a [COMPLICATION.TEXT] binding');
  const scene = xml.match(/<Scene\b[^>]*>[\s\S]*<\/Scene>/);
  assert.ok(scene, 'expected a <Scene> block');
  assert.ok(scene[0].indexOf('<ComplicationSlot') < scene[0].indexOf('<AnalogClock'),
    'ComplicationSlot must be declared before <AnalogClock>');
});

counted('watchface.xml: Energy Score complication supports SHORT_TEXT, RANGED_VALUE and SMALL_IMAGE with matching renderers', (t) => {
  const xml = fs.readFileSync(WATCHFACE_XML, 'utf8');
  
  // Extract the ComplicationSlot block
  const slotMatch = xml.match(/<ComplicationSlot\b[^>]*>[\s\S]*?<\/ComplicationSlot>/);
  assert.ok(slotMatch, 'expected a <ComplicationSlot> block');
  const slotTag = slotMatch[0];
  
  // Assert supportedTypes contains all four types
  const openTag = slotTag.match(/<ComplicationSlot\b[^>]*>/)[0];
  const st = openTag.match(/supportedTypes="([^"]*)"/)[1].split(/\s+/);
  for (const t of ['SHORT_TEXT', 'RANGED_VALUE', 'SMALL_IMAGE', 'EMPTY']) {
    assert.ok(st.includes(t), `supportedTypes must include ${t}; got "${st.join(' ')}"`);
  }
  
  // Assert isCustomizable="TRUE" on the slot tag
  assert.match(slotTag, /isCustomizable="TRUE"/, 'ComplicationSlot must be customizable');
  
  // Assert a <Complication type="SHORT_TEXT"> renderer exists and binds [COMPLICATION.TEXT]
  assert.match(xml, /<Complication\s+type="SHORT_TEXT"[^>]*>/, 'expected a SHORT_TEXT complication');
  assert.match(xml, /\[COMPLICATION\.TEXT\]/, 'expected a [COMPLICATION.TEXT] binding');
  
  // Assert a <Complication type="RANGED_VALUE"> renderer exists and binds ALL of the required parameters
  const rangedMatch = xml.match(/<Complication\s+type="RANGED_VALUE"[^>]*>[\s\S]*?<\/Complication>/);
  assert.ok(rangedMatch, 'expected a RANGED_VALUE complication');
  const rangedBlock = rangedMatch[0];
  assert.match(rangedBlock, /\[COMPLICATION\.RANGED_VALUE_VALUE\]/, 
    'RANGED_VALUE must bind [COMPLICATION.RANGED_VALUE_VALUE]');
  assert.match(rangedBlock, /\[COMPLICATION\.RANGED_VALUE_MIN\]/, 
    'RANGED_VALUE must bind [COMPLICATION.RANGED_VALUE_MIN]');
  assert.match(rangedBlock, /\[COMPLICATION\.RANGED_VALUE_MAX\]/, 
    'RANGED_VALUE must bind [COMPLICATION.RANGED_VALUE_MAX]');
  
  // Assert a <Complication type="SMALL_IMAGE"> renderer exists and binds [COMPLICATION.SMALL_IMAGE]
  assert.match(xml, /<Complication\s+type="SMALL_IMAGE"[^>]*>/, 'expected a SMALL_IMAGE complication');
  assert.match(xml, /\[COMPLICATION\.SMALL_IMAGE\]/, 'expected a [COMPLICATION.SMALL_IMAGE] binding');
  
  // Regression guard: red date color #FFE53935 is still present
  assert.match(xml, /#FF?E53935/i, 'expected red color #FFE53935 (or #E53935)');
  
  // Regression guard: geometry attributes are preserved
  assert.match(slotTag, /width="108"/, 'ComplicationSlot width must be 108');
  assert.match(slotTag, /height="108"/, 'ComplicationSlot height must be 108');
  assert.match(slotTag, /x="171"/, 'ComplicationSlot x must be 171');
  assert.match(slotTag, /y="268"/, 'ComplicationSlot y must be 268');
});

counted('watchface.xml: date rows are centered on x=225 with font sizes 20 and 22', () => {
  const xml = fs.readFileSync(WATCHFACE_XML, 'utf8');
  const rows = Array.from(xml.matchAll(/<PartText\b([^>]*)>/g)).map((m) => m[1]);
  const centered = rows.filter((attrs) => {
    const xm = attrs.match(/x="(\d+)"/);
    const wm = attrs.match(/width="(\d+)"/);
    if (!xm || !wm) return false;
    return Math.abs((Number(xm[1]) + Number(wm[1]) / 2) - 225) <= 5;
  });
  assert.ok(centered.length >= 2,
    `expected at least two date rows centered on x=225, found ${centered.length}`);
  assert.match(xml, /\[DAY_OF_WEEK_S\]/, 'weekday row must bind [DAY_OF_WEEK_S]');
  assert.match(xml, /\[MONTH_S\]/, 'month row must bind [MONTH_S]');
  assert.match(xml, /size="20"/, 'weekday row font size must be 20');
  assert.match(xml, /size="22"/, 'month/day row font size must be 22');
});

/* ================================ C. Assets ============================== */

counted('assets: four PNGs are 450x450 and the three hands have transparent corners', async (t) => {
  const sharp = resolveSharp();
  if (!sharp) {
    console.warn('\n*** SKIPPED: sharp unavailable ***');
    console.warn('Tried require("sharp") and the Codex runtime cache:');
    console.warn(`  ${SHARP_CACHE}`);
    skipTest(t, 'sharp unavailable (local node_modules and Codex cache both failed)');
    return; // t.skip() does not abort the body - stop here.
  }

  const files = ['dial_bg.png', 'hand_hour.png', 'hand_minute.png', 'hand_second.png'];
  for (const name of files) {
    const p = path.join(RES_DIR, name);
    assert.ok(fs.existsSync(p), `missing asset ${name}`);
    const meta = await sharp(p).metadata();
    assert.equal(meta.width, 450, `${name} width must be 450`);
    assert.equal(meta.height, 450, `${name} height must be 450`);
    assert.equal(meta.format, 'png', `${name} must be a PNG`);
  }

  const hands = ['hand_hour.png', 'hand_minute.png', 'hand_second.png'];
  for (const name of hands) {
    const p = path.join(RES_DIR, name);
    const { data, info } = await sharp(p)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });

    assert.equal(info.channels, 4, `${name} raw buffer must have 4 channels`);
    const alphaAt = (x, y) => data[y * info.width * info.channels + x * info.channels + 3];
    const corners = [
      [0, 0],
      [449, 0],
      [0, 449],
      [449, 449],
    ];
    for (const [x, y] of corners) {
      assert.equal(alphaAt(x, y), 0,
        `${name} corner (${x},${y}) must be fully transparent (alpha 0)`);
    }
  }
});

/* ============================= D. APK + aapt2 ============================ */

counted('apk: debug APK exists (>50 KB) and aapt2 badging reports the package', (t) => {
  if (!fs.existsSync(APK)) {
    // Only mutating operation in the suite; explicitly mandated by the spec.
    console.log('APK missing - running .\\gradlew.bat assembleDebug (may take a while)...');
    const build = spawnSync(path.join(REPO, 'gradlew.bat'), ['assembleDebug'], {
      cwd: REPO,
      shell: true,
      encoding: 'utf8',
      timeout: 600000,
      windowsHide: true,
    });
    assert.equal(build.status, 0,
      `assembleDebug failed (status=${build.status}): ${(build.stderr || '').trim()}`);
  }

  assert.ok(fs.existsSync(APK), `expected APK at ${APK}`);
  const size = fs.statSync(APK).size;
  assert.ok(size > 50000, `APK size ${size} bytes must be > 50000 bytes`);

  const sdk = process.env.ANDROID_HOME || 'C:\\Users\\sasan\\AppData\\Local\\Android\\Sdk';
  const aapt2 = path.join(sdk, 'build-tools', '34.0.0', 'aapt2.exe');
  if (!fs.existsSync(aapt2)) {
    console.warn('\n*** SKIPPED: aapt2 unavailable ***');
    skipTest(t, `aapt2 not found at ${aapt2}`);
    return;
  }

  let dump = spawnSync(aapt2, ['dump', 'badging', APK], {
    encoding: 'utf8',
    windowsHide: true,
  });
  let out = (dump.stdout || '') + (dump.stderr || '');

  // Some aapt2 builds do not implement `dump badging`; fall back to packagename.
  if (!out.includes(PKG)) {
    const fallback = spawnSync(aapt2, ['dump', 'packagename', APK], {
      encoding: 'utf8',
      windowsHide: true,
    });
    out += (fallback.stdout || '') + (fallback.stderr || '');
  }
  assert.match(out, new RegExp(PKG.replace(/\./g, '\\.')),
    `aapt2 dump must report ${PKG}; got: ${out.trim().slice(0, 300)}`);
});

counted('watch_face_info.xml: declares Editable=true so Wear OS shows the Edit button', () => {
  const info = path.join(REPO, 'app', 'src', 'main', 'res', 'xml', 'watch_face_info.xml');
  assert.ok(fs.existsSync(info), 'missing watch_face_info.xml');
  const xml = fs.readFileSync(info, 'utf8');
  assert.match(xml, /<Editable\s+value="true"\s*\/?>/,
    'watch_face_info.xml must declare Editable value="true"; the WFF default is false and hides the Edit button');
  assert.match(xml, /<Preview\s+value="[^"]+"\s*\/?>/, 'watch_face_info.xml must keep a Preview element');
});
