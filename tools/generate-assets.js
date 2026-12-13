'use strict';
const fs = require('fs');
const path = require('path');

let sharp;
try { sharp = require('sharp'); } catch (_) {
  sharp = require('C:/Users/sasan/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/sharp');
}

const SIZE = 450, C = 225, D = Math.PI / 180;
const resDir = path.join(__dirname, '..', 'app', 'src', 'main', 'res', 'drawable-nodpi');
const prevDir = path.join(__dirname, '..', 'previews');
fs.mkdirSync(resDir, { recursive: true });
fs.mkdirSync(prevDir, { recursive: true });

const OPEN = '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="450" height="450" viewBox="0 0 450 450">';
const f = (n) => Number(n).toFixed(2);
const pt = (r, a) => [C + r * Math.sin(a * D), C - r * Math.cos(a * D)];

function tickRing() {
  let s = '';
  for (let i = 0; i < 60; i++) {
    const a = i * 6;
    const r1 = 196, r2 = i % 5 === 0 ? 205 : 201;
    const p1 = pt(r1, a), p2 = pt(r2, a);
    s += '<line x1="' + f(p1[0]) + '" y1="' + f(p1[1]) + '" x2="' + f(p2[0]) + '" y2="' + f(p2[1]) + '" stroke="#6E747A" stroke-width="' + (i % 5 === 0 ? 1.4 : 0.9) + '" stroke-linecap="round"/>';
  }
  return s;
}

function batons() {
  let s = '';
  const hours = [1, 2, 4, 5, 6, 7, 8, 10, 11];
  for (let k = 0; k < hours.length; k++) {
    const h = hours[k];
    const len = h === 6 ? 12 : 22;
    const p1 = pt(198, h * 30), p2 = pt(198 - len, h * 30);
    s += '<line x1="' + f(p1[0]) + '" y1="' + f(p1[1]) + '" x2="' + f(p2[0]) + '" y2="' + f(p2[1]) + '" stroke="#C8CCD0" stroke-width="2.5" stroke-linecap="butt"/>';
  }
  return s;
}

function bezelNumerals() {
  let s = '';
  const labels = ['10', '20', '30', '40', '50'];
  const hours = [2, 4, 6, 8, 10];
  for (let k = 0; k < hours.length; k++) {
    const p = pt(203, hours[k] * 30);
    s += '<text x="' + f(p[0]) + '" y="' + f(p[1]) + '" font-size="9" font-family="Helvetica,Arial,sans-serif" fill="#8A9096" text-anchor="middle" dominant-baseline="central">' + labels[k] + '</text>';
  }
  return s;
}

function subdial() {
  const cx = 225, cy = 315, R = 52;
  let s = '<circle cx="' + cx + '" cy="' + cy + '" r="' + R + '" fill="none" stroke="#5A5E63" stroke-width="2"/>';
  for (let i = 0; i < 36; i++) {
    const a = i * 10;
    const x1 = cx + 44 * Math.sin(a * D), y1 = cy - 44 * Math.cos(a * D);
    const x2 = cx + 50 * Math.sin(a * D), y2 = cy - 50 * Math.cos(a * D);
    s += '<line x1="' + f(x1) + '" y1="' + f(y1) + '" x2="' + f(x2) + '" y2="' + f(y2) + '" stroke="#5A5E63" stroke-width="1"/>';
  }
  s += '<g stroke="#F5F7FA" stroke-width="1.6" fill="none" stroke-linecap="round">';
  s += '<circle cx="226" cy="285" r="2.4" fill="#F5F7FA" stroke="none"/>';
  s += '<line x1="225" y1="288.5" x2="223.5" y2="295"/>';
  s += '<line x1="223.5" y1="295" x2="219.5" y2="301.5"/>';
  s += '<line x1="223.5" y1="295" x2="227.5" y2="301"/>';
  s += '<line x1="224.6" y1="291" x2="228.6" y2="294.5"/>';
  s += '<line x1="224.6" y1="291" x2="220.4" y2="294.5"/>';
  s += '</g>';
  return s;
}

function dialSvg() {
  return OPEN
    + '<rect x="0" y="0" width="450" height="450" fill="#0B0B0D"/>'
    + '<circle cx="225" cy="225" r="223" fill="#0B0B0D"/>'
    + '<circle cx="225" cy="225" r="218.5" fill="none" stroke="#9AA0A6" stroke-width="13" opacity="0.85"/>'
    + '<circle cx="225" cy="225" r="212" fill="none" stroke="#4A4E52" stroke-width="1"/>'
    + '<polygon points="219,212 231,212 225,223" fill="#0B0B0D"/>'
    + bezelNumerals()
    + tickRing()
    + batons()
    + '<g font-family="Times New Roman,Georgia,serif" font-size="26" font-weight="300" fill="#C8CCD0" text-anchor="middle" dominant-baseline="central" letter-spacing="1">'
    + '<text x="225" y="62">XII</text>'
    + '<text x="382" y="225">III</text>'
    + '<text x="68" y="225">IX</text>'
    + '</g>'
    + subdial()
    + '</svg>';
}

function handSvg(w, reach, tail, r) {
  const top = C - reach, h = reach + tail;
  return OPEN
    + '<rect x="' + (C - w / 2) + '" y="' + top + '" width="' + w + '" height="' + h + '" rx="' + r + '" fill="#F5F7FA" stroke="#B0B5BA" stroke-width="1.5"/>'
    + '</svg>';
}

function secondSvg() {
  return OPEN
    + '<line x1="225" y1="' + (C - 175) + '" x2="225" y2="' + (C + 38) + '" stroke="#D32F2F" stroke-width="2" stroke-linecap="round"/>'
    + '<circle cx="225" cy="225" r="6" fill="#D32F2F"/>'
    + '<circle cx="225" cy="225" r="3" fill="#FFFFFF"/>'
    + '</svg>';
}

async function layer(pngName, deg) {
  const href = 'data:image/png;base64,' + fs.readFileSync(path.join(resDir, pngName)).toString('base64');
  const svg = OPEN + '<g transform="rotate(' + deg + ' 225 225)"><image x="0" y="0" width="450" height="450" xlink:href="' + href + '"/></g></svg>';
  return sharp(Buffer.from(svg)).resize(SIZE, SIZE).png().toBuffer();
}

async function buildPreview() {
  const dial = await sharp(path.join(resDir, 'dial_bg.png')).resize(SIZE, SIZE).png().toBuffer();
  const hh = await layer('hand_hour.png', 305);
  const mm = await layer('hand_minute.png', 60);
  const ss = await layer('hand_second.png', 210);
  const overlay = OPEN
    + '<g font-family="Helvetica,Arial,sans-serif" text-anchor="middle" dominant-baseline="central">'
    + '<text x="200" y="120" font-size="16" fill="#B8BCC0">THU</text>'
    + '<text x="172" y="151" font-size="17" fill="#B8BCC0" text-anchor="end">FEB</text>'
    + '<text x="182" y="151" font-size="17" fill="#E53935" text-anchor="start">08</text>'
    + '<text x="225" y="333" font-size="18" fill="#E8EAED">92</text>'
    + '</g></svg>';
  const ov = await sharp(Buffer.from(overlay)).resize(SIZE, SIZE).png().toBuffer();
  await sharp(dial)
    .composite([{ input: hh }, { input: mm }, { input: ss }, { input: ov }])
    .flatten({ background: '#0B0B0D' })
    .png()
    .toFile(path.join(prevDir, 'preview.png'));
  fs.copyFileSync(path.join(prevDir, 'preview.png'), path.join(resDir, 'preview.png'));
}

(async () => {
  await sharp(Buffer.from(dialSvg())).resize(SIZE, SIZE).png().toFile(path.join(resDir, 'dial_bg.png'));
  await sharp(Buffer.from(handSvg(6, 115, 18, 3))).resize(SIZE, SIZE).png().toFile(path.join(resDir, 'hand_hour.png'));
  await sharp(Buffer.from(handSvg(5, 162, 22, 2.5))).resize(SIZE, SIZE).png().toFile(path.join(resDir, 'hand_minute.png'));
  await sharp(Buffer.from(secondSvg())).resize(SIZE, SIZE).png().toFile(path.join(resDir, 'hand_second.png'));
  await buildPreview();
  for (const p of ['dial_bg.png', 'hand_hour.png', 'hand_minute.png', 'hand_second.png', 'preview.png']) {
    const m = await sharp(path.join(resDir, p)).metadata();
    console.log(p, m.width + 'x' + m.height);
  }
  console.log('DONE');
})();
