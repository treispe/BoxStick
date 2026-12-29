"use strict";
/* BoxStick's window: shows what the radio does and what the game gets, and sends commands back. */
const KEY = location.hash.slice(1), $ = (q, e = document) => e.querySelector(q), $$ = (q, e = document) => [...e.querySelectorAll(q)];
let S = {}, I = null, page = "live", still = 0, who = null, edit = null, wizStep = null;
const esc = t => String(t ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const cap = t => t[0].toUpperCase() + t.slice(1), pc = v => Math.round(v * 100) + "%", uniq = a => [...new Set(a)];
const COL = { text: "#F3F2EF", soft: "#A3ABB5", line: "#3A434D", hot: "#E8263F", grey: "#A9B2BC" };

async function act(name, args = {}) {
  let r;
  try { r = await (await fetch("/do", { method: "POST", headers: { "X-Key": KEY }, body: JSON.stringify({ do: name, ...args }) })).json(); }
  catch { toast("BoxStick doesn't answer", "bad"); return {}; }
  if (r.error) toast(cap(r.error), "bad");
  if (r.info) { I = r.info; const old = R?.id; useRadio(I.radio); if (old && old !== R.id && page === "live" && !busy()) draw(); }
  return r;
}
let toastT;
function toast(t, kind = "ok") {
  const e = $("#toast"); e.textContent = t; e.className = "on " + kind;
  clearTimeout(toastT); toastT = setTimeout(() => (e.className = kind), 3400);
}
async function listen() {
  let no = -1, ver = null, msg = null;
  for (;;) {
    try {
      const r = await fetch("/state?after=" + no, { headers: { "X-Key": KEY } });
      if (!r.ok) throw 0;
      S = await r.json(); no = S.no; still = 0;
    } catch { if (++still > 10) return gone(); await new Promise(f => setTimeout(f, 400)); continue; }
    if (!S.alive) return gone();
    if (S.ver === undefined) continue;
    if (S.ver !== ver) { ver = S.ver; await act("info"); if (!busy()) draw(); }
    if (S.message && S.message.id !== msg) { msg = S.message.id; if (Date.now() / 1000 - msg < 5) toast(S.message.text, S.message.kind); }
    try { paint(); } catch (e) { console.error(e); }
    if (document.hidden) await new Promise(f => setTimeout(f, 300));
  }
}
const busy = () => edit || busyPick || $("#page")?.contains(document.activeElement) && /range|text/.test(document.activeElement.type);
function gone() { document.body.innerHTML = `<div style="grid-column:1/-1;display:grid;place-content:center;text-align:center;height:100vh"><h1>BoxStick has stopped</h1><p>Start it again with start.bat. You can close this window.</p></div>`; }

/* ---- what is where */
const AX = ["Left joystick, sideways", "Left joystick, forward and back", "Right joystick, forward and back", "Right joystick, sideways"];
const IDS = { SA: [1, 2, 24], SB: [3, 5, 4], SC: [6, 8, 7], SD: [9, 10, 25], SE: [11, 12, 26], SF: [13, 14, 27], SG: [28, 29, 30], SH: [31, 32, 33], ...Object.fromEntries([1, 2, 3, 4, 5, 6].map(i => ["SW" + i, [null, 33 + i, null]])), ...Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8].map(i => ["TR" + i, [null, 39 + i, null]])) };
const TRIM = ["Left trim, left", "Left trim, right", "Left trim, down", "Left trim, up", "Right trim, down", "Right trim, up", "Right trim, left", "Right trim, right"];
let DIAL = []; const isDial = k => DIAL.includes(k), dialOf = b => b.src_type === "axis" ? DIAL[b.src_index - 4] : undefined, one = k => /^(SW|TR)/.test(k);
const sends = k => !R.more || (isDial(k) ? !!I.sends?.dials.includes(k) : k.startsWith("SW") ? !R.more.six || !!I.sends?.six : k.startsWith("TR") ? !!I.sends?.trims.includes(k) : true);
const latch = k => !!R.more?.six && k?.startsWith("SW");           // the small buttons in a row stay chosen until another one is pressed
const STAYS = ["SA", "SD", "SE"];                          // springs back on some radios; there a press turns it on, the next one off
let RADIOS = [], R = null, SW = {};
function useRadio(id) {
  if (R?.id === id) return; R = RADIOS.find(r => r.id === id) || RADIOS[0]; SW = {}; DIAL = (R.more?.dials || []).map(q => q[0]);
  for (const [k, d] of Object.entries(R.sw).sort()) { const [a, b, m] = IDS[k]; SW[k] = d.spring ? (STAYS.includes(k) ? { [a]: "off", [b]: "on" } : { [a]: "free", [b]: "pressed" }) : d.k === "pad" || (d.k === "button" && d.n === 2) ? { [a]: "out", [b]: "pressed in" } : d.n === 3 ? { [a]: "up", [m]: "middle", [b]: "down" } : { [a]: k === "SD" ? "normal" : "back", [b]: "flipped" }; }
  if (R.more?.trims) for (let i = 1; i < 9; i++) SW["TR" + i] = { [39 + i]: "pressed" };
  if (R.more?.six || R.plan.some(q => q[1] === "SW1")) for (let i = 1; i < 7; i++) SW["SW" + i] = { [33 + i]: "pressed" };
}
const posOf = k => R.sw[k]?.n === 3 ? [IDS[k][0], IDS[k][2], IDS[k][1]] : one(k) ? [IDS[k][1]] : [IDS[k][0], IDS[k][1]];
const springs = k => one(k) || !!R.sw[k]?.spring, press = k => springs(k) || R.sw[k]?.k !== "lever";
const swName = k => k.startsWith("SW") ? "Button " + k[2] : k.startsWith("TR") ? TRIM[k[2] - 1] : k, home = i => Object.keys(IDS).find(k => IDS[k].includes(i));
const swOf = i => Object.keys(SW).find(k => SW[k][i]);
const srcName = b => b.src_type === "axis" ? AX[b.src_index] || (dialOf(b) && dialWord(dialOf(b)) + " " + dialOf(b)) || "Axis " + b.src_index : swOf(b.src_index) ? `${swName(swOf(b.src_index))} ${SW[swOf(b.src_index)][b.src_index]}` : home(b.src_index) ? swName(home(b.src_index)) + " (not on the " + R.name + ")" : "Button " + (b.src_index > 63 ? b.src_index - 64 : b.src_index);
const XN = { LeftX: "left stick, sideways", LeftY: "left stick, up and down", RightX: "right stick, sideways", RightY: "right stick, up and down", LT: "left trigger", RT: "right trigger" };
const SETS = { camera: "Camera speed", sens: "Joystick sensitivity" };
const dstName = b => b.dst_kind === "set" ? "changes the " + SETS[b.dst_set].toLowerCase() + " in BoxStick" : b.dst_kind === "key" ? "key " + b.dst_key : b.dst_kind === "mouse" ? { MoveX: "mouse, sideways", MoveY: "mouse, up and down", WheelUp: "mouse wheel up", WheelDown: "mouse wheel down" }[b.dst_mouse] || "mouse " + b.dst_mouse.replace("Button", " button").toLowerCase()
  : b.dst_kind === "axis" ? (I.output === "xbox" ? XN[b.dst_axis] : "vJoy axis " + b.dst_axis) || b.dst_axis : I.output === "xbox" ? "button " + b.dst_xbutton : "vJoy button " + b.dst_button;
const mine = (b, m) => !b.off && !(b.profile && b.profile !== m) && !(b.not_profiles || []).includes(m);
const quiet = b => b.dst_xbutton === "LB" && b.dst_kind === "button" && b.invert;
const has = i => !!S.buttons?.[i];
const allowed = (b, but) => (b.only_if || []).every(i => i === but || has(i)) && !(b.unless || []).some(i => i !== but && has(i));
const digs = m => I.bindings.some(b => b.mix_with && mine(b, m));          // tracks on one joystick: it works like the excavator
const mlow = id => { const m = I.machines.find(q => q.id === id); return !m ? "" : m.id === "foot" ? "walking controls" : m.added ? m.name : m.name.toLowerCase(); };
const baseOf = id => I.machines.find(m => m.id === id)?.of || id, tops = () => I.machines.filter(m => !m.of);
/* the second row of tabs: what can be on this machine. One that has no controls of its own yet gets a copy when it is clicked */
const sameTool = (a, b) => { a = a.replace(/_/g, ""); b = b.replace(/_/g, ""); return a === b || Math.min(a.length, b.length) > 5 && (a.includes(b) || b.includes(a)); };
function subs(id, how) {
  const b = baseOf(id), V = I.machines.filter(m => m.of === b), L = [...(I.sells?.[b] || [])]; for (const v of V) if (!L.some(t => sameTool(t.id, v.tool))) L.push({ id: v.tool, name: cap(v.tool.replace(/_/g, " ")) }); if (!L.length) return "";
  const at = I.tools?.[b], dot = t => at && (t ? sameTool(at.id, t) : at.first) ? `<i title="On the machine now"></i>` : "";
  return `<div class="seg subs"><button type="button" data-${how}="${b}" class="${id === b ? "on" : ""}">${dot()}${b === "excavator" ? "Digging bucket" : "Without"}</button>${L.map(t => { const v = V.find(q => sameTool(q.tool, t.id)); return v ? `<button type="button" data-${how}="${v.id}" class="${id === v.id ? "on" : ""}">${dot(t.id)}${esc(t.name)}</button>` : `<button type="button" class="addt" data-tool="${b}" data-tname="${esc(t.id)}" data-how="${how}" title="Same controls as the ${esc(mlow(b))} until you click it">${dot(t.id)}+ ${esc(t.name)}</button>`; }).join("")}</div>`;
}
const mname = id => I.machines.find(m => m.id === id)?.name || "All machines";

function axisWords(i) {
  let L = I.bindings.filter(b => b.src_type === "axis" && b.src_index === i && mine(b, S.machine) && (b.layer === "Always" || b.layer === S.layer) && allowed(b));
  if (L.some(b => b.mix_with)) return ["Drive and turn"];
  if (L.some(b => b.dst_axis === "LeftY" && b.dst_kind === "axis")) L = L.filter(b => !["LT", "RT"].includes(b.dst_axis) || b.dst_kind !== "axis");
  return uniq(L.map(b => b.name));
}
function stickLines(side) {
  const a = axisWords(side === "left" ? 1 : 2), b = axisWords(side === "left" ? 0 : 3), L = [];
  if (a[0] === "Drive and turn") return ["Drive and turn", "with both tracks"];
  if (a.length) L.push("↑↓ " + a.join(", ")); if (b.length || (side === "left" && I.bindings.some(q => q.mix_with && mine(q, S.machine) && allowed(q)))) L.push("←→ " + (b.join(", ") || "Turn"));
  return L.length ? L : null;
}
function switchLines(k) {
  const L = [], B = I.bindings.filter(b => mine(b, S.machine) && !quiet(b));
  for (const i of posOf(k)) {
    const n = uniq(B.filter(b => b.src_type === "button" && b.src_index === i && allowed(b, i)).map(b => b.name.replace(/, key .*/, m => m.replace(", key", ", key"))));
    if (n.length) L.push((R.sw[k].n === 3 ? cap(SW[k][i]) + ": " : springs(k) ? "Press: " : press(k) ? "Press in: " : "Flip: ") + n.join(", "));
    if (I.camera_switch?.type === "button" && I.camera_switch.index === i) L.push((R.sw[k].n === 3 ? cap(SW[k][i]) + ": " : springs(k) ? "Press: " : press(k) ? "Press in: " : "Flip: ") + "right joystick", "moves the camera");
  }
  if (k === "SD") {
    const deps = B.filter(b => (b.only_if || []).includes(10)), un = B.filter(b => (b.unless || []).includes(10));
    if (deps.some(b => b.mix_with)) L.push("Normal: dig", "Flipped: drive the tracks");
    else if (deps.length) { const f = q => uniq(q.map(b => b.name.replace(/( left| right| up| down)?(, key .)?$/, "").toLowerCase())).join(", "); L.push("Normal: SC does " + f(un), "Flipped: SC does " + f(deps)); }
  }
  return L.length ? L : null;
}

const trimsOf = k => k === "XL" ? [1, 2, 3, 4] : [5, 6, 7, 8], arrow = i => ["←", "→", "↓", "↑", "↓", "↑", "←", "→"][i - 1];
function extraLines(k) {                                    // the dials, the six small buttons and the trims
  const B = I.bindings.filter(b => mine(b, S.machine) && !quiet(b)), at = i => uniq(B.filter(b => b.src_type === "button" && b.src_index === i && allowed(b, i)).map(b => b.name)).join(", ");
  const L = isDial(k) ? uniq(B.filter(b => dialOf(b) === k).map(b => b.name)) : k[0] === "X" ? trimsOf(k).map(i => [arrow(i), at(39 + i)]).filter(q => q[1]).map(q => q.join(" ")) : [at(33 + +k[2])].filter(Boolean);
  const ok = k[0] === "X" ? trimsOf(k).some(i => sends("TR" + i)) : sends(k);
  if (isDial(k) && L.length > 1 && L.every(n => /^Range \d$/.test(n))) L.splice(0, 9, "Speed range"); if (isDial(k) && L.length === 2 && baseName(L[0]) === baseName(L[1])) L.splice(0, 2, baseName(L[0]));
  return ok ? (L.length ? L : k.startsWith("SW") ? ["Nothing yet"] : null) : k[0] === "X" ? [...L, "Not sent by the radio yet"] : [k.startsWith("SW") ? "Not sent yet" : "Not sent by the radio yet", ...L];
}

const dialWord = k => slides(R, k) ? "Slider" : "Dial";
/* ---- the radio. A plain diagram: every joystick, switch, dial and button is where it is on the real one. */
const title = k => k === "left" ? "Left joystick" : k === "right" ? "Right joystick" : isDial(k) ? dialWord(k) + " " + k : k === "XL" ? "Left trim" : k === "XR" ? "Right trim" : swName(k);
function shape(r) {
  const L = 620 - r.w / 2, E = 620 + r.w / 2, t = r.top, b = r.bot, h = r.hump;
  if (r.body === "box") return `M${L + 160} ${t}H${E - 160}L${E - 107} ${t + 4}Q${E - 7} ${t + 12} ${E - 1} ${t + 102}L${E + 1} ${t + 326} ${E - 7} ${t + 408}Q${E - 15} ${t + 482} ${E - 83} ${t + 492}L${E - 147} ${b}H${L + 147}L${L + 83} ${t + 492}Q${L + 15} ${t + 482} ${L + 7} ${t + 408}L${L - 1} ${t + 326} ${L + 1} ${t + 102}Q${L + 7} ${t + 12} ${L + 107} ${t + 4}Z`;
  if (r.body === "low") return `M${L + 80} ${t}Q620 ${t + 12} ${E - 80} ${t}Q${E - 8} ${t + 8} ${E} ${t + 95}L${E + 14} ${b - 70}Q${E + 10} ${b} ${E - 60} ${b}Q620 ${b - 66} ${L + 60} ${b}Q${L - 10} ${b} ${L - 14} ${b - 70}L${L} ${t + 95}Q${L + 8} ${t + 8} ${L + 80} ${t}Z`;
  if (r.body === "hump") return `M${h[0] + 14} ${h[2]}H${h[1] - 14}Q${h[1]} ${h[2]} ${h[1] + 2} ${h[2] + 16}L${h[1] + 22} ${t}Q${E - 8} ${t + 4} ${E} ${t + 62}L${E + 6} ${b - 80}Q${E - 4} ${b} ${E - 86} ${b}H${L + 86}Q${L + 4} ${b} ${L - 6} ${b - 80}L${L} ${t + 62}Q${L + 8} ${t + 4} ${h[0] - 22} ${t}L${h[0] - 2} ${h[2] + 16}Q${h[0]} ${h[2]} ${h[0] + 14} ${h[2]}Z`;
  const T = h ? 236 : 168, top = h ? `M${h[0] + 10} ${h[2]}H${h[1] - 10}L${h[1] + 2} ${h[2] + 12} ${h[1] + 16} ${T - 14}` : `M${L + 100} ${T - 8}H${E - 100}`;
  return `${top}Q${E - 30} ${T} ${E - 14} ${T + 70}L${E} 440Q${E + 8} 542 ${E - 56} 550 ${E - 98} 552 ${E - 122} 500L${E - 148} 442Q${E - 158} 424 ${E - 182} 424H${L + 182}Q${L + 158} 424 ${L + 148} 442L${L + 122} 500Q${L + 98} 552 ${L + 56} 550 ${L - 8} 542 ${L} 440L${L + 14} ${T + 70}Q${L + 30} ${T} ${h ? h[0] - 16 : L + 100} ${h ? T - 14 : T - 8}${h ? `L${h[0] - 2} ${h[2] + 12}` : ""}Z`;
}
function extraLabels(r) {
  const lab = (k, x, y, w, h, wires, n) => `<g id="lab${k}" data-part="${k}" class="press" tabindex="0" role="button" aria-label="Change ${title(k)}"><rect class="box" x="${x}" y="${y}" width="${w}" height="${h}" rx="7"/>${wires.map(p => `<polyline class="wire" points="${p.map(q => q.join()).join(" ")}"/>`).join("")}<text class="t" x="${x + 12}" y="${y + 25}">${title(k)}</text><g class="lines" data-x="${x + 12}" data-y="${y + 49}" data-w="${n}"></g></g>`;
  const flip = s => ([x, y]) => [s ? 1240 - x : x, y], trims = ["XL", "XR"].map((k, s) => lab(k, s ? 972 : 4, 586, 264, 118, [[[268, 620], [302, 620], [404, 592], [404, 380], [417, 376]].map(flip(s)), [[507, 374], [540, 374], [562, 328]].map(flip(s))], 28));
  const six = r.six.map(([x, y], i) => { const s = i > 2, n = s ? 5 - i : i, X = 107 + i * 206, f = flip(s), c = [478, 492, 506][n], h = [414, 420, 426][n], to = s ? 1240 - X : X, bx = s ? 1240 - x : x; return lab("SW" + (i + 1), 7 + i * 206, 722, 198, 72, [[[bx, y + 8], [bx, h], [c, h], [c, 700 - n * 10], [to, 700 - n * 10], [to, 720]].map(f)], 21); });
  return trims.join("") + six.join("");
}
const spotOf = (r, k) => (r.dials.find(q => q[0] === k) || r.sl?.find(q => q[0] === k) || []).slice(1), slides = (r, k) => !!r.sl?.some(q => q[0] === k);
/* The other radios: what isn't beside the picture goes under it. The lines run behind the screen and the joysticks. */
function extraBoxes(r) {
  const lab = (k, x, y, w, h, wires, n) => `<g id="lab${k}" data-part="${k}" class="press" tabindex="0" role="button" aria-label="Change ${title(k)}"><rect class="box" x="${x}" y="${y}" width="${w}" height="${h}" rx="7"/>${wires.map(p => `<polyline class="wire" points="${p.map(q => q.join()).join(" ")}"/>`).join("")}<text class="t" x="${x + 12}" y="${y + 24}">${title(k)}</text><g class="lines" data-x="${x + 12}" data-y="${y + 46}" data-w="${n}" ${h < 100 ? 'data-n="1"' : ""}></g></g>`;
  const out = [], low = [586, 586];
  for (const [k] of r.more.dials) if (!r.left.includes(k) && !r.right.includes(k)) {
    const [x, y] = spotOf(r, k), s = x < 620 ? 0 : 1, f = ([a, b]) => [s ? 1240 - a : a, b], X = s ? 1240 - x : x, t = low[s], side = slides(r, k); low[s] += 62;
    out.push(lab(k, s ? 972 : 4, t, 264, 58, [(side ? [[268, t + 30], [302, t + 30], [X - 16, y + 40], [X - 6, y + 24]] : [[268, t + 30], [302, t + 30], [X - 14, y + 12]]).map(f)], 28));
  }
  if (r.more.trims) ["XL", "XR"].forEach((k, s) => { const f = ([a, b]) => [s ? 1240 - a : a, b], [p, q, v] = r.more.at; out.push(lab(k, s ? 972 : 4, 586, 264, 118, [[[268, 620], [302, 620], [p[0], 600], [p[0], p[1] + 8]].map(f), [[q[0] + 20, q[1]], [v[0], v[1] + 10]].map(f)], 28)); });
  if (r.six.length) { const L = r.six.map((q, i) => [i, ...q]); L.forEach(([i, x, y]) => { const s = i > 2, n = L.filter(q => q[0] > 2 === s && (s ? q[1] > x : q[1] < x)).length, X = 107 + i * 206; out.push(lab("SW" + (i + 1), 7 + i * 206, 746, 198, 68, [[[x, y + 7], [x, 716 + n * 9], [X, 716 + n * 9], [X, 744]]], 21)); }); }
  return out.join("");
}
const tallOf = r => !r.more ? 596 : r.id === "boxer" ? 800 : r.six.length ? 820 : 712;
function radioSVG(r = R, live = true) {
  const G = 'fill="#2B3239" stroke="#5A6571" stroke-width="1.5"', id = (a, k) => live ? `id="${a}${k}"` : "", part = k => live ? `data-part="${k}" class="press"` : "", ts = r.ts || 1, dir = x => x < 620 ? 1 : -1;
  const gim = (k, [x, y]) => { const q = r.r; return `<g ${part(k)}><circle cx="${x}" cy="${y}" r="${q + 16}" fill="#262C33" stroke="#4B5560" stroke-width="2"/><circle cx="${x}" cy="${y}" r="${q}" fill="url(#well)" stroke="#0B0D0F" stroke-width="3"/>
    <path d="M${x - q + 5} ${y}h${q * .25}M${x + q - 5} ${y}h-${q * .25}M${x} ${y - q + 5}v${q * .25}M${x} ${y + q - 5}v-${q * .25}" stroke="#A9B2BC" stroke-width="2"/><rect x="${x - q * .63}" y="${y - q * .5}" width="${q * 1.26}" height="${q}" rx="6" fill="#14181C" stroke="#3C454E" stroke-width="2"/>
    <line ${id("rod", k)} x1="${x}" y1="${y}" x2="${x}" y2="${y}" stroke="#8D96A1" stroke-width="12" stroke-linecap="round"/><g ${id("knob", k)}><circle cx="${x}" cy="${y}" r="17" fill="url(#cap)" stroke="#0E1013" stroke-width="2"/><circle cx="${x}" cy="${y}" r="12" fill="none" stroke="#2F363D" stroke-width="3" stroke-dasharray="3 3"/><circle ${id("dot", k)} cx="${x}" cy="${y}" r="6" fill="#D9DDE2"/></g></g>`; };
  const ctl = (k, d) => {
    const [x, y] = d.at, name = `<text x="${x}" y="${y + (d.k === "lever" ? 38 : 4.5) * (d.k === "lever" ? ts : 1)}" text-anchor="middle" class="dim" style="font-size:${ts < .9 ? 12 : 14}px;${d.k === "button" ? "fill:#E6E9EC;font-weight:650" : ""}">${k}</text>`;
    if (d.k === "pad") { const s = dir(x), q = v => 620 - s * (620 - v), X = s > 0 ? x : 1240 - x, Y = y, P = `M${q(X - 30)} ${Y + 9}Q${q(X - 6)} ${Y - 4} ${q(X + 28)} ${Y - 6}V${Y - 16}Q${q(X - 12)} ${Y - 14} ${q(X - 36)} ${Y}Z`; return `<g ${part(k)}><path d="${P}" fill="#15191D" stroke="#5A6571" stroke-width="1.5"/><path ${id("sh", k)} d="${P}" fill="#AEB6BF"/></g>`; }
    if (d.k === "button") return `<g ${part(k)}><rect ${id("sh", k)} x="${x - 19}" y="${y - 12}" width="38" height="24" rx="8" fill="#3A434C" stroke="#8D96A1" stroke-width="1.5" ${d.back ? 'stroke-dasharray="4 3"' : ""}/>${name}</g>`;
    return `<g ${part(k)}><circle cx="${x}" cy="${y}" r="${20 * ts}" fill="#15191D" stroke="#4B5560" stroke-width="1.5"/><circle cx="${x}" cy="${y}" r="${13 * ts}" fill="#59636E" stroke="#8D96A1" stroke-width="2"/><rect x="${x - 4 * ts}" y="${y - 9 * ts}" width="${8 * ts}" height="${18 * ts}" rx="4" fill="#0D0F11"/>
      <line ${id("lev", k)} x1="${x}" y1="${y}" x2="${x}" y2="${y - 20 * ts}" stroke="#D3D8DE" stroke-width="${9 * ts}" stroke-linecap="round"/><circle ${id("tip", k)} cx="${x}" cy="${y - 20 * ts}" r="${7 * ts}" fill="#F3F5F7" stroke="#59636E" stroke-width="1.5"/>${name}</g>`; };
  const dial = ([n, x, y]) => `<g ${r.more ? part(n) : ""}><circle cx="${x}" cy="${y}" r="17" fill="#14181C" stroke="#69737E" stroke-width="2"/><circle cx="${x}" cy="${y}" r="11" fill="#363E47"/><path ${r.more ? id("turn", n) : ""} data-c="${x} ${y}" d="M${x} ${y - 15}v8" stroke="#E6E9EC" stroke-width="2.5"/><text x="${x + 31 * (y > 300 ? 0 : dir(x))}" y="${y > 300 ? y + 34 : y + 5}" text-anchor="middle" class="dim" style="font-size:14px">${n}</text></g>`;
  const labels = live ? ["left", "right"].map(s => { const L = [...r[s], s], step = L.length > 5 ? 94 : L.length > 4 || r.more ? 112 : 106; return L.map((k, n) => {
    const t = k === s ? (r.more || L.length > 4 ? 474 : Math.max(356, 4 + step * (L.length - 1))) : 4 + step * n, x = s === "left" ? 4 : 972, m = s === "left" ? v => v : v => 1240 - v, d = r.sw[k], q = k === s ? r.sticks[s === "left" ? 0 : 1] : d ? d.at : spotOf(r, k), X = s === "left" ? q[0] : 1240 - q[0], ly = t + 34, big = k === s, edge = big ? r.r + 14 : d?.k === "lever" ? 20 * ts : !d && slides(r, k) ? 12 : 22;
    const an = big ? Math.atan2(Math.max(20, ly - q[1]), X - 300) : 0, end = big ? [X - edge * Math.cos(an), q[1] + edge * Math.sin(an)] : [X - edge, q[1]], path = d?.via || r.more?.via[k], via = path ? path.map(([a, b]) => [s === "left" ? a : 1240 - a, b]) : [end];
    return `<g id="lab${k}" data-part="${k}" class="press" tabindex="0" role="button" aria-label="Change ${title(k)}"><rect class="box" x="${x}" y="${t}" width="264" height="${step === 94 ? 88 : 98}" rx="7"/><polyline class="wire" points="${[[268, ly], [302, ly], ...via].map(([a, b]) => `${m(a)},${b}`).join(" ")}"/><text class="t" x="${x + 12}" y="${t + 25}">${title(k)}${d?.back ? `<tspan class="dim" style="font-size:14px;font-weight:500"> on the back</tspan>` : ""}</text><g class="lines" data-x="${x + 12}" data-y="${t + 49}" ${step === 94 && !big ? 'data-n="2"' : ""}></g></g>`; }).join(""); }).join("") + (r.id === "boxer" ? extraLabels(r) : "") : "";
  const [px, py] = r.power, c = r.screen, sd = r.side.length ? r.side.slice(1).map(y => `<rect x="${r.side[0] - 27}" y="${y - 10}" width="54" height="20" rx="10" ${G}/>`).join("") : "";
  const trims = r.more?.trims ? r.more.at.map(([x, y], i) => `<g ${part("TR" + (i + 1))}><rect ${id("sh", "TR" + (i + 1))} x="${x - (i % 6 < 2 ? 20 : 8)}" y="${y - (i % 6 < 2 ? 8 : 9)}" width="${i % 6 < 2 ? 40 : 16}" height="${i % 6 < 2 ? 16 : 18}" rx="5" fill="#7B8794" stroke="#5A6571" stroke-width="1.5"/></g>`).join("") : r.body === "box" || r.body === "hump" ? [560, 666].map(x => `<rect x="${x}" y="${py + 38}" width="14" height="36" rx="4" ${G}/>`).join("") : "";
  return `<svg viewBox="${live ? `0 0 1240 ${tallOf(r)}` : "318 0 604 596"}" aria-label="Diagram of the ${r.name}">
  <defs><linearGradient id="body" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#343B43"/><stop offset="1" stop-color="#20252B"/></linearGradient>
  <radialGradient id="well"><stop offset="0" stop-color="#0A0C0E"/><stop offset="1" stop-color="#1B2025"/></radialGradient><radialGradient id="cap" cx=".4" cy=".35"><stop offset="0" stop-color="#C9CFD6"/><stop offset="1" stop-color="#6A747F"/></radialGradient></defs>
  ${r.body === "box" || r.body === "low" ? `<rect x="532" y="6" width="176" height="17" rx="7" fill="#2B3239" stroke="#4B5560"/><rect x="613" y="23" width="14" height="30" fill="#2B3239"/><rect x="607" y="42" width="26" height="${r.top - 36}" rx="4" fill="#23292F" stroke="#4B5560"/>` : ""}
  ${Object.entries(r.sw).filter(([, d]) => d.k === "pad").map(([k, d]) => ctl(k, d)).join("")}
  <path d="${shape(r)}" fill="url(#body)" stroke="#5A6571" stroke-width="2.5" stroke-linejoin="round"/>
  ${live && r.more && r.id !== "boxer" ? extraBoxes(r) : ""}
  ${(r.sl || []).map(([n, x, y]) => `<g ${part(n)}><rect x="${x - 7}" y="${y - 32}" width="14" height="64" rx="6" fill="#15191D" stroke="#5A6571"/><rect ${id("slide", n)} x="${x - 10}" y="${y - 6}" width="20" height="12" rx="4" fill="#8D96A1"/></g>`).join("")}
  ${gim("left", r.sticks[0])}${gim("right", r.sticks[1])}${Object.entries(r.sw).filter(([, d]) => d.k !== "pad").map(([k, d]) => ctl(k, d)).join("")}${r.dials.map(dial).join("")}
  <rect x="${px - 42}" y="${py - 15}" width="84" height="30" rx="15" ${G}/><path d="M${px} ${py - 7}v7M${px - 5} ${py - 4.5}a7 7 0 1 0 10 0" fill="none" stroke="#C9CED4" stroke-width="2" stroke-linecap="round"/><rect x="${px - 22}" y="${py + 11}" width="44" height="6" rx="3" fill="#58C48A" ${id("led", "")}/>
  ${trims}${r.body === "box" ? `<circle cx="620" cy="${py + 82}" r="12" fill="#59636E" stroke="#8D96A1" stroke-width="2"/>` : ""}
  ${r.six.map(([x, y], i) => { const k = "SW" + (i + 1), on = r.more?.six || r.plan.some(q => q[1] === k); return `<g ${on ? part(k) : ""}><rect ${on ? id("sh", k) : ""} x="${x - 11}" y="${y - 7}" width="22" height="14" rx="7" fill="${on ? "#7B8794" : "#2B3239"}" stroke="#5A6571" stroke-width="1.5"/></g>`; }).join("")}
  ${r.sys ? `<circle cx="${r.sys[0]}" cy="${r.sys[1]}" r="13" ${G}/><circle cx="${1240 - r.sys[0]}" cy="${r.sys[1]}" r="13" ${G}/>` : ""}${sd}
  ${r.pad4 ? `<circle cx="${r.pad4[0]}" cy="${r.pad4[1]}" r="33" ${G}/><circle cx="${r.pad4[0]}" cy="${r.pad4[1]}" r="12" fill="#15191D"/>` : ""}
  ${c ? `<rect x="${c[0] - 12}" y="${c[1] - 9}" width="${c[2] + 24}" height="${c[3] + 18}" rx="8" fill="#0D0F11" stroke="#4B5560" stroke-width="2"/><rect x="${c[0]}" y="${c[1]}" width="${c[2]}" height="${c[3]}" rx="3" fill="#A9D3DC"/>` : ""}
  <text x="${c ? c[0] + c[2] / 2 : 620}" y="${c ? c[1] + c[3] / 2 - 4 : 392}" text-anchor="middle" style="fill:${c ? "#12303A" : "#E6E9EC"};font-weight:750;font-size:24px" ${id("scr1", "")}>${live ? "" : esc(r.name)}</text><text x="${c ? c[0] + c[2] / 2 : 620}" y="${c ? c[1] + c[3] / 2 + 24 : 414}" text-anchor="middle" style="fill:${c ? "#12303A" : "#A3ABB5"};font-size:18px;font-weight:600" ${id("scr2", "")}></text>
  ${r.wheel ? r.roundwheel ? `<circle cx="${r.wheel[0]}" cy="${r.wheel[1]}" r="33" ${G}/><circle cx="${r.wheel[0]}" cy="${r.wheel[1]}" r="16" fill="#15191D"/>` : `<rect x="${r.wheel[0] - 19}" y="${r.wheel[1] - 36}" width="38" height="72" rx="8" fill="#3A434C" stroke="#4B5560" stroke-width="2"/>${[...Array(8)].map((_, i) => `<path d="M${r.wheel[0] - 16} ${r.wheel[1] - 29 + i * 8.3}h32" stroke="#15191D" stroke-width="3"/>`).join("")}` : ""}
  ${labels}</svg>`;
}
function setLines(e, L) {
  const t = JSON.stringify(L); if (e.dataset.t === t) return; e.dataset.t = t;
  const out = []; for (const q of L || ["Nothing on this machine"]) { let r = ""; for (const w of q.split(" ")) { if ((r + " " + w).length > (e.dataset.w || 28)) { out.push(r); r = "   " + w; } else r = r ? r + " " + w : w; } out.push(r); }
  e.innerHTML = out.slice(0, +e.dataset.n || (e.dataset.w === "21" ? 1 : 4)).map((l, n) => `<text x="${e.dataset.x}" y="${+e.dataset.y + n * 21}" class="${L ? "" : "dim"}" xml:space="preserve">${esc(l)}</text>`).join("");
}
const turnedAt = {};
function paintRadio() {
  if (!$("#knobleft")) return;
  const at = S.at || [], ax = { left: [at[0] || 0, at[1] || 0], right: [at[3] || 0, at[2] || 0] }, sat = (e, k, v) => e && e.setAttribute(k, v);
  ["left", "right"].forEach((k, n) => {
    const [cx, cy] = R.sticks[n], [x, y] = ax[k], r = Math.max(1, Math.hypot(x, y)), q = R.r * .53, dx = x / r * q, dy = -y / r * q, on = Math.hypot(S.got?.[n ? 3 : 0] || 0, S.got?.[n ? 2 : 1] || 0) > .01;
    sat($("#knob" + k), "transform", `translate(${dx} ${dy})`); sat($("#rod" + k), "x2", cx + dx); sat($("#rod" + k), "y2", cy + dy); sat($("#dot" + k), "fill", on ? COL.hot : "#D9DDE2");
    $("#lab" + k).classList.toggle("on", on); setLines($("#lab" + k + " .lines"), stickLines(k));
  });
  for (const k in SW) {
    const d = R.sw[k], [a, b] = IDS[k], down = has(b), up = d?.n === 3 && has(a), on = S.radio && (down || up);
    if (d?.k === "lever") { const e = $("#lev" + k), t = $("#tip" + k), y = d.at[1] + (down ? 1 : up || d.n === 2 ? -1 : 0) * 20 * (R.ts || 1); sat(e, "y2", y + .1); sat(t, "cy", y); sat(e, "stroke", on ? COL.hot : "#D3D8DE"); sat(t, "fill", on ? "#FF8A97" : "#F3F5F7"); }
    else { const e = $("#sh" + k); sat(e, "fill", down ? COL.hot : d?.k === "pad" ? "#AEB6BF" : d ? "#3A434C" : "#7B8794"); if (d?.k === "pad") sat(e, "transform", down ? "translate(0 5)" : ""); }
    const l = !one(k) && $("#lab" + k); if (l) { l.classList.toggle("on", !!on); setLines($(".lines", l), switchLines(k)); }
  }
  if (R.more) for (const k of [...DIAL, "XL", "XR", ...[1, 2, 3, 4, 5, 6].map(i => "SW" + i)]) {
    const l = $("#lab" + k); if (!l) continue; let on = false;
    if (isDial(k)) { const v = S.axes?.[4 + DIAL.indexOf(k)] || 0, w = turnedAt[k] ||= { v, t: 0 }; if (Math.abs(v - w.v) > .03) { w.v = v; w.t = Date.now(); } on = Date.now() - w.t < 500; } else on = k[0] === "X" ? trimsOf(k).some(i => has(39 + i)) : has(33 + +k[2]);
    l.classList.toggle("on", !!(S.radio && on && (k[0] === "X" || sends(k)))); setLines($(".lines", l), extraLines(k));
  }
  if (R.more) DIAL.forEach((n, i) => { const e = $("#turn" + n); if (e) sat(e, "transform", `rotate(${(S.axes?.[4 + i] || 0) * 140 * (sends(n) ? 1 : 0)} ${e.dataset.c})`); const s = $("#slide" + n); if (s) sat(s, "transform", `translate(0 ${(S.axes?.[4 + i] || 0) * -24 * (sends(n) ? 1 : 0)})`); });
  $("#led").setAttribute("fill", S.radio ? "#58C48A" : "#59626D"); $("#scr1").textContent = S.radio ? cap(mname(S.machine).split(", ").pop()) : "No radio"; $("#scr2").textContent = !S.radio ? "" : S.layer === "Camera" ? "Camera" : S.running ? "Sending" : "Off";
}

/* ---- small drawings */
function fit(c) {
  const k = devicePixelRatio || 1, w = Math.round(c.clientWidth * k), h = Math.round(c.clientHeight * k);
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  const g = c.getContext("2d"); g.setTransform(k, 0, 0, k, 0, 0); g.clearRect(0, 0, c.clientWidth, c.clientHeight);
  return [g, c.clientWidth, c.clientHeight];
}
function bar(c, a, b) {
  const [g, w] = fit(c), m = w / 2;
  for (const [y, v, col] of [[0, a, COL.grey], [14, b, COL.hot]]) { g.fillStyle = "#121518"; g.fillRect(0, y, w, 9); g.fillStyle = col; g.fillRect(Math.min(m, m + v * m), y, Math.abs(v * m), 9); g.fillStyle = "#59626D"; g.fillRect(m - .75, y, 1.5, 9); }
}
function outOf(v, dz) {                                    // the same sum the engine does
  const f = I.feel, a = Math.abs(v); if (f.mode === "old") return null; if (a < dz) return 0;
  let u = (a - dz) / (1 - dz); u = (1 - f.curve) * u + f.curve * u ** 3; u = Math.min(1, u * f.sens);
  return u ? Math.sign(v) * (f.kick + (1 - f.kick) * u) : 0;
}
function curve(c) {
  const [g, w, h] = fit(c), p = 30, X = v => p + v * (w - p - 14), Y = v => h - p - v * (h - p - 14), dz = Math.max(I.feel.deadzone, ...[0, 1, 2, 3].map(i => I.travel[i]?.slack || 0));
  g.strokeStyle = COL.line; g.lineWidth = 1; g.beginPath(); for (const v of [0, .5, 1]) { g.moveTo(X(v), Y(0)); g.lineTo(X(v), Y(1)); g.moveTo(X(0), Y(v)); g.lineTo(X(1), Y(v)); } g.stroke();
  g.fillStyle = COL.soft; g.font = "600 12.5px Archivo"; g.textAlign = "center"; g.fillText("how far you push the joystick", X(.5), h - 9); g.save(); g.translate(13, Y(.5)); g.rotate(-Math.PI / 2); g.fillText("how fast the machine moves", 0, 4); g.restore();
  if (I.feel.mode !== "old") { g.strokeStyle = COL.hot; g.lineWidth = 3.5; g.lineJoin = "round"; g.beginPath(); for (let i = 0; i <= 200; i++) g[i ? "lineTo" : "moveTo"](X(i / 200), Y(outOf(i / 200, dz))); g.stroke(); }
  let n = 0; for (let i = 1; i < 4; i++) if (Math.abs(S.at?.[i] || 0) > Math.abs(S.at?.[n] || 0)) n = i;
  if (Math.abs(S.at?.[n]) > .01) { g.fillStyle = "#fff"; g.beginPath(); g.arc(X(Math.abs(S.at[n])), Y(Math.abs(S.got[n])), 7, 0, 7); g.fill(); }
}

/* ---- the pages */
const ICON = { radio: "M4 8h16v11H4zM8 13.5a1.5 1.5 0 100 .1zM16 13.5a1.5 1.5 0 100 .1zM12 8V3M9 3h6", guides: "M5 4h9l5 5v11H5zM14 4v5h5M8.5 13h7M8.5 16.5h5", live: "M3 12h4l3-8 4 16 3-8h4", calibrate: "M12 3v4M12 17v4M3 12h4M17 12h4M12 8a4 4 0 100 8 4 4 0 000-8z", feel: "M4 20c8 0 8-16 16-16", controls: "M4 7h10M18 7h2M4 17h2M10 17h10M16 4v6M8 14v6", machines: "M3 18h12v-6H8L5 5M15 14h4l2 4M3 18a2 2 0 104 0M11 18a2 2 0 104 0", setups: "M5 4h11l3 3v13H5zM8 4v5h7V4M8 20v-6h8v6", settings: "M12 9a3 3 0 100 6 3 3 0 000-6zM12 3v3M12 18v3M4 7l3 2M17 15l3 2M4 17l3-2M17 9l3-2", about: "M12 11v6M12 7v.5M12 3a9 9 0 100 18 9 9 0 000-18z" };
const PAGES = [["live", "Live"], ["radio", "Radio"], ["calibrate", "Calibrate"], ["feel", "Feel"], ["controls", "Controls"], ["machines", "Machines"], ["setups", "Setups"], ["guides", "Guides"], ["settings", "Settings"], ["about", "About"]];
const row = (h, p, end, cls = "") => `<div class="row ${cls}"><div><h2>${h}</h2><p>${p}</p></div><div class="end">${end}</div></div>`;
const sw = (k, on) => `<input type="checkbox" class="switch" data-set="${k}" ${on ? "checked" : ""} aria-label="${k}">`;
const measured = () => Object.keys(I.travel).length > 0;
const sl = (k, h, p, a, b, f = pc) => `<div class="sl"><h2>${h}</h2><span class="val" data-v="${k}">${f(I.feel[k])}</span><p>${p}</p><input type="range" data-feel="${k}" min="${a}" max="${b}" step="0.01" value="${I.feel[k]}" aria-label="${h}"></div>`;
const V = {
  live: () => `<div class="top"><div><div class="seg">${tops().map(m => `<button data-mach="${m.id}">${esc(m.name)}</button>`).join("")}</div><div id="subs"></div></div><p class="hint">Click a joystick, switch, dial or button to change it.</p><button class="btn main" id="run"></button></div>
    <div class="radio ${R.more ? "tall" : ""}">${radioSVG()}</div>
    <div class="bars"><div class="doing"><strong id="do1"></strong><p id="do2"></p></div>${AX.map((t, i) => `<div><b>${t.replace(", ", "<br>").replace("forward and back", "forward, back")}<span id="n${i}"></span></b><canvas id="b${i}"></canvas></div>`).join("")}</div>
    <div class="key2"><i></i>how far the joystick is pushed <i class="r"></i>what the game gets</div>`,
  radio: () => { const P = problems(), o = RADIOS.find(q => q.id === I.plugged); return `<h1>Radio</h1><p class="lead">Choose your RadioMaster. The picture, the switches and the guides then follow it.</p>
    <div class="hero"><div><h2>${o ? `The ${o.name} is connected` : S.radio ? "A radio is connected" : "No radio is connected"}</h2><p>${I.auto ? "BoxStick knows how it is set up, so there is nothing to check." : I.checked ? (I.problems.length ? "It was checked. There is something to fix below." : "It was checked, and every switch works.") : "The check asks you to move every joystick and flip every switch once. Then BoxStick knows exactly what your radio sends, and tells you when something is missing or overlaps. It takes about two minutes."}</p></div>${I.auto ? "" : `<button class="btn ${I.checked ? "" : "main"} big" data-do="teach">${I.checked ? "Check again" : "Check my radio"}</button>`}</div>
    ${P.length ? `<h2 class="group">To fix</h2><div class="rows">${P.map((q, n) => `<div class="row"><div><h2><i class="st ${q.k}"></i> ${esc(q.t)}</h2><p>${esc(q.p)}</p></div><div class="end">${q.b ? `<button class="btn main" data-prob="${n}">${q.b}</button>` : ""}</div></div>`).join("")}</div>` : ""}
    ${R.more && moreMissing().length ? `<h2 class="group">It can do more</h2><div class="rows">${row("Your " + R.name + " has more than BoxStick gets now", "Not sent yet: " + moreMissing().join(", ") + ".", `<button class="btn main" data-guide="more">Set it up</button>`)}</div>` : ""}
    <h2 class="group">Your radio</h2><div class="radios">${RADIOS.map(q => `<button data-radio="${q.id}" class="${I.radio === q.id ? "on" : ""}">${radioSVG(q, false)}<span>${q.name}${I.plugged === q.id ? "<em>connected</em>" : ""}</span></button>`).join("")}</div>
    <p style="max-width:70ch;margin-bottom:16px">A Boxer Max or Crush counts as a Boxer, a TX15 Max as a TX15, and a TX16S Mark II as a TX16S. The MT12 isn't here, because it has a wheel and a trigger instead of two joysticks.</p>
    <div class="rows">${row("Choose it by itself", "Takes the radio that is plugged in.", `<input type="checkbox" class="switch" data-auto ${I.radio_auto ? "checked" : ""} aria-label="Choose it by itself">`)}${I.checked ? row("Forget the check", "The radio is then read as if it was set up like the guide says.", `<button class="btn quiet" data-do="tforget">Forget</button>`) : ""}</div>`; },
  guides: () => { const G = GUIDES(); if (!gd) return `<h1>Guides</h1><p class="lead">Step by step. A step turns green by itself when BoxStick sees that it's done.</p><div class="rows">${["radio", ...(R.more ? ["more"] : []), "dirt", "game"].map(k => row(G[k].t, G[k].p, `<button class="btn main" data-guide="${k}">Open</button>`)).join("")}</div>
      <h2 class="group">When something isn't right</h2><div class="rows">${[["connect", "The radio doesn't show up"], ["old", "I changed the radio, but nothing changed"], ["mixed", "A joystick direction is missing or mixed up"], ["half", "A joystick doesn't go all the way"], ["none", "A switch does nothing"], ...(R.more?.six ? [["six", "The six small buttons don't work"]] : []), ["overlap", "Two switches do the same"], ["wrongway", "A switch works the wrong way round"], ["double", "The machine moves strangely or twice"], ["late", "The machine starts moving too late"]].map(([k, t]) => row(t, "", `<button class="btn" data-guide="${k}">Show me</button>`)).join("")}</div>`;
    const g = G[gd.k], n = Math.min(gd.n, g.s.length - 1), q = g.s[n]; return `<button class="btn quiet" data-guide="">All guides</button><h1 style="margin-top:16px">${esc(g.t)}</h1><div class="guide"><ol>${g.s.map((q, i) => `<li><button data-gn="${i}" class="${i === n ? "on" : ""}"><b class="${q.ok?.() ? "ok" : ""}">${q.ok?.() ? "✓" : i + 1}</b>${esc(q.t)}</button></li>`).join("")}</ol>
      <div class="card"><h2 style="font-size:22px">${esc(q.t)}</h2><div class="gtext">${q.h}</div>${q.ok ? `<p class="gok ${q.ok() ? "ok" : ""}"><i class="st ${q.ok() ? "ok" : ""}"></i>${q.ok() ? q.yes || "Done" : q.no || "Not yet"}</p>` : ""}<div class="foot" style="padding:20px 0 0">${n ? `<button class="btn" data-gn="${n - 1}">Back</button>` : ""}<span class="gap"></span>${n < g.s.length - 1 ? `<button class="btn main" data-gn="${n + 1}">Next</button>` : `<button class="btn main" data-guide="">Finish</button>`}</div></div></div>`; },
  calibrate: () => `<h1>Calibrate</h1><p class="lead">Your printed joysticks don't move the radio's sticks all the way. This learns how far they do go, so that all the way is full speed, and where they rest, so the dead zone can be as small as possible.</p>
    <div class="hero"><div><h2>${measured() ? "Your joysticks are measured" : "About half a minute"}</h2><p>${measured() ? "Do it again if you changed something on the joysticks." : "Let go, push both joysticks all the way round, then push and let go three times. Nothing moves in the game meanwhile."}</p></div><button class="btn main big" data-do="measure">${measured() ? "Measure again" : "Start"}</button></div>
    ${measured() ? `<div class="rows">${AX.map((t, i) => { const q = I.travel[i]; return q ? row(t, `Moves the radio's stick ${pc((q.mid - q.lo + (q.hi - q.mid)) / 2)} of its way.`, `<span class="when" style="min-width:210px">comes back within ${(q.slack * 100).toFixed(1)}%</span>`) : ""; }).join("")}</div>` : ""}
    ${I.before ? `<p style="margin-top:20px"><button class="btn quiet" data-do="back">Put back the measurement from before</button></p>` : ""}`,
  feel: () => { const old = I.feel.mode === "old", slack = Math.max(0, ...[0, 1, 2, 3].map(i => I.travel[i]?.slack || 0));
    return `<h1>Feel</h1><p class="lead">Changes work right away, also while you play.</p><div class="seg" style="margin-bottom:24px">${[["raw", "Raw"], ["middle", "In between"], ["old", "Like before"]].map(([k, n]) => `<button data-mode="${k}" class="${I.feel.mode === k ? "on" : ""}">${n}</button>`).join("")}</div>
    <div class="curves"><div><canvas id="curve"></canvas><p style="margin-top:12px;font-size:14px" id="full"></p></div><div>${old ? `<p style="margin-bottom:12px">This is exactly how BoxStick was before: soft around the middle, with a bigger dead zone. Choose Raw or In between to use the sliders.</p>` : ""}<div class="${old ? "off" : ""}">
    ${sl("deadzone", "Dead zone", "How far you push before something happens. Smaller reacts sooner." + (slack > I.feel.deadzone ? ` Now held at ${(slack * 100).toFixed(1)}%, because that is where your joysticks rest.` : ""), 0, .2)}
    ${sl("sens", "Sensitivity", "Higher moves more for the same push, and reaches full speed sooner.", .5, 2.5)}
    ${sl("curve", "Softness around the middle", "0% is raw: half the way is half the speed.", 0, .9)}
    ${sl("kick", "Skip the game's own dead zone", "Raise it when the sticks move here, but the machine only starts later.", 0, .35)}
    ${sl("camera", "Camera speed", "The right joystick when it moves the camera or looks around.", .3, 3)}</div></div></div>`; },
  controls: () => { who = I.machines.some(m => m.id === who) ? who : S.machine || "excavator"; const L = I.bindings.map((b, i) => ({ b, i })).filter(q => mine(q.b, who) && !quiet(q.b)), n = { bad: 0, warn: 0 };
    const line = (q, src) => bindLine(q, src, n), block = (t, src) => bindBlock(t, src, L, n);
    const body = `<h2 class="group">Joysticks</h2>${AX.map((t, i) => block(t, "a" + i)).join("")}${Object.entries(SW).filter(([k]) => !R.more || !one(k)).map(([k, p]) => `<h2 class="group">${swName(k)}${springs(k) ? ", springs back" : ""}</h2>` + posOf(k).map(i => block(cap(p[i]), "b" + i)).join("")).join("")}${R.more ? extraBlocks(block) : ""}`;
    const rest = L.filter(q => q.b.src_type === "axis" ? q.b.src_index > 3 + DIAL.length : !swOf(q.b.src_index)), off = I.bindings.map((b, i) => ({ b, i })).filter(q => q.b.off);
    const more = (rest.length ? `<h2 class="group">Other buttons and dials</h2>` + rest.map(q => `<div class="inp"><b>${esc(srcName(q.b))}</b><div>${line(q)}</div></div>`).join("") : "") + (off.length ? `<h2 class="group">Switched off</h2>` + off.map(q => `<div class="inp"><b>${esc(srcName(q.b))}</b><div class="bind none"><i class="st"></i><div><h2>${esc(q.b.name)}</h2></div><div class="end">${dialOf(q.b) ? "" : `<button class="btn quiet" data-edit="${q.i}">More</button>`}</div></div></div>`).join("") : "");
    return `<h1>Controls</h1><p class="lead">Choose what every joystick and switch does. Move one, and its line turns red.</p><div class="top"><div><div class="seg">${tops().map(m => `<button data-who="${m.id}" class="${baseOf(who) === m.id ? "on" : ""}">${esc(m.name)}</button>`).join("")}</div>${subs(who, "who")}</div><div class="end2">${gameFor(who).length ? `<button class="btn" data-do="can">What the game can do</button>` : ""}<button class="btn" data-imp="${who}">Import controls</button>${I.undo ? `<button class="btn" data-do="undo">Undo last change</button>` : ""}${I.machines.find(m => m.id === who)?.added ? "" : `<button class="btn quiet" data-do="standard">${sureStd ? "Yes, put them back" : "Put back the first controls"}</button>`}</div></div>
    <div class="sum ${n.bad ? "bad" : n.warn ? "warn" : "ok"}">${n.bad || n.warn ? [n.bad ? `${n.bad} ${n.bad > 1 ? "controls don't" : "control doesn't"} work` : "", n.warn ? `${n.warn} to look at` : ""].filter(Boolean).join(", ") + `. The reason is under each one.` : `Everything on the ${esc(mlow(who))} works. Nothing overlaps.`}</div>${body}${more}<p style="margin-top:22px"><button class="btn" data-edit="new">Add something else on the radio</button></p>${gameList(who)}`; },
  machines: () => `<h1>Machines</h1><p class="lead">Every machine has its own controls. BoxStick reads the machine's name in the game and changes by itself. To teach it one, get in and press its key. An attachment can have its own controls too: put it on in the game, and BoxStick asks.</p><div class="hero"><div><h2>Add a machine</h2><p>It starts with a copy of another machine's controls, and you change what you want.</p></div><button class="btn main big" data-do="madd">Add a machine</button></div><div class="rows">
    ${I.machines.map(m => row(esc(m.name), m.of ? `Used by itself when the ${esc((m.tool.replace(/_/g, " ")).toLowerCase())} is on the ${esc(mlow(m.of))}.` : m.id === "foot" ? "Used when no machine is seen." : m.learned ? "Learned, it is found by itself." : m.key ? `Not learned yet. Get in and press ${m.key}.` : "It has no key, so choose it here.", `${I.tools?.[m.id] && !I.tools[m.id].first && !m.of && !I.machines.some(q => q.of === m.id && sameTool(q.tool, I.tools[m.id].id)) ? `<button class="btn quiet" data-tool="${m.id}">Own controls for the ${esc(I.tools[m.id].name.toLowerCase())}</button>` : ""}${m.added ? `<button class="btn quiet" data-medit="${m.id}">Edit</button>` : ""}<button class="btn quiet" data-imp="${m.id}">Import controls</button>${m.learned ? `<button class="btn quiet" data-forget="${m.id}">Forget</button>` : ""}${m.key ? `<kbd>${m.key}</kbd>` : ""}<button class="btn" data-mach="${m.id}">Use now</button>`)).join("")}
    ${row("Find the machine by itself", "Switched off, you choose it with its key or here.", sw("auto_machine", I.auto_machine))}</div>`,
  setups: () => `<h1>Setups</h1><p class="lead">Save everything as it is now under a name, and go back to it whenever you want.</p><div class="hero"><div><h2>Save as it is now</h2><p><input type="text" id="sname" placeholder="Name, for example Raw" maxlength="60" style="width:300px;margin-top:10px"></p></div><button class="btn main big" data-do="save">Save</button></div>
    <div class="rows">${I.setups.map(n => row(esc(n), "", `<button class="btn quiet" data-setup="remove" data-n="${esc(n)}">Remove</button><button class="btn" data-setup="load" data-n="${esc(n)}">Use</button>`)).join("") || `<p style="padding:16px 2px">Nothing saved yet.</p>`}</div>`,
  settings: () => `<h1>Settings</h1><p class="lead"></p><div class="rows">
    ${row("Radio", "The controller BoxStick reads. Choose USB Joystick on the radio when it asks.", `<select data-dev aria-label="Radio">${I.devices.map(d => `<option value="${d.i}" ${d.name === I.device ? "selected" : ""}>${esc(d.name)}</option>`).join("") || "<option>Nothing connected</option>"}</select>`)}
    ${row("Send to the game by itself", "Starts sending as soon as the radio is there.", sw("autostart", I.autostart))}
    ${row("Mouse and keyboard take over", "Move the mouse or press a key, and the joysticks let go. Move a joystick or flip a switch, and they take over again." + (S.listens && S.listens !== "ready" ? " Now " + esc(S.listens) + "." : ""), sw("hand_over", I.hand_over))}
    ${row("Label in the game", "The small label in the top left corner, with the machine that is in use.", sw("overlay", I.overlay))}
    ${row("Look for updates", "Asks GitHub once a day whether there is a newer BoxStick. Nothing is installed until you press Update.", sw("updates", I.updates))}
    ${row("Mouse camera speed", "For the excavator, where the camera follows the mouse.", `<input type="range" data-mouse min="200" max="3000" step="50" value="${I.mouse_speed}" aria-label="Mouse camera speed"><span class="val">${Math.round(I.mouse_speed)}</span>`)}
    ${row("Camera switch", "While it is on, the right joystick moves the camera.", `<select data-cam aria-label="Camera switch"><option value="">None</option>${Object.entries(SW).map(([k, p]) => Object.entries(p).map(([i, t]) => `<option value="${i}" ${I.camera_switch?.type === "button" && I.camera_switch.index == i ? "selected" : ""}>${swName(k)} ${t}</option>`).join("")).join("")}</select>`)}
    ${row("Controller for the game", "Dirt Town needs the Xbox controller. With vJoy, the controls must be chosen again.", `<select data-out aria-label="Controller"><option value="xbox" ${I.output === "xbox" ? "selected" : ""}>Xbox controller</option><option value="vjoy" ${I.output !== "xbox" ? "selected" : ""}>vJoy</option></select>`)}</div>`,
  about: () => `<h1>About</h1><div class="about"><img src="mark.svg" alt="13"><div><strong>TREISPE</strong><em>Precision, delivered.</em></div></div><div class="rows">${updRow()}${row("BoxStick", "Your RadioMaster radio as joysticks for the machines in Dirt Town.", "")}${I.donate ? row("Support BoxStick", "BoxStick is free. If it helps you, you can give something. The page opens in your browser.", `<button class="btn main" data-do="donate">Donate</button>`) : ""}${row("The pictures of the radios", "Diagrams with everything where it is on the real one, not photos.", "")}${row("Built with", "pygame, vgamepad and the Archivo typeface. Not made or endorsed by RadioMaster.", "")}${row("Stop BoxStick", "Closing this window does the same.", `<button class="btn" data-do="quit">Stop</button>`)}</div>`
};
function updRow() {
  const u = I.update || {}, on = u.step === "loading" || u.step === "looking", t = u.step === "looking" ? "Looking on GitHub." : u.step === "loading" ? `Version ${u.new} is being installed. BoxStick starts again by itself.` : u.step === "failed" ? u.why : u.new ? `Version ${u.new} is out. Your controls and settings stay as they are.` : u.step === "newest" ? "This is the newest one." : "BoxStick looks for a newer one once a day.";
  return row("Version " + u.version, t, `<button class="btn ${u.new ? "main" : ""}" data-upd="${u.new ? "go" : "check"}" ${on ? "disabled" : ""}>${u.new ? "Update" : "Check now"}</button>`) + (u.new && u.notes ? `<div class="row"><div><h2>What's new in ${esc(u.new)}</h2><p style="white-space:pre-line">${esc(u.notes)}</p></div></div>` : "");
}
function cond(b) {
  const L = [], c = (i, no) => i === 10 ? (no ? "SD normal" : "SD flipped") : i === 12 && SW.SE ? "SE " + SW.SE[no ? 11 : 12] : `${no ? "not " : ""}${swOf(i) ? swOf(i) + " " + SW[swOf(i)][i] : "button " + i}`;
  (b.only_if || []).forEach(i => L.push(c(i))); (b.unless || []).forEach(i => L.push(c(i, 1))); if (b.layer === "Camera") L.push("camera switch on"); if (b.layer === "Layer A" && !L.length) L.push("camera switch off");
  return L.length ? ` <span style="opacity:.75">(${L.join(", ")})</span>` : "";
}
let seenWas = "", drawing = false;
function draw() {
  if (!I) return;
  $("#nav").innerHTML = PAGES.map(([k, n]) => `<button data-go="${k}" class="${k === page ? "on" : ""}" title="${n}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="${ICON[k]}"/></svg>${n}</button>`).join("");
  const e = $("#page"), y = e.scrollTop; e.innerHTML = V[page](); e.scrollTop = y; $$("input[type=range]", e).forEach(fill); if (S.ver !== undefined) { drawing = true; try { paint(); } finally { drawing = false; } }
}
const fill = r => r.style.setProperty("--p", (r.value - r.min) / (r.max - r.min) * 100 + "%");

function paint() {
  if (!I || S.running === undefined) return;
  if (!teachView() && (S.measure || !$("#wizard").hidden)) wizard();
  if (edit) found();
  const L = [[S.radio ? "ok" : "bad", S.radio ? (RADIOS.find(q => q.id === I.plugged)?.name || "Radio") + " connected" : "No radio"], [S.running ? "ok" : S.trouble ? "bad" : "warn", S.running ? "Sending to the game" : S.trouble ? "Not sending" : "Switched off"], ["ok", mname(S.machine)]];
  if (S.mouse) L.push(["stop", "Mouse and keyboard"]); if (S.layer === "Camera") L.push(["warn", "Camera"]); L.push([measured() ? "ok" : "warn", measured() ? "Joysticks measured" : "Joysticks not measured"]); for (const [k, t] of [["camera", "Camera speed"], ["sens", "Sensitivity"]]) if (S.turned?.[k] && Math.abs(S.turned[k] - 1) > .03) L.push(["", `${t} × ${S.turned[k].toFixed(1)}`]); L.push(["", { raw: "Raw feel", middle: "Feel in between", old: "Feel like before" }[I.feel.mode]]);
  put("#chips", L.map(([k, t]) => `<span class="chip ${k}"><i></i>${esc(t)}</span>`).join(""));
  const N = []; const P = problems(); if (P.length && page !== "radio" && !(page === "guides" && gd)) N.push([P[0].k === "bad" ? "bad" : "", P[0].t + ". " + P[0].p + (P.length > 1 ? ` And ${P.length - 1} more.` : ""), `<button class="btn" ${P.length > 1 ? 'data-go="radio"' : 'data-prob="0"'}>${P.length > 1 ? "Look" : P[0].b}</button>`]); if (S.trouble) N.push(["bad", S.trouble, `<button class="btn" data-do="run">Try again</button>`]);
  if (S.radio && !measured() && page !== "calibrate") N.push(["", "Measure your joysticks once, so that all the way is really full speed. It takes half a minute.", `<button class="btn main" data-do="measure">Start</button>`]); if (I.note) N.push(["bad", I.note, ""]); const at = I.tools?.[S.machine]; if (page === "live" && at && !at.first && !I.machines.some(m => m.of === S.machine && sameTool(m.tool, at.id)) && !I.tools_no.includes(S.machine + ":" + at.id)) N.push(["", `${at.name} is on. It has the same controls as the ${mlow(S.machine)}.`, `<button class="btn quiet" data-tno="${S.machine}">Keep them the same</button><button class="btn main" data-tool="${S.machine}">Give it its own</button>`]);
  const u = I.update || {}; if (page !== "about" && (u.new || u.step === "failed" && u.why.startsWith("The update"))) N.push([u.step === "failed" ? "bad" : "", u.step === "loading" ? `BoxStick ${u.new} is being installed. It starts again by itself.` : u.step === "failed" ? u.why : `BoxStick ${u.new} is out. Your controls and settings stay.`, u.step === "loading" ? "" : `<button class="btn quiet" data-go="about">What's new</button><button class="btn main" data-upd="go">${u.step === "failed" ? "Try again" : "Update"}</button>`]);
  put("#notice", N.map(([k, t, b]) => `<div class="${k}"><span>${esc(t)}</span>${b}</div>`).join(""));
  if (page === "live") {
    paintRadio(); for (let i = 0; i < 4; i++) { bar($("#b" + i), S.at?.[i] || 0, S.got?.[i] || 0); $("#n" + i).textContent = pc(S.got?.[i] || 0); }
    const d = uniq((S.doing || []).map(i => I.bindings[i]).filter(b => b && !quiet(b)).map(b => b.name)); let t = d.length ? [d[0], d.slice(1).join(", ")] : ["Resting", "Move a joystick and it shows here."]; if (S.mouse) t = ["Mouse and keyboard", `Because of ${S.why}. Move a joystick to take over again.`]; if (!S.running) t = ["Not sending", S.radio ? "The game gets nothing now." : "Waiting for the radio."];
    $("#do1").textContent = t[0]; $("#do2").textContent = t[1]; $("#run").textContent = S.want ? "Stop sending" : "Start sending";
  }
  put("#give", I.donate ? `<button class="give" data-do="donate"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.2 4.3 4.3 0 0 1 19.500 10c0 5.400-7.500 10-7.500 10z" fill="currentColor"/></svg>Donate</button>` : "");
  put("#subs", subs(S.machine, "mach"));
  $$(".top [data-mach], .guide [data-mach]").forEach(b => { const on = b.dataset.mach === S.machine || b.dataset.mach === baseOf(S.machine) && !b.closest(".subs"); b.style.background = on ? "var(--red)" : ""; b.style.color = on ? "#fff" : ""; });
  if (page === "feel") { curve($("#curve")); const f = $("#full"); if (I.feel.mode !== "old") { let x = 1; for (let i = 1; i <= 100; i++) if (outOf(i / 100, I.feel.deadzone) >= .999) { x = i / 100; break; } f.textContent = outOf(1, I.feel.deadzone) >= .999 ? `Full speed at ${pc(x)} of the way.` : `All the way gives ${pc(outOf(1, I.feel.deadzone))} speed.`; } else f.textContent = "Push a joystick to see the point move."; }
  if (page === "radio" || (page === "guides" && gd)) { const h = page === "radio" ? JSON.stringify([problems().map(q => q.t), I.plugged, S.radio]) : JSON.stringify([gd, GUIDES()[gd.k].s.map(q => !!q.ok?.())]); if (h !== seenWas) { seenWas = h; if (!drawing && !busy()) draw(); } }
  if (page === "controls" || part) $$("[data-b]").forEach(r => r.classList.toggle("hot", (S.doing || []).includes(+r.dataset.b)));
}
function put(q, h) { const e = $(q); if (e && e.dataset.h !== h) { e.dataset.h = h; e.innerHTML = h; } }

/* ---- what is wrong, and how to put it right on this radio */
const kb = t => `<kbd>${t}</kbd>`;
function problems() {
  const P = [], nm = R.name;
  if (!S.radio) return [{ k: "bad", t: "The radio isn't there", p: "Switch it on, plug it in and choose USB Joystick on its screen.", b: "Show me", g: ["connect"] }];
  const o = RADIOS.find(q => q.id === I.plugged);
  if (o && o.id !== R.id) P.push({ k: "bad", t: `The ${o.name} is plugged in, but the ${nm} is chosen`, p: "The switches won't match.", b: `Use the ${o.name}`, f: () => act("radio", {}).then(draw) });
  if (I.lost) P.push({ k: "bad", t: "The left joystick's left and right doesn't arrive", p: "In the radio, CH4 is on Sim. It must be on Axis, Z.", b: "Show me", g: ["mixed", 1] });
  if (S.strange) P.push({ k: "bad", t: "Your radio sends its dials now", p: "BoxStick has to see once which one is which. Six moves, half a minute. Until then nothing goes to the game.", b: "Check it", f: () => act("teach") });
  if (R.id !== "boxer" && !I.checked) P.push({ k: "warn", t: `This ${nm} wasn't checked yet`, p: "BoxStick only guesses what its switches send.", b: "Check it", f: () => act("teach") });
  if (S.size && S.size[0] < 4) P.push({ k: "bad", t: "Not all joysticks arrive", p: `The radio only sends ${S.size[0]} directions, and four are needed.`, b: "Show me", g: ["radio", 0] });
  const L = [...I.problems]; for (const q of S.together || []) if (!L.some(x => [x.sw, x.with].sort().join() === [q.sw, q.with].sort().join())) L.push(q);
  for (const q of L) {
    const a = swName(q.sw), b = q.with && swName(q.with);
    P.push(q.kind === "none" ? { k: "bad", t: `${a} does nothing`, p: `The ${nm} doesn't send it yet.`, b: "How to fix it", g: ["none", 0, q.sw] } : q.kind === "overlap" ? { k: "warn", t: `${a} and ${b} overlap`, p: "The radio uses the same button number for both.", b: "How to fix it", g: ["overlap", 0, q.sw, q.with] }
      : q.kind === "together" ? { k: "warn", t: `${a} and ${b} move together`, p: "Every time you flip one, the other changes too.", b: "How to fix it", g: ["overlap", 0, q.sw, q.with] } : q.kind === "positions" ? { k: "warn", t: `Not every position of ${a} arrives`, p: "The radio sends the same for two of them.", b: "How to fix it", g: ["none", 0, q.sw] }
        : { k: "bad", t: `The ${q.sw} joystick doesn't arrive properly`, p: "Two directions send the same, or one sends nothing.", b: "How to fix it", g: ["mixed"] });
  }
  return P;
}
const mix = (c, src, mode, pos, no) => `<tr><td>CH${c}</td><td>${src}</td><td>${mode}</td><td>${pos}</td><td>${no}</td></tr>`;
const moreTable = w => { const m = R.more; if (!R.adv) return `<table class="plan"><tr><th>Channel</th><th>Source</th>${w === "dials" ? "" : "<th>Switch</th>"}</tr>${w === "dials" ? m.dials.map(([n, c]) => `<tr><td>CH${c}</td><td>${n}</td></tr>`).join("") : w === "split" ? m.split.map(([c, k, p]) => `<tr><td>CH${c}</td><td>MAX</td><td>${k} ${p}</td></tr>`).join("") : TRIM.map((n, i) => `<tr><td>CH${m.trims[i][0]}</td><td>MAX</td><td>${n}</td></tr>`).join("")}</table>`; return `<table class="plan"><tr><th>Channel</th><th>Source</th><th>Mode</th><th>${w === "dials" ? "Axis" : "Positions"}</th><th>Button no.</th></tr>${w === "dials" ? m.dials.map(([n, c, a]) => mix(c, n, "Axis", a, "")).join("") : w === "six" ? mix(m.six[0], "6P", "Btn, Normal", "6POS", m.six[1]) : TRIM.map((n, i) => mix(m.trims[i][0], n, "Btn, Normal", "Push", m.trims[i][1])).join("")}</table>`; };
const moreMissing = () => [DIAL.some(k => !sends(k)) && (DIAL.length > 1 ? "the dials" : "the dial"), R.more.six && !sends("SW1") && "the six small buttons", R.more.trims && [1, 2, 3, 4, 5, 6, 7, 8].some(i => !sends("TR" + i)) && "the trim buttons"].filter(Boolean);
const mixMenu = () => `<li>Press ${kb("MDL")}${R.color ? " and open <b>Mixes</b>" : `, then ${kb("PAGE&gt;")} until you see <b>MIXES</b>`}.</li>`, usbMenu = () => `<li>Press ${kb("MDL")}${R.color ? ", open <b>Model Setup</b>" : `, then ${kb("PAGE&gt;")} once for <b>MODEL SETUP</b>`}, and go down to <b>USB Joystick</b>.</li><li>With <b>Mode</b> on <b>Advanced</b>, open <b>Channel Settings</b>.</li>`;
const and = L => L.length > 1 ? L.slice(0, -1).join(", ") + " and " + L[L.length - 1] : L[0];
function moreGuide() {
  const m = R.more, G = { t: "Use the " + and([m?.dials.length === 1 ? "dial" : "dials", ...(m?.six ? ["small buttons"] : []), ...(m?.trims ? ["trims"] : [])]), p: "More things to put a function on." }; if (!m) return { ...G, s: [S1.check] };
  const all = [1, 2, 3, 4, 5, 6, 7, 8], s = [];
  if (m.split) s.push({ t: "Make room", h: `<p>The ${R.name} can send eight things that move gradually. SE and SF now use two of those places, and the dials need them. So send SE and SF as buttons.</p><ol>${mixMenu()}<li>Remove SE from CH7 and SF from CH8.</li><li>Fill in the four channels below: choose <b>MAX</b> as the source, and the position as the <b>Switch</b>.</li></ol>${moreTable("split")}` });
  s.push({ t: m.six ? "Send them" : "Send the dials", h: `<p>Each one needs its own channel, in the model you use for games.</p><ol>${mixMenu()}<li>${"Choose " + and(m.dials.map(([n, c]) => `<b>${n}</b> as the source on CH${c}`))}${m.six ? `, and on CH${m.six[0]} <b>6P</b>. That is the row of six buttons` : ""}.</li></ol>${moreTable("dials")}${m.six ? moreTable("six") + `<p>Do the six buttons act strangely? <button class="btn" data-guide="six">Show me why</button></p>` : ""}`, ok: () => DIAL.every(sends) && (!m.six || sends("SW1")), yes: "They arrive.", no: "They don't all arrive yet." });
  if (m.trims) s.push({ t: "The trims, if you want them", h: `<p>First stop them from moving your joysticks: press ${kb("MDL")}, go to <b>FLIGHT MODES</b>, open the first one and set all four trims to <b>--</b>.</p><p>Then, in <b>MIXES</b>, give every trim button a channel: choose <b>MAX</b> as the source, and the trim button as the <b>Switch</b>.</p>${moreTable("trims")}${R.id === "boxer" ? "<p>The last one has number 0 on purpose. EdgeTX 2.10 leaves out number 28.</p>" : ""}`, ok: () => all.every(i => sends("TR" + i)), yes: "The trims arrive.", no: "They don't arrive yet. You can leave them out." });
  if (R.adv) s.push({ t: "Tell the PC", h: `<ol>${usbMenu()}<li>Give the new channels the mode, axis and button number from the tables in the steps before this one.</li><li>Set the four joystick channels to <b>Axis</b>: CH1 rotX, CH2 rotY, CH3 rotZ, CH4 Z. None of them may be on <b>Sim</b>, or a dial takes the place of a joystick.</li></ol>${m.trims ? "" : "<p>There is no room left for the trim buttons: the switches already use nearly every button the radio can send.</p>"}` });
  return { ...G, s: [...s, S1.replug, S1.check] };
}
function planTable(only) {
  const L = R.plan.filter(q => !only || only.includes(q[1]));
  return `<table class="plan"><tr><th>Channel</th><th>Source</th>${R.adv ? "<th>Mode</th><th>Positions</th><th>Button no.</th>" : ""}</tr>${L.map(([c, k, n, b]) => `<tr><td>CH${c}</td><td>${swName(k).replace("Button ", "SW")}</td>${R.adv ? `<td>Btn, Normal</td><td>${n === 1 ? "Push" : n + "POS"}</td><td>${b}</td>` : ""}</tr>`).join("")}</table>`;
}
const wheel = () => R.color ? "tap it, or press the wheel" : "press the wheel";
const S1 = {
  mix: only => ({ t: only ? "Send this switch" : "Send the switches", h: `<p>Every switch needs its own channel.</p><ol><li>Press ${kb("MDL")}${R.color ? " and open <b>Mixes</b>" : `, then ${kb("PAGE&gt;")} until you see <b>MIXES</b>`}.</li><li>${R.color ? "Press the <b>+</b>, and choose the channel from the list below" : "Go to the channel from the list below and press the wheel"}.</li><li>Go to <b>Source</b>, ${wheel()}, and flip the switch itself. The radio fills in its name.</li><li>Press ${kb("RTN")} and do the next one.</li></ol>${planTable(only)}${R.adv ? "<p>You need the last columns in the next step.</p>" : ""}` }),
  usb: only => R.adv ? { t: only ? "Give it its own button numbers" : "Give every switch its buttons", h: `<ol><li>Press ${kb("MDL")}${R.color ? ", open <b>Model Setup</b>" : `, then ${kb("PAGE&gt;")} once for <b>MODEL SETUP</b>`}, and go down to <b>USB Joystick</b>.</li><li>Set <b>Mode</b> to <b>Advanced</b> and open <b>Channel Settings</b>.</li><li>Fill in every channel like this:</li></ol>${planTable(only)}<p>No number may be used twice. A 3POS switch uses three numbers in a row. The radio warns you with <b>Button no. collision</b> when two overlap.</p><p>When you're done, unplug the USB cable and plug it in again. Only then does the PC see the change.</p>` }
    : { t: "Leave the USB mode as it is", h: `<p>The ${R.name} sends its channels to the PC by itself, so there is nothing more to choose. Channels 5 to 8 arrive as directions, and from channel 9 on as buttons. That's why switches with three positions go on 5 to 8.</p><p>Unplug the USB cable and plug it in again.</p>` },
  replug: { t: "Plug it in again", h: "<p>Pull the USB cable out and put it back, and choose <b>USB Joystick</b> on the radio. Only then does the PC see what you changed.</p>", ok: () => S.radio, yes: "The radio is connected.", no: "The radio isn't connected." },
  check: { t: "Check it", h: `<p>Now BoxStick looks at what really arrives. It asks for every joystick and every switch once.</p><p><button class="btn main big" data-do="teach">Check my radio</button></p>`, ok: () => I.checked && !I.problems.length, yes: "Checked, and everything works.", no: "Not checked yet, or something is still wrong." },
  connect: { t: "Connect it", h: () => `<ol><li>Switch the radio on.</li><li>Plug the USB cable into the ${R.edge && !["tx15", "gx15", "gx10", "gx12"].includes(R.id) ? "port at the <b>top</b> of the radio. The other one, for charging, doesn't work for this" : "radio"}.</li>${R.edge ? `<li>The radio asks what to do. Choose <b>USB Joystick (HID)</b>.</li><li>Doesn't it ask? Press ${kb("SYS")}, open <b>Radio Setup</b>, and set <b>USB mode</b> to <b>Ask</b>.</li><li>Is it on <b>USB Storage</b>? Then the PC sees a disk and no joysticks. Pull the cable out, put it back and choose <b>USB Joystick</b>.</li>` : "<li>The T8L needs nothing more. The PC sees it as a controller.</li>"}<li>Still nothing? Try another cable. Many cables only charge.</li></ol>`, ok: () => S.radio, yes: "BoxStick sees the radio.", no: "BoxStick doesn't see a radio yet." }
};
let gd = null;
function GUIDES() {
  const [, , a, b] = gd?.arg || [], one = a ? [a] : null, two = a && b ? [a, b] : null, con = { ...S1.connect, h: S1.connect.h() }, m = (k, n) => k ? swName(k) : n;
  const t8 = { t: "What you can do", h: "<p>The T8L has no menu to choose what its switches send. RadioMaster's own web page for the T8L can change some of it.</p><p>The easy way: click another switch in the picture on the Live page, and put the function there.</p>" };
  const model = { t: "Make a model just for games", h: `<p>Then nothing changes for what you fly.</p><ol><li>Press ${kb("MDL")}${R.color ? " and hold it for the list of models" : ""}, choose an empty place and make a new model.</li><li>In the model setup, set <b>Internal RF</b> and <b>External RF</b> to <b>Off</b>. The radio then sends nothing into the air, and reacts faster on USB.</li><li>The four joystick directions are already on channels 1 to 4. Their order doesn't matter, the check finds out.</li></ol>` };
  return {
    radio: { t: `Set up the ${R.name}`, p: "From the USB cable to every switch working.", s: R.edge ? [con, model, S1.mix(), S1.usb(), S1.check] : [con, { ...t8, t: "Its switches" }, S1.check] },
    dirt: { t: "Set up Dirt Town", p: "Once, and then it works every time.", s: [
      { t: "BoxStick is sending", h: "<p>BoxStick shows itself to the game as an Xbox controller. Your radio must be connected and sending.</p>", ok: () => S.running, yes: "Sending to the game.", no: "Not sending yet." },
      { t: "Measure the joysticks", h: `<p>So that all the way is really full speed.</p><p><button class="btn main" data-do="measure">Start</button></p>`, ok: () => measured(), yes: "Measured." },
      { t: "Switch the radio itself off in the game", h: "<p>This is the most important one. In Dirt Town, open the settings and go to <b>Controls</b>. Your radio is in the list too, for example as <b>OpenTX Radiomaster Boxer</b>.</p><p>Set it to <b>Off</b>. Otherwise the game reads your radio twice, and the machine does strange things. Leave the Xbox controller on.</p>" },
      { t: "Play in a borderless window", h: "<p>Then you see BoxStick's small label in the corner of the game, with the machine you're in, and BoxStick can read the machine's name.</p>" },
      { t: "Teach it the machines", h: `<p>Get into each machine once and press its key. From then on BoxStick finds it by itself.</p><table class="plan">${I.machines.filter(q => q.key).map(q => `<tr><td>${esc(q.name)}</td><td>${kb(q.key)}</td><td>${q.learned ? "learned" : "not yet"}</td></tr>`).join("")}</table>`, ok: () => I.machines.filter(q => q.key).every(q => q.learned), yes: "All machines are learned.", no: "Some machines aren't learned yet. You can do them later." },
      { t: "Dig", h: "<p>On the Live page you see what every joystick and switch does on the machine you're in. Click one to change it.</p><p>Move the mouse or press a key, and the joysticks let go. Move a joystick, and they take over again.</p>" }] },
    game: { t: "Set up another game", p: "BoxStick works with every game that knows an Xbox controller.", s: [
      { t: "Save what you have", h: `<p>First save your Dirt Town controls under a name, so you can always go back.</p><p><button class="btn main" data-go="setups">Open Setups</button></p>`, ok: () => I.setups.length > 0, yes: "Something is saved.", no: "Nothing is saved yet." },
      { t: "Stop looking for machines", h: `<p>BoxStick finds the machine by Dirt Town's screen. Another game doesn't have that, so choose the controls yourself.</p><div class="rows">${row("Find the machine by itself", "Switch it off for another game.", sw("auto_machine", I.auto_machine))}</div>`, ok: () => !I.auto_machine, yes: "It's off." },
      { t: "Choose the controls to start from", h: `<p><b>On foot</b> is the plainest: the joysticks are the two sticks of an Xbox controller. For a game with diggers, start from <b>Excavator</b>.</p><div class="seg" style="background:var(--raise)">${I.machines.map(q => `<button data-mach="${q.id}">${q.name}</button>`).join("")}</div>` },
      { t: "In the game", h: "<p>Start the game and choose the <b>Xbox controller</b> in its control settings. If your radio is in that list as well, switch it off there, or the game reads it twice.</p><p>In a game like Farming Simulator you choose for every action which stick or button does it. Push the joystick when the game asks for it.</p>" },
      { t: "Change what isn't right", h: `<p>Click a joystick or switch on the Live page and choose something else. It can be any controller button or any key of the keyboard.</p><p><button class="btn main" data-go="live">Open the Live page</button></p>` },
      { t: "Save it for this game", h: `<p>Save it in Setups under the game's name. Going back to Dirt Town is then one click: press Use at your Dirt Town setup.</p><p><button class="btn main" data-go="setups">Open Setups</button></p>`, ok: () => I.setups.length > 1, yes: "Two setups are saved.", no: "Not saved yet." }] },
    more: moreGuide(),
    mixed: { t: "A joystick direction is missing or mixed up", s: !R.edge ? [t8, S1.check] : [
      { t: "What it looks like", h: `<p>One direction of a joystick does nothing, or turning a dial moves a joystick. The bars on the Live page show it.</p><p>${R.adv ? "It happens when a joystick channel is on <b>Sim</b> in the radio and you also send the dials. EdgeTX up to 2.10 then gives the place of that joystick to a dial, and the PC gets them in each other's places." : "It happens when a dial or switch is on the channel of a joystick."}</p>`, ...(R.id === "boxer" ? { ok: () => S.radio && !I.lost, yes: "All four directions arrive now.", no: "One direction is lost now." } : {}) },
      R.adv ? { t: "Put the joysticks on Axis", h: `<ol>${usbMenu()}<li>Set all four to <b>Axis</b>: CH1 <b>rotX</b>, CH2 <b>rotY</b>, CH3 <b>rotZ</b> and CH4 <b>Z</b>. Not one of them may stay on <b>Sim</b>.</li><li>No axis may be used twice${DIAL.length ? `. The dials use ${and(R.more.dials.map(q => q[2]))}` : ""}.</li></ol>` } : { t: "Look at the channels", h: `<p>Press ${kb("MDL")} and go to <b>MIXES</b>. Channels 1 to 4 are only for the joysticks. Move anything else to the channel from the tables in the guides.</p>` },
      S1.replug, ...(R.id === "boxer" ? [] : [S1.check])] },
    six: { t: "The six small buttons don't work", s: [
      { t: "Why this happens", h: "<p>In the radio the six buttons are one switch with six positions. It has to learn them once in its calibration. Without that it sends the same for every button, or the wrong one.</p>" },
      { t: "Calibrate the radio", h: `<ol><li>Hold ${kb("SYS")} and go to <b>Hardware</b>.</li><li>Choose <b>Calibration</b> and do what the screen says.</li><li>When it asks you to move the joysticks and dials, do that, and also press the six buttons <b>one after another from left to right, with a second in between</b>.</li><li>Finish it on the radio.</li></ol>` },
      { t: "Try them", h: "<p>Choose <b>USB Joystick</b> again and press each button. It lights up in the picture on the Live page.</p><p>Pressing the same button twice counts once, because the radio only tells when another one is chosen.</p>" }] },
    half: { t: "A joystick doesn't go all the way", s: [
      { t: "Why this happens", h: "<p>The bar on the Live page stops before the end, for example at 80%. Handles, clamps or bands stop the stick before its own end, so the radio never sends the full amount.</p>" },
      { t: "Measure the joysticks", h: `<p>BoxStick learns how far they really go and makes that the full amount.</p><p><button class="btn main" data-do="measure">Start</button></p>`, ok: () => measured(), yes: "Measured. Do it again after you change something on the joysticks." }] },
    wrongway: { t: "A switch works the wrong way round", s: [
      { t: "Why this happens", h: "<p>Many things in the game go on and off with the same key. BoxStick can't see which of the two it is. When the game switches it off by itself, your switch no longer matches.</p>" },
      { t: "Flick it", h: "<p>Flick the switch there and back quickly. That counts as one press, and it matches again.</p>" },
      { t: "Or choose another way", h: `<p>Click the switch on the Live page. Under what it does you choose: on here and off when it goes back, one press, or hold it down.</p><p><button class="btn main" data-go="live">Open the Live page</button></p>` }] },
    old: { t: "I changed the radio, but nothing changed", s: [S1.replug,
      { t: "Is it the right model?", h: "<p>Every model in the radio has its own channels and USB settings. The name on its main screen must be the model you changed.</p>" }, ...(R.id === "boxer" && I.auto ? [] : [S1.check])] },
    connect: { t: "The radio doesn't show up", s: [con] },
    none: { t: m(a, "A switch") + (a ? " doesn't arrive" : " does nothing"), s: R.edge ? [S1.mix(one), S1.usb(one), S1.check] : [t8, S1.check] },
    overlap: { t: a ? `${m(a)} and ${m(b)} overlap` : "Two switches do the same", s: R.edge ? [{ t: "Why this happens", h: `<p>${R.adv ? "Every position of a switch has its own button number. When two switches use the same number, the PC can't tell them apart." : "Two switches are on the same channel, or one switch is used on two channels."}</p><p>First make sure every switch has its own channel. ${R.adv ? "Then give them numbers that aren't used twice." : ""}</p>` }, S1.mix(two), S1.usb(two), S1.check] : [t8, S1.check] },
    double: { t: "The machine moves strangely or twice", s: [
      { t: "Is the radio itself off in the game?", h: "<p>In Dirt Town, open the settings and go to <b>Controls</b>. Your radio must be <b>Off</b> there. Only the Xbox controller is on.</p>" },
      { t: "Is Steam changing the controller?", h: "<p>In Steam, right-click the game and choose <b>Properties</b>, then <b>Controller</b>. Choose <b>Disable Steam Input</b>.</p>" },
      { t: "Is another program sending too?", h: "<p>HandStick also makes an Xbox controller. Close it when you use BoxStick.</p>" },
      { t: "Does a joystick rest beside the middle?", h: `<p>Let go of both and look at the bars on the Live page. If one isn't empty, measure the joysticks again.</p><p><button class="btn main" data-do="measure">Measure again</button></p>` }] },
    late: { t: "The machine starts moving too late", s: [
      { t: "Make the dead zone small", h: `<p>${Object.values(I.travel).some(q => q.slack > .06) ? "Your joysticks don't come back to exactly the same place, so the dead zone is bigger than you chose. Tighten the bands, then measure again." : "Your joysticks come back well, so the dead zone can be small."}</p><p><button class="btn main" data-do="measure">Measure again</button> <button class="btn" data-go="feel">Open Feel</button></p>` },
      { t: "Skip the game's own dead zone", h: `<p>Push a joystick a little. If the red bar on the Live page moves, but the machine doesn't, the game has a dead zone of its own. Raise <b>Skip the game's own dead zone</b> on the Feel page until the machine starts right away.</p><p><button class="btn main" data-go="feel">Open Feel</button></p>` }] }
  };
}

/* ---- the check: every joystick and every switch once */
let teachWas = "";
function teachView() {
  const m = S.teach, w = $("#wizard"); if (!m) { if (teachWas) { teachWas = ""; w.hidden = true; speechSynthesis?.cancel(); act("info").then(draw); } return false; }
  const key = [m.step, m.sw, m.pos, m.say, m.back, m.seen, m.slow, m.step === "done"].join(); if ($("#traw")) $("#traw").innerHTML = (S.raw || []).map((v, i) => `<i style="--v:${v}"><b></b>${i + 1}</i>`).join(""); if (key === teachWas) return true; const talk = teachWas.replace(/,\d+,(true|false),(true|false)$/, "") !== key.replace(/,\d+,(true|false),(true|false)$/, ""); teachWas = key;
  const k = m.sw, pr = k && press(k), sp = k && springs(k), six = k && one(k), done = m.step === "done", nm = k && swName(k);
  let [t, p] = done ? (m.problems.length ? ["Checked", `${m.problems.length === 1 ? "One thing isn't" : m.problems.length + " things aren't"} right yet. BoxStick shows you how to fix it.`] : ["Everything works", "BoxStick now knows exactly what your radio sends."])
    : m.step === "still" ? ["Let go of everything", "Leave the joysticks and switches alone for a moment."] : m.step === "axis" ? [m.say, "All the way."] : m.step === "top" ? ["Put every switch up", "Away from you. Switches you press in must be out. Then press Continue."]
      : m.step === "dial" ? [[slides(R, k) ? `Push ${k} all the way down` : `Turn ${k} all the way to the left`, slides(R, k) ? `Now push ${k} all the way up` : `Now turn ${k} all the way to the right`, `Put ${k} back in the middle`, `Turn the dial ${k} to the right`][m.pos], ["Then press Continue.", "", "As good as you can.", "About half way round is enough."][m.pos]]
      : m.step === "six" ? ["Press the six small buttons, one after another", `From left to right, then the first one again. ${m.seen} of 6 seen.`]
      : [six || sp ? `Press ${nm} and hold it` : pr ? `Press ${nm} in` : m.of === 3 ? (m.pos === 1 ? `Flip ${nm} to the middle` : `Now flip ${nm} all the way down`) : `Flip ${nm} down`, R.sw[k]?.back ? "It's on the back." : "The red ring shows where it is."];
  if (m.back) [t, p] = m.step === "axis" ? ["Good. Now let go", ""] : [six || sp ? "Good. Now let go" : pr ? `Good. Press ${nm} out again` : `Good. Put ${nm} back up`, ""];
  if (talk) speak(t);
  const at = m.step === "axis" ? R.sticks[/left joy/.test(m.say) ? 0 : 1] : m.step === "dial" ? spotOf(R, k) : m.step === "six" ? [620, R.six[0][1]] : k?.startsWith("TR") ? R.more.at[k[2] - 1] : six ? R.six[+k[2] - 1] : k ? R.sw[k].at : null, ring = at ? `<circle cx="${at[0]}" cy="${at[1]}" r="${m.step === "axis" ? R.r + 26 : 32}" fill="none" stroke="#E8263F" stroke-width="7" class="ring"/>` : "";
  w.hidden = false; w.innerHTML = `<div class="bar"><i style="width:${done ? 100 : m.part * 100}%"></i></div><div class="wiz"><div class="do"><h1>${t}</h1><p>${p}</p>${m.slow && !done && !m.back && m.step !== "top" && !(m.step === "dial" && !m.pos) ? `<div class="now bad">Nothing arrives yet.</div>` : ""}</div><div class="tpic">${radioSVG(R, false).replace("</svg>", ring + "</svg>")}</div></div>
    <div class="foot"><button class="btn quiet" data-do="tstop">${done ? "Close" : "Stop"}</button><span class="gap"></span>${done ? `<button class="btn" data-do="teach">Check again</button><button class="btn main big" data-do="tdone">${m.problems.length ? "Show me" : "Done"}</button>` : m.step === "top" ? `<button class="btn main big" data-do="tgo">Continue</button>` : m.step === "dial" && !m.pos ? `<button class="btn" data-do="tskip">Not set up, go on</button><button class="btn main big" data-do="tgo">Continue</button>` : m.step === "still" || m.back ? "" : m.quick ? `<span id="traw" class="traw"></span>` : `<button class="btn ${m.slow ? "main" : ""}" data-do="tskip">Nothing happens, go on</button>`}</div>`;
  return true;
}

/* ---- measuring */
const STEP = { rest: ["Let go of both joysticks", "Leave them alone for a moment."], round: ["Push both joysticks all the way round", "Slowly, along the edge, right to the end. Then let go."], flick: ["Push a joystick, then let go of it", "Three times with the left one and three times with the right one. Any direction is fine. Wait until it stands still in the middle, then push again."], done: ["Done", "All the way is now full speed."] };
const speak = t => { try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(t); u.lang = "en-US"; speechSynthesis.speak(u); } catch { } };
function wizard() {
  const m = S.measure, w = $("#wizard"); if (!m) { if (wizStep) { wizStep = null; w.hidden = true; speechSynthesis?.cancel(); draw(); } return; }
  const t = STEP[m.step], n = ["rest", "round", "flick", "done"].indexOf(m.step);
  if (wizStep !== m.step) {
    wizStep = m.step; w.hidden = false; speak(t[0] + ". " + t[1]);
    w.innerHTML = `<div class="bar"><i style="width:${n * 33.4}%"></i></div><div class="wiz"><div class="do"><h1>${t[0]}</h1><p>${t[1]}</p><div class="now" id="wnow"></div>${n === 3 ? `<div class="res">${AX.map((a, i) => `<b>${a}</b><span>${pc((m.result[i].hi - m.result[i].lo) / 2)} of the radio's way</span><span>rests within ${(m.result[i].slack * 100).toFixed(1)}%</span>`).join("")}</div>` : ""}</div><canvas id="wpad"></canvas></div>
      <div class="foot">${n === 3 ? `<button class="btn" data-do="measure">Do it again</button><span class="gap"></span><button class="btn main big" data-do="mstop">Done</button>` : `<button class="btn quiet" data-do="mstop">Stop</button><span class="gap"></span><p>Nothing moves in the game meanwhile.</p>${n === 2 ? `<button class="btn main" data-do="mfin">Good enough, finish</button>` : ""}`}</div>`;
  }
  const now = $("#wnow"), miss = m.step === "round" ? ["left joystick to the left", "left joystick to the right", "left joystick back", "left joystick forward", "right joystick back", "right joystick forward", "right joystick to the left", "right joystick to the right"].filter((_, i) => m.reached[i >> 1][i & 1] < 1) : [];
  now.className = "now" + (m.why && n < 3 ? " bad" : m.step === "round" && !miss.length ? " go" : ""); now.textContent = n === 3 ? "" : m.why || (m.step === "round" ? (miss.length ? miss.length > 4 ? "" : "Still: " + miss[0] : "Good. Now let go.") : m.step === "flick" ? `Left ${m.count[0]} of 3, right ${m.count[1]} of 3` : "");
  const [g, W, H] = fit($("#wpad")), r = Math.min(W / 4 - 14, H / 2 - 24), A = S.axes || [], T = I.travel;
  [[0, 1], [3, 2]].forEach(([x, y], k) => {
    const cx = W * (k ? .75 : .25), cy = H / 2 - 8; g.lineWidth = 2; g.strokeStyle = COL.line; g.fillStyle = "#1B1F24"; g.beginPath(); g.arc(cx, cy, r, 0, 7); g.fill(); g.stroke();
    if (n > 0) [[x, 0, Math.PI], [x, 1, 0], [y, 0, Math.PI / 2], [y, 1, -Math.PI / 2]].forEach(([a, s, an]) => { const v = m.reached[a][s]; g.strokeStyle = v >= 1 ? "#58C48A" : "#4A535E"; g.lineWidth = 8; g.beginPath(); g.arc(cx, cy, r - 7, an - .62, an + .62); g.stroke(); });
    g.fillStyle = COL.hot; g.beginPath(); g.arc(cx + (A[x] || 0) * (r - 14), cy - (A[y] || 0) * (r - 14), r * .13, 0, 7); g.fill(); g.fillStyle = COL.soft; g.font = "650 15px Archivo"; g.textAlign = "center"; g.fillText(k ? "Right" : "Left", cx, H - 4);
  });
}

function busyWith(src, m) {                               // positions that change what the others do
  const i = src[0] === "b" ? +src.slice(1) : -1, B = I.bindings.filter(b => mine(b, m) && !quiet(b));
  if (I.camera_switch?.type === "button" && I.camera_switch.index === i) return "The right joystick moves the camera";
  if (i === 10 && B.some(b => (b.only_if || []).includes(10))) return digs(m) ? "Drive: the left joystick moves the tracks" : "SC does other things";
  if (i === 9 && B.some(b => (b.unless || []).includes(10))) return digs(m) ? "Dig: the joysticks move the arm" : "SC does its normal things";
  return "";
}

/* ---- does it work? What a control needs to be on and off, and which others get in its way */
let sureStd = false;
const grp = i => swOf(i) || i;
function needs(b) {
  const on = new Set(b.only_if || []), off = new Set(b.unless || []), c = I.camera_switch?.type === "button" ? I.camera_switch.index : null;
  if (b.src_type === "button") (b.invert ? off : on).add(b.src_index);
  if (b.layer === "Camera") c === null ? on.add(-1) : on.add(c); if (b.layer === "Layer A" && c !== null) off.add(c);
  return [on, off];
}
function clash(L) {                                        // can all of these be on at the same time? Gives the two that can't
  const on = new Set(), off = new Set(); L.forEach(b => { const [x, y] = needs(b); x.forEach(i => on.add(i)); y.forEach(i => off.add(i)); });
  for (const i of on) { if (i === -1) return ["the camera switch", "there is none"]; if (off.has(i)) return [`${swOf(i)} ${SW[swOf(i)]?.[i]}`, "not " + SW[swOf(i)]?.[i]]; for (const j of on) if (i < j && swOf(i) && swOf(i) === swOf(j)) return [`${swOf(i)} ${SW[swOf(i)][i]}`, SW[swOf(j)][j]]; }
  return null;
}
const dstId = b => b.dst_kind + ":" + (b.dst_kind === "set" ? b.dst_set : b.dst_kind === "key" ? b.dst_key.toUpperCase() : b.dst_kind === "mouse" ? b.dst_mouse : b.dst_kind === "axis" ? b.dst_axis : I.output === "xbox" ? b.dst_xbutton : b.dst_button);
const DRIVE = ["LeftY", "RT", "LT"];
const where = b => srcName(b).replace(/^(Left|Right)/, t => t.toLowerCase());
function verdict(b, i, m, gone = []) {                    // gone: controls that will move away when this is chosen
  const from = b.src_type === "axis" ? dialOf(b) : swOf(b.src_index); if (from && !sends(from)) return ["bad", "Your radio doesn't send this yet. The Radio page shows how to set it up."];
  if (b.dst_kind === "set") return I.bindings.some((o, n) => n !== i && !gone.includes(n) && mine(o, m) && o.dst_kind === "set" && o.dst_set === b.dst_set) ? ["bad", "The other dial changes the same thing."] : ["ok", "Works"];
  const no = clash([b]); if (no) return ["bad", `Never works: it needs ${no[0]}, and at the same time ${no[1]}.`];
  const others = I.bindings.map((o, n) => [o, n]).filter(([o, n]) => n !== i && !gone.includes(n) && mine(o, m) && !clash([b, o])).map(q => q[0]), notes = [];
  for (const o of others) {
    if (o.dst_kind === "set" || ((o.follow || b.follow) && dstId(o) === dstId(b))) continue; if (b.src_type === "axis" && o.src_type === "axis" && o.src_index === b.src_index && dstId(o) !== dstId(b) && dialOf(b)) continue;
    const same = o.src_type === b.src_type && o.src_index === b.src_index && !!o.invert === !!b.invert;
    if (dstId(o) === dstId(b)) {
      if (quiet(o)) return ["bad", "Won't work: LB is already held down all the time on this machine."];
      if (o.mix_with && b.mix_with) continue;
      if (b.dst_kind === "axis" || (b.dst_kind === "mouse" && /^Move/.test(b.dst_mouse))) return ["bad", `Fights with ${o.name} (${where(o)}): both move the ${dstName(b)}.`];
      if (same) return ["bad", `Double: ${o.name} is already on this switch.`];
      notes.push(`Does the same as ${o.name} (${where(o)}), because it is the same ${b.dst_kind === "key" ? "key" : "button"}. Both work.`);
    } else if (same && !quiet(o) && !b.mix_with && !o.mix_with && !(b.src_type === "axis" && b.dst_kind === "axis" && o.dst_kind === "axis" && DRIVE.includes(b.dst_axis) && DRIVE.includes(o.dst_axis))) notes.push(`Happens together with ${o.name}, at the same moment.`);
  }
  if (b.src_type === "button" && !swOf(b.src_index) && home(b.src_index)) return ["bad", `Won't work: the ${R.name} has no ${swName(home(b.src_index))}. Choose another switch for this.`];
  if (b.src_type === "button" && ["key", "button"].includes(b.dst_kind) && swOf(b.src_index)) for (const o of I.bindings.filter((o, n) => n !== i && !gone.includes(n) && mine(o, m) && !quiet(o)))
    if (o.src_type === "button" && o.src_index !== b.src_index && swOf(o.src_index) === swOf(b.src_index) && dstId(o) === dstId(b)) notes.push(`Does the same as ${o.name} (${where(o)}), because it is the same ${b.dst_kind === "key" ? "key" : "button"}.`);
  if (b.src_type === "button") {
    const k = swOf(b.src_index), dep = I.bindings.some((o, n) => n !== i && mine(o, m) && !quiet(o) && [...(o.only_if || []), ...(o.unless || [])].some(x => swOf(x) === k) && swOf(o.src_index) !== k);
    if (k === "SD" && dep) notes.push(digs(m) ? "SD also changes between digging and driving." : "SD also changes what SC does.");
    if (I.camera_switch?.type === "button" && swOf(I.camera_switch.index) === k) notes.push(`${k} also switches the camera.`);
    if (!b.pulse && b.dst_kind !== "axis" && latch(k)) notes.push("It stays on until you press another of the six buttons."); else if (!b.pulse && b.dst_kind !== "axis" && !springs(k) && b.toggle) notes.push("It stays on until you flip the switch back.");
  }
  return notes.length ? ["warn", notes[0]] : ["ok", "Works"];
}

/* ---- one joystick or switch and all it does */
/* what a switch does with its key: follow the switch, press once, or hold */
const HOWS = { flip: "On here, off when it goes back", in: "One press when it gets here", hold: "Holds it down while it is here" };
const howOf = b => b.pulse === "in" ? "in" : b.pulse ? "flip" : "hold", lever = b => b.src_type === "button" && swOf(b.src_index) && !springs(swOf(b.src_index)) && !latch(swOf(b.src_index)) && ["key", "button"].includes(b.dst_kind) && !quiet(b);
const HOWT = { flip: "Presses the key once each way, for things the game turns on and off with the same key. Wrong way round? Flick the switch there and back quickly.", in: "Moving it back does nothing.", hold: "Lets go when it moves back." };
const howSel = (b, at) => `<select ${at} aria-label="How ${esc(b.name)} works">${Object.entries(HOWS).map(([k, t]) => `<option value="${k}" ${howOf(b) === k ? "selected" : ""}>${t}</option>`).join("")}</select>`;
function bindLine(q, src, n) { const v = q && verdict(q.b, q.i, who); if (v && v[0] !== "ok") n[v[0]]++;
      return q ? `<div class="bind" data-b="${q.i}"><i class="st ${v[0]}"></i><div><h2>${esc(q.b.name)}</h2><p>${esc(cap(dstName(q.b)))}${cond(q.b)}</p>${v[0] !== "ok" ? `<p class="why ${v[0]}">${esc(v[1])}</p>` : ""}${lever(q.b) ? `<div class="how">${howSel(q.b, `data-how="${q.i}"`)}<small>${HOWT[howOf(q.b)]}</small></div>` : ""}</div><div class="end">
        ${q.b.src_type === "axis" && !dialOf(q.b) && I.feel.mode !== "old" ? `<small>Strength</small><input type="range" min=".3" max="2.5" step=".05" value="${q.b.sens ?? 1}" data-sens="${q.i}" aria-label="Strength of ${esc(q.b.name)}"><span class="val">${pc(q.b.sens ?? 1)}</span>` : ""}
        ${q.b.src_type === "axis" ? `<small>Reverse</small><input type="checkbox" class="switch" data-inv="${q.i}" ${q.b.invert ? "checked" : ""} aria-label="Reverse ${esc(q.b.name)}">` : ""}${q.b.mix_with ? "" : dialOf(q.b) && R.more ? `<button class="btn" data-dial="${dialOf(q.b)}">Change</button>` : `<button class="btn" data-pick="${q.i}">Change</button>`}${dialOf(q.b) && R.more ? "" : `<button class="btn quiet" data-edit="${q.i}">More</button>`}</div></div>`
        : `<div class="bind none"><i class="st ${busyWith(src, who) ? "ok" : ""}"></i><div><p>${busyWith(src, who) || "Nothing yet"}</p></div><div class="end"><button class="btn" ${R.more && /^a[4-7]$/.test(src) && DIAL[src[1] - 4] ? `data-dial="${DIAL[src[1] - 4]}"` : `data-pick="new" data-src="${src}"`}>Choose</button></div></div>`; }
const notYet = (t, n) => `<h2 class="group">${t}</h2><div class="rows">${row("Your radio doesn't send " + n + " yet", "It is a few minutes of work in the radio's menu, once.", `<button class="btn" data-guide="more">Show me how</button>`)}</div>`;
function extraBlocks(block) {
  const T = [1, 2, 3, 4, 5, 6, 7, 8].filter(i => sends("TR" + i));
  return (DIAL.some(sends) ? `<h2 class="group">Dials</h2>${DIAL.filter(sends).map(k => block(title(k), "a" + (4 + DIAL.indexOf(k)))).join("")}` : notYet("Dials", "the dials"))
    + (!SW.SW1 ? "" : sends("SW1") ? `<h2 class="group">Six small buttons</h2>${[1, 2, 3, 4, 5, 6].map(i => block("Button " + i, "b" + (33 + i))).join("")}` : notYet("Six small buttons", "the six small buttons"))
    + (!R.more.trims ? "" : T.length ? `<h2 class="group">Trim buttons</h2>${T.map(i => block(TRIM[i - 1], "b" + (39 + i))).join("")}` : notYet("Trim buttons", "the trim buttons"));
}
function bindBlock(t, src, L, n) { const [ty, ix] = [src.startsWith("a") ? "axis" : "button", +src.slice(1)], a = L.filter(q => q.b.src_type === ty && q.b.src_index === ix); return `<div class="inp"><b>${t}</b><div>${a.map(q => bindLine(q, src, n)).join("") || bindLine(null, src, n)}${a.length && ty === "button" ? `<button class="add" data-pick="new" data-src="${src}">Add another</button>` : ""}</div></div>`; }

/* ---- adding a machine, and taking over controls from another one */
let dlg = null;
const mopts = (on, but) => I.machines.filter(m => m.id !== but).map(m => `<option value="${m.id}" ${m.id === on ? "selected" : ""}>${esc(m.name)}</option>`).join("");
function openDlg(d) { dlg = d; busyPick = true; act("info").then(dlgView); }
function groups() {                                       // the controls per joystick and switch, for one machine
  const hold = b => quiet(b) ? "right" : b.src_type === "axis" ? (b.src_index < 2 ? "left" : b.src_index < 4 ? "right" : (R.more && dialOf(b)) || "other") : swOf(b.src_index) || "other";
  const G = m => { const g = {}; I.bindings.forEach((b, i) => { if (mine(b, m)) (g[hold(b)] ||= []).push(i); }); return g; };
  const sig = (g, k) => (g[k] || []).map(i => { const q = I.bindings[i]; return [q.name, dstId(q), mode(q), q.src_index, !!q.invert, q.sens ?? 1].join(); }).sort().join(";");
  const a = G(dlg.from), b = G(dlg.to), txt = (g, k) => uniq((g[k] || []).map(i => I.bindings[i]).filter(q => !quiet(q)).map(q => q.name)).join(", ") || "nothing";
  return ["left", "right", ...Object.keys(SW), ...DIAL, "other"].filter(k => a[k] || b[k]).map(k => ({ k, take: a[k] || [], drop: b[k] || [], name: k === "left" ? "Left joystick" : k === "right" ? "Right joystick" : k === "other" ? "Other buttons and dials" : title(k), same: sig(a, k) === sig(b, k), was: txt(b, k), gets: txt(a, k) }));
}
function dlgView() {
  if (!dlg) return; const e = $("#edit"), d = dlg, foot = (t, more = "") => `<div class="foot">${more}<span class="gap"></span><button type="button" class="btn" id="ecancel">Cancel</button><button class="btn main" ${d.k === "imp" && !d.on.size ? "disabled" : ""}>${t}</button></div>`; e.hidden = false;
  if (d.k === "imp") {
    const L = groups(); d.on ||= new Set(L.map(g => g.k)); const y = $("form", e)?.scrollTop || 0;
    e.innerHTML = `<form style="width:min(760px,94vw)"><h1>Import controls</h1><p>What you tick is copied to ${esc(mname(d.to))}, and takes the place of what is there now. The rest stays.</p>
      <div class="f"><span>From</span><div><select id="dfrom">${mopts(d.from, d.to)}</select></div><span>To</span><div><select id="dto">${mopts(d.to, d.from)}</select></div></div>
      <div class="opts">${L.map(g => `<label class="opt ${d.on.has(g.k) ? "on" : ""}"><input type="checkbox" data-grp="${g.k}" ${d.on.has(g.k) ? "checked" : ""}><span><b>${esc(g.name)}</b><small>Gets: ${esc(g.gets)}</small>${!g.same ? `<small class="was">Now: ${esc(g.was)}</small>` : ""}</span><em>${g.same ? "Already the same" : ""}</em></label>`).join("")}</div>${foot("Import", `<button type="button" class="btn quiet" data-do="dall">${d.on.size === L.length ? "Untick all" : "Tick all"}</button>`)}</form>`;
    return void ($("form", e).scrollTop = y);
  }
  const m = I.machines.find(q => q.id === d.id), key = m ? m.key : I.free_keys[0], keys = [...(m?.key ? [m.key] : []), ...I.free_keys];
  e.innerHTML = `<form><h1>${m ? "Edit the machine" : "Add a machine"}</h1><div class="f"><span>Name</span><input type="text" id="dname" maxlength="24" value="${esc(m?.name)}" placeholder="For example Grader">
    ${m ? "" : `<span>Starts with</span><div><select id="dsrc">${mopts(S.machine === "foot" ? "excavator" : S.machine).replace(/<\/option>/g, "'s controls</option>").replace("On foot's controls", "The walking controls")}<option value="">Nothing, I choose everything myself</option></select></div>`}
    <span>Key</span><div><select id="dkey">${keys.map(k => `<option ${k === key ? "selected" : ""}>${k}</option>`).join("")}<option value="" ${key ? "" : "selected"}>No key</option></select><small style="color:var(--soft)">Get in and press it once in the game, and BoxStick finds the machine by itself. Choose one the game doesn't use.</small></div></div>
    ${foot(m ? "Save" : "Add", m ? `<button type="button" class="btn quiet" data-do="mdel">${d.sure ? "Yes, remove it with its controls" : "Remove"}</button>` : "")}</form>`; $("#dname").focus();
}
/* everything Dirt Town can do per kind of machine, with its own keys. how: "in" taps when the switch gets there, "flip" taps every time it is flipped,
   "hold" as long as it is there. is: what does the same through the controller. No key: it belongs on a joystick */
const kindOf = m => m === "foot" ? "" : digs(m) ? "excavator" : ["dozer", "rampant", "loader", "hauler"].includes(m) ? m : I.bindings.some(b => mine(b, m) && /^Blade (pitch|angle)/.test(b.name)) ? "dozer" : "other";
const TILTER = "Only with the Tiltrotator on the arm.";
const GAME = [["Driving", [
  ["Drive forward and back", null, "", "dozer rampant loader hauler other", "axis:LeftY axis:RT"], ["Steer", null, "", "dozer rampant loader hauler other", "axis:LeftX"], ["Tracks", null, "", "excavator", "axis:LT axis:RT"],
  ["Brake", "Space", "hold", "loader hauler other", "button:DpadLeft"], ["Range 1", "1", "in", "*"], ["Range 2", "2", "in", "*"], ["Range 3", "3", "in", "dozer rampant loader hauler other"], ["Range 4", "4", "in", "rampant loader hauler other"], ["Lift the rear axle", "H", "flip", "hauler other"]]],
["Blade, arm and bucket", [
  ["Blade height", null, "", "dozer rampant", "axis:RightY"], ["Blade tilt", null, "", "dozer rampant", "axis:RightX"], ["Blade angle, key Q", "Q", "hold", "dozer rampant", "button:DpadLeft"], ["Blade angle, key E", "E", "hold", "dozer rampant", "button:DpadRight"],
  ["Blade pitch, key X", "X", "hold", "dozer rampant", "button:DpadUp"], ["Blade pitch, key Z", "Z", "hold", "dozer rampant", "button:DpadDown"], ["Float", "N", "flip", "dozer rampant other", "button:B"],
  ["Arm up and down", null, "", "loader other", "axis:RightY"], ["Bucket", null, "", "loader other", "axis:RightX"], ["Bed up and down", null, "", "hauler", "axis:RightY"],
  ["Swing", null, "", "excavator", "axis:LeftX"], ["Arm", null, "", "excavator", "axis:LeftY"], ["Boom", null, "", "excavator", "axis:RightY"], ["Bucket", null, "", "excavator", "axis:RightX"], ["Claw close", "O", "hold", "excavator"], ["Claw open", "U", "hold", "excavator"], ["Claw turn left", "Q", "hold", "excavator", "", TILTER], ["Claw turn right", "E", "hold", "excavator", "", TILTER], ["Claw tilt left", "O", "hold", "excavator", "", TILTER], ["Claw tilt right", "U", "hold", "excavator", "", TILTER],
  ["Claw grip close", "Alt+O", "hold", "excavator", "", TILTER], ["Claw grip open", "Alt+U", "hold", "excavator", "", TILTER]]],
["Grade", [
  ["Hold grade", "/", "flip", "dozer rampant excavator", "button:A"], ["Auto level", "/", "flip", "loader other", "button:A"], ["Hold grade while held", "Space", "hold", "excavator"], ["Grade offset up", ".", "in", "dozer rampant excavator loader other"], ["Grade offset down", ",", "in", "dozer rampant excavator loader other"],
  ["Grade area", "Tab", "in", "dozer rampant excavator loader other"], ["Tilt lock", "H", "flip", "dozer rampant excavator"], ["Grade grid", "G", "flip", "*"]]],
["Attachments", [
  ["Hitch", "T", "flip", "dozer rampant loader hauler other"], ["Change attachment", "R", "in", "excavator loader other"], ["Attachment lock", "Y", "flip", "excavator loader other"], ["Attachment lever, key Q", "Q", "hold", "loader hauler other"], ["Attachment lever, key E", "E", "hold", "loader hauler other"],
  ["Winch in", "X", "hold", "other"], ["Winch out", "Z", "hold", "other"]]],
["The rest", [
  ["Horn", "M", "hold", "*", "button:DpadRight"], ["Warning light", "B", "flip", "excavator loader hauler other"], ["Change view", "C", "in", "*", "button:RS"], ["Look behind", "V", "hold", "*", "button:LS"], ["Put the machine back", "Backspace", "in", "*", "button:Back"], ["Pause", "Esc", "in", "*", "button:Start"]]]]
  .flatMap(([part, L]) => L.map(([name, k, how, kinds, is, tip]) => ({ name, how, part, tip, kinds: kinds.split(" "), is: [...(k ? ["key:" + k.toUpperCase()] : []), ...(is ? is.split(" ") : [])], game: true, src_type: "button", src_index: -1, dst_kind: "key", dst_key: k, layer: "Always", invert: false, threshold: .5, direction: "+", scale: 1 })));
const gameFor = m => { const k = kindOf(m); return !k ? [] : GAME.filter(g => (g.kinds.includes("*") || g.kinds.includes(k))); };
/* the controls that do it now. The d-pad means the blade on a dozer, so there it is not the horn */
const doing = (g, m) => { const blade = /^(dozer|rampant)$/.test(kindOf(m)), L = I.bindings.filter(b => mine(b, m) && !quiet(b) && b.dst_kind !== "set" && b.layer !== "Camera" && g.is.includes(dstId(b)) && !(blade && g.name === "Horn" && b.dst_kind === "button")); return g.dst_key || g.name === "Tracks" ? L : L.filter(b => b.src_type === "axis"); };
const stripGame = c => { for (const k of ["game", "how", "part", "kinds", "is", "tip"]) delete c[k]; return c; };
const places = L => uniq(L.map(b => where(b) + (b.only_if?.includes(10) ? " with SD flipped" : ""))).join(", ");
const howFor = (b, ix = pick.ix) => { const k = swOf(ix); return b.how === "hold" ? null : latch(k) || !springs(k) ? (b.how === "flip" && !latch(k) ? true : "in") : null; };
function gameList(m) {                                      // on the Controls page: what is on the radio, and what isn't yet
  const G = gameFor(m); if (!G.length) return ""; const on = G.filter(g => doing(g, m).length).length;
  return `<h2 class="group" id="can">Everything the game can do on the ${esc(mlow(m))}</h2><p class="lead" style="margin:0 0 10px">${on} of ${G.length} are on your radio. Click one that isn't, to choose a place for it.</p><div class="can">${uniq(G.map(g => g.part)).map(p => `<div><h3>${p}</h3>${G.filter(g => g.part === p).map(g => { const L = doing(g, m); return `<button type="button" ${L.length || !g.dst_key ? "disabled" : `data-put="${GAME.indexOf(g)}"`} class="${L.length ? "has" : ""}"><i>${L.length ? "✓" : "+"}</i><b>${esc(g.name.replace(/, key .+/, ""))}${g.dst_key ? ` <kbd>${esc({ ",": "Comma", ".": "Full stop", "/": "Slash" }[g.dst_key] || g.dst_key)}</kbd>` : ""}${g.tip ? `<small>${g.tip}</small>` : ""}</b><span>${L.length ? esc(places(L)) : "Not on the radio"}</span></button>`; }).join("")}</div>`).join("")}</div>`;
}
let putG = null;
function openPut(n) {                                       // a free place on the radio for one thing the game can do
  const g = putG = GAME[n], e = $("#edit"), L = [], used = new Set(I.bindings.filter(b => mine(b, who) && !quiet(b) && b.src_type === "button").map(b => b.src_index)), cam = I.camera_switch?.type === "button" ? swOf(I.camera_switch.index) : "";
  for (const k of Object.keys(SW)) if (sends(k) && k !== cam) for (const i of springs(k) ? posOf(k).slice(-1) : R.sw[k]?.n === 3 ? posOf(k).filter((i, n) => n !== 1 || g.how === "in" && !posOf(k).some(i => used.has(i))) : R.sw[k]?.n === 2 ? (posOf(k).some(i => used.has(i)) ? [] : g.how === "in" ? posOf(k) : posOf(k).slice(-1)) : posOf(k)) if (!used.has(i)) { const v = verdict({ ...g, src_index: i, pulse: howFor(g, i) }, null, who); if (v[0] !== "bad") L.push([i, v]); }
  busyPick = true; e.hidden = false; e.innerHTML = `<form style="width:min(760px,94vw)"><h1>${esc(g.name)}</h1><p>${esc(mname(who))}. ${g.tip ? g.tip + " " : ""}These places on your radio are free. ${{ in: "It presses the key once when you get there.", flip: "It presses the key once each time.", hold: "It holds the key as long as you are there." }[g.how]}</p><div class="opts">${L.map(([i, v]) => `<button type="button" class="opt" data-putat="${i}"><i class="st ${v[0]}"></i><span><b>${esc(srcName({ src_type: "button", src_index: i }))}</b>${v[0] === "ok" ? "" : `<small>${esc(v[1])}</small>`}</span><em>Free</em></button>`).join("") || "<p>Every switch and button is in use on this machine. Click one on the Live page to change what it does.</p>"}</div><div class="foot"><span class="gap"></span><button type="button" class="btn" id="ecancel">Close</button></div></form>`;
}
async function putAt(i) { const c = stripGame({ ...putG, src_index: i, pulse: howFor(putG, i) }), r = await act("place", { machine: who, items: [{ set: c }] }); if (!r.error) { closeEdit(); toast(`${c.name} is on ${where(c)}`); } }
const baseName = n => n.replace(/, key .+$/, "").replace(/ (up|down|left|right|open|close|in|out)$/, "");
function pairs() {                                          // what this machine does with two keys, one each way: blade pitch, claw, ripper
  const G = {}; for (const b of [...I.bindings, ...I.known]) if (mine(b, who) && b.src_type === "button" && ["key", "button"].includes(b.dst_kind) && !b.invert && (I.output === "xbox" || b.dst_kind === "key")) { const n = baseName(b.name); if (n !== b.name) { const g = G[n] ||= []; if (!g.some(o => dstId(o) === dstId(b))) g.push(b); } }
  const L = Object.entries(G).filter(([, g]) => g.length === 2).map(([n, g]) => / (left|down)$/.test(g[0].name) ? { n, a: g[1], b: g[0] } : { n, a: g[0], b: g[1] }), key = (name, k) => ({ name, dst_kind: "key", dst_key: k });
  const M = {}; for (const g of gameFor(who)) if (g.dst_key && g.how === "hold" && baseName(g.name) !== g.name) (M[baseName(g.name)] ||= []).push(g);
  for (const [n, g] of Object.entries(M)) if (g.length === 2 && !L.some(q => q.n === n || [q.a, q.b].some(b => g.some(o => o.is.includes(dstId(b)))))) L.push({ n, a: stripGame({ ...g[1] }), b: stripGame({ ...g[0] }) });
  if (who !== "foot" && !digs(who)) L.push({ n: "Arm or blade height", a: key("Arm or blade height up", "Down"), b: key("Arm or blade height down", "Up") }, { n: "Bucket or blade tilt", a: key("Bucket or blade tilt right", "Right"), b: key("Bucket or blade tilt left", "Left") });
  return L;
}
const dialNow = k => I.bindings.map((b, i) => ({ b, i })).filter(q => dialOf(q.b) === k && mine(q.b, who));
function openDial(k) {
  act("info").then(() => {
    const L = dialNow(k).map(q => q.b), b = L[0], up = L.find(q => q.step && q.direction !== "-"), dn = L.find(q => q.step && q.direction === "-"), v = q => q ? q.dst_kind + ":" + (q.dst_kind === "key" ? q.dst_key : q.dst_kind === "mouse" ? q.dst_mouse : q.dst_xbutton) : "";
    dlg = { k: "dial", dial: k, way: !b ? "" : b.dst_kind === "set" ? "set:" + b.dst_set : b.zone ? "range" : b.follow || (!b.step && ["key", "button"].includes(b.dst_kind)) ? "pair:" + baseName(b.name) : b.step && b.dst_key === "." || b.step && b.dst_key === "," ? "offset" : b.step ? "step" : b.dst_kind === "axis" ? "axis:" + b.dst_axis : "", up: v(up), dn: v(dn), step: (up || dn)?.step || 12, parts: b?.zone?.[1] || 3, secs: b?.follow || 0, keep: !!b && b.dst_kind !== "axis" && b.dst_kind !== "set" && !b.follow && !b.step && !b.zone, turn: false, was: L.filter(q => q.follow || (!q.step && !q.zone && ["key", "button"].includes(q.dst_kind))), name: b?.step ? b.name.replace(/ (up|down)$/, "") : "" }; busyPick = true; dialView();
  });
}
function dialView() {
  const d = dlg, e = $("#edit"), tap = v => `<option value="">Nothing</option>` + [["mouse:WheelUp", "Mouse wheel up"], ["mouse:WheelDown", "Mouse wheel down"], ...[...RAWK, ...I.keys].map(k => ["key:" + k, "Key " + k]), ...(I.output === "xbox" ? I.xbuttons.map(k => ["button:" + k, "Controller button " + k]) : [])].map(([k, t]) => `<option value="${esc(k)}" ${k === v ? "selected" : ""}>${esc(t)}</option>`).join("");
  const W = [["set:camera", "Camera speed", "Turn it to make the camera faster or slower. In the middle it is as you set it on the Feel page."], ["set:sens", "Joystick sensitivity", "Turn it left for careful work and right for speed. In the middle it is as you set it on the Feel page."],
    ...(who === "foot" ? [] : [["offset", "Grade offset", "While you hold grade: turn right and the blade stays higher above the grade, turn left and it goes lower. Every notch is one press of the key."], ["range", "Speed range", "Like a gear lever: left is range 1, right is the fastest."]]),
    ...pairs().map(q => ["pair:" + q.n, q.n, `Follows the dial. Turn it a bit and it moves a bit (${dstName(q.a)} and ${dstName(q.b)}).`]),
    ["step", "Taps a key at every notch", "One key when you turn it right, another when you turn it left. Also for the mouse wheel, to zoom."],
    ...(I.output === "xbox" ? [["axis:RT", "Right trigger", "Stays where you put it: nothing at the left end, all the way at the right end."], ["axis:LT", "Left trigger", "The same for the left trigger."]] : []), ["", "Nothing", ""]];
  const y = $("form", e)?.scrollTop || 0; e.hidden = false;
  e.innerHTML = `<form style="width:min(700px,94vw)"><h1>${title(d.dial)}</h1><p>What it does on ${esc(mname(who))}.</p>${sends(d.dial) ? "" : `<p class="why bad" style="color:#FF8A97;margin-top:8px">Your radio doesn't send this dial yet. You can choose already; it works once the radio is set up.</p>`}
    <div class="opts">${W.map(([k, t, p]) => `<button type="button" class="opt ${d.way === k ? "on" : ""}" data-way="${k}"><i class="st ${d.way === k ? "bad" : ""}"></i><span><b>${t}</b><small>${p}</small></span><em></em></button>`).join("")}</div>
    ${d.way.startsWith("pair:") ? `<div class="f"><span>How it turns</span><div><div class="seg" style="background:var(--raise)"><button type="button" data-keep="" class="${d.keep ? "" : "on"}">Follows the dial</button><button type="button" data-keep="1" class="${d.keep ? "on" : ""}">Keeps going until the middle</button></div></div>${d.keep ? "" : `<span>Whole way takes</span><div><input type="range" id="dlsecs" min="0.5" max="20" step="0.5" value="${d.secs ||= /turn$/.test(d.way) ? 8 : 3}" aria-label="Whole way takes"><span class="val">${d.secs} s</span><small style="color:var(--soft)">How long it takes in the game from one end to the other when you hold the key. Doesn't it reach the end? Make this longer.</small></div>`}<span>Other way round</span><div><input type="checkbox" class="switch" id="dlturn" ${d.turn ? "checked" : ""}></div></div>` : ""}
    ${d.way === "range" ? `<div class="f"><span>How many ranges</span><div><div class="seg" style="background:var(--raise)">${[2, 3, 4].map(n => `<button type="button" data-parts="${n}" class="${d.parts === n ? "on" : ""}">${n}</button>`).join("")}</div><small style="color:var(--soft)">The dozer has three, loaders and haulers four, the excavator two.</small></div></div>` : ""}
    ${d.way === "offset" ? `<div class="f"><span>Presses from end to end</span><div><input type="range" id="dloff" min="10" max="60" step="5" value="${d.off ||= d.step > 12 ? d.step : 40}" aria-label="Presses from end to end"><span class="val">${d.off}</span></div></div>` : ""}
    ${d.way === "step" ? `<div class="f"><span>Name</span><input type="text" id="dlname" maxlength="40" value="${esc(d.name)}" placeholder="For example Zoom"><span>Turned right</span><div><select id="dlup">${tap(d.up)}</select></div><span>Turned left</span><div><select id="dldn">${tap(d.dn)}</select></div><span>Taps from end to end</span><div><input type="range" id="dlstep" min="4" max="40" step="2" value="${d.step}" aria-label="Taps from end to end"><span class="val">${d.step}</span></div></div>` : ""}
    <div class="foot"><span class="gap"></span><button type="button" class="btn" id="ecancel">Cancel</button><button class="btn main">Save</button></div></form>`; $("form", e).scrollTop = y; $$("input[type=range]", e).forEach(fill);
}
function dialTake() { if ($("#dloff")) dlg.off = +$("#dloff").value; if ($("#dlsecs")) dlg.secs = +$("#dlsecs").value; if ($("#dlturn")) dlg.turn = $("#dlturn").checked; if (dlg.way === "step" && $("#dlup")) Object.assign(dlg, { up: $("#dlup").value, dn: $("#dldn").value, step: +$("#dlstep").value, name: $("#dlname").value.trim() }); }
async function dialSave() {
  dialTake(); const d = dlg, src = { src_type: "axis", src_index: 4 + DIAL.indexOf(d.dial), layer: "Always" }, items = dialNow(d.dial).map(q => ({ i: q.i, set: {}, remove: true }));
  if (d.way.startsWith("set:")) items.push({ set: { ...src, name: SETS[d.way.slice(4)], dst_kind: "set", dst_set: d.way.slice(4) } });
  if (d.way.startsWith("axis:")) items.push({ set: { ...src, name: d.way === "axis:RT" ? "Right trigger" : "Left trigger", dst_kind: "axis", dst_axis: d.way.slice(5) } });
  if (d.way === "offset") for (const [k, dir, w] of [[".", "+", "up"], [",", "-", "down"]]) items.push({ set: { ...src, name: "Grade offset " + w, dst_kind: "key", dst_key: k, direction: dir, step: d.off || 40 } });
  if (d.way === "range") for (let i = 0; i < d.parts; i++) items.push({ set: { ...src, name: "Range " + (i + 1), dst_kind: "key", dst_key: String(i + 1), zone: [i, d.parts] } });
  if (d.way.startsWith("pair:")) {
    const q = pairs().find(q => q.n === d.way.slice(5)), old = d.was.find(b => b.direction !== "-"); if (!q) return toast("That isn't on this machine", "bad");
    let [r, l] = [q.a, q.b]; if (old && dstId(old) === dstId(l)) [r, l] = [l, r]; if (d.turn) [r, l] = [l, r];
    for (const [b, dir] of [[r, "+"], [l, "-"]]) items.push({ set: { ...src, name: b.name, dst_kind: b.dst_kind, ...(b.dst_kind === "key" ? { dst_key: b.dst_key } : { dst_xbutton: b.dst_xbutton }), direction: dir, ...(d.keep ? { threshold: .25 } : { follow: d.secs || 3 }) } });
  }
  if (d.way === "step") {
    if (!d.up && !d.dn) return toast("Choose a key first", "bad");
    for (const [v, dir, w] of [[d.up, "+", "up"], [d.dn, "-", "down"]]) if (v) { const n = v.indexOf(":"), k = v.slice(0, n), t = v.slice(n + 1); items.push({ set: { ...src, name: (d.name || "Dial " + d.dial) + " " + w, dst_kind: k, [k === "key" ? "dst_key" : k === "mouse" ? "dst_mouse" : "dst_xbutton"]: t, direction: dir, step: d.step } }); }
  }
  const r = await act("place", { machine: who, items }); if (!r.error) { closeEdit(); toast("Saved"); }
}
async function dlgGo() {
  const d = dlg; if (d.k === "dial") return dialSave();
  if (d.k === "imp") {
    const L = groups().filter(g => d.on.has(g.k)), r = await act("import", { source: d.from, machine: d.to, take: L.flatMap(g => g.take), drop: L.flatMap(g => g.drop) }); if (r.error) return;
    who = d.to; page = "controls"; closeEdit(); return toast(`Imported from ${mname(d.from)}. Undo is at the top.`);
  }
  const name = $("#dname").value.trim(), key = $("#dkey").value || null; if (!name) return toast("Give it a name first", "bad");
  const r = await act(d.id ? "change_machine" : "add_machine", d.id ? { id: d.id, name, key } : { name, key, source: $("#dsrc").value || null }); if (r.error) return;
  if (r.id) { who = r.id; page = "controls"; } closeEdit(); toast(d.id ? "Saved" : `${name} is added. Here are its controls.`);
}
let part = null;
function openPart(k) { who = S.machine || "excavator"; part = k; act("info").then(partView); }
function partView() {
  const k = part, n = { bad: 0, warn: 0 }, e = $("#edit"), L = I.bindings.map((b, i) => ({ b, i })).filter(q => mine(q.b, who) && !quiet(q.b)); busyPick = true;
  const rows = k[0] === "X" ? trimsOf(k).map(i => [["Left", "Right", "Down", "Up", "Down", "Up", "Left", "Right"][i - 1], "b" + (39 + i)]) : isDial(k) ? [["Turning it", "a" + (4 + DIAL.indexOf(k))]] : k === "left" ? [["Forward and back", "a1"], ["Sideways", "a0"]] : k === "right" ? [["Forward and back", "a2"], ["Sideways", "a3"]] : posOf(k).map(i => [cap(SW[k][i]), "b" + i]);
  const miss = k[0] === "X" ? !trimsOf(k).every(i => sends("TR" + i)) : !sends(k);
  const body = (miss ? `<div class="rows">${row("Your radio doesn't send this yet", "You can choose already. It works once the radio is set up.", `<button type="button" class="btn" data-guide="more">Show me how</button>`)}</div>` : "") + rows.map(([t, src]) => bindBlock(t, src, L, n)).join(""), y = $("form", e)?.scrollTop || 0;
  e.hidden = false; e.innerHTML = `<form class="part"><h1>${title(k)}</h1><p>What it does on the machine you choose here.</p><div class="seg" style="background:var(--raise);margin:14px 0 12px">${tops().map(m => `<button type="button" data-pwho="${m.id}" class="${baseOf(who) === m.id ? "on" : ""}">${esc(m.name)}</button>`).join("")}</div>${subs(who, "pwho")}
    <div class="sum ${n.bad ? "bad" : n.warn ? "warn" : "ok"}" style="background:var(--raise)">${n.bad || n.warn ? "Something here overlaps or doesn't work. The reason is under it." : "All of this works. Nothing overlaps."}</div>${body}
    <div class="foot">${I.undo ? `<button type="button" class="btn" data-do="undo">Undo last change</button>` : ""}<span class="gap"></span><button type="button" class="btn main" data-do="pclose">Done</button></div></form>`; $("form", e).scrollTop = y; $$("input[type=range]", e).forEach(fill);
}

/* ---- the list of choices for one joystick or switch */
let pick = null;
function openPick(i, src) {
  const b = i === "new" ? null : I.bindings[+i]; act("info").then(() => { const c = b && [...(b.only_if || []), ...(b.unless || [])];
    pick = { i: b ? +i : null, type: b ? b.src_type : src[0] === "a" ? "axis" : "button", ix: b ? b.src_index : +src.slice(1), sd: !c ? "" : (b.only_if || []).includes(10) ? "f" : (b.unless || []).includes(10) ? "n" : "", layer: b ? b.layer : "Always" }; choices(); });
}
const spot = () => ({ src_type: pick.type, src_index: pick.ix, layer: pick.layer, only_if: pick.sd === "f" ? [10] : null, unless: pick.sd === "n" ? [10] : null });
const sameSpot = (a, b) => a.src_type === b.src_type && a.src_index === b.src_index && a.layer === b.layer && String(a.only_if || "") === String(b.only_if || "") && String(a.unless || "") === String(b.unless || "");
const mode = b => [b.layer, b.only_if || "", b.unless || ""].join("|");
const unit = (b, i) => b.src_type === "axis" ? I.bindings.map((o, n) => n).filter(n => mine(I.bindings[n], who) && !I.bindings[n].mix_with && sameSpot(I.bindings[n], b)) : [i];
function options() {
  const cur = pick.i === null ? null : I.bindings[pick.i], out = [], seen = new Set();
  const all = [...I.bindings.map((b, i) => [b, i]), ...(pick.type === "button" && who !== "foot" ? gameFor(who).filter(g => g.dst_key && !doing(g, who).some(b => b.src_type === "button")).map(b => [b, null]) : []), ...I.known.filter(b => pick.type === "axis" || !gameFor(who).some(g => g.is.includes(dstId(b)))).map(b => [b, null])].filter(([b]) => !dialOf(b) && b.dst_kind !== "set" && mine(b, who) && !quiet(b) && !b.mix_with && b.src_type === pick.type && (I.output === "xbox" || b.dst_kind === "key"));
  for (const [b, i] of all) {
    if (seen.has(b.name + dstId(b)) || (pick.type === "axis" && cur && clash([{ ...b, src_index: 90 }, { ...cur, src_index: 91 }]))) continue; seen.add(b.name + dstId(b));
    if (pick.type === "axis" && DRIVE.slice(1).includes(b.dst_axis) && all.some(([o]) => o.dst_axis === "LeftY" && o.src_index === b.src_index && mode(o) === mode(b))) continue;
    const here = i !== null && i === pick.i, gone = i === null ? (cur ? unit(cur, pick.i) : []) : [...unit(b, i), ...(cur ? unit(cur, pick.i) : [])];
    const cand = { ...b, ...spot(), invert: b.invert }; if (pick.type === "axis") Object.assign(cand, { layer: b.layer, only_if: b.only_if, unless: b.unless });
    let v = here ? verdict(b, i, who) : verdict(cand, null, who, gone);
    if (!here && v[0] === "ok" && cur && i !== null) { const w = verdict({ ...cur, src_index: b.src_index, ...(pick.type === "axis" ? {} : { layer: b.layer, only_if: b.only_if, unless: b.unless }) }, null, who, gone); if (w[0] !== "ok") v = [w[0], cur.name + ": " + w[1][0].toLowerCase() + w[1].slice(1)]; }
    const note = here ? "This is what it does now." : i !== null ? `Now on ${where(b)}${cond(b).replace(/<[^>]+>/g, "")}. ${cur ? `They change places: ${cur.name} goes there.` : "It moves here."}` : v[0] === "ok" ? "Free" : "";
    out.push({ b, i, here, v, note, kind: "fn" });
  }
  for (const o of out) { const g = /^(Key|Button) /.test(o.b.name) && gameFor(who).find(g => g.is.includes(dstId(o.b))); o.t = g ? g.name : o.b.name; const both = kindOf(who) === "excavator" && { "key:O": "left", "key:U": "right" }[dstId(o.b)]; if (both) o.note = `${o.note === "Free" ? "" : o.note} With the Tiltrotator on the arm it tilts the claw ${both}, and Claw grip opens and closes it.`.trim(); else if (o.b.tip) o.note = o.b.tip; o.on = o.i !== null ? places([o.b]) : o.b.game ? places(doing(o.b, who)) : ""; }
  return out.sort((a, b) => pick.type === "axis" ? 0 : (a.here ? 0 : a.on ? 2 : 1) - (b.here ? 0 : b.on ? 2 : 1));
}
const RAWK = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"];
const raw = (k, v) => ({ dst_kind: k, [k === "key" ? "dst_key" : "dst_xbutton"]: v, name: k === "key" ? "Key " + v : "Button " + v, invert: false, threshold: .5, direction: "+", scale: 1, pulse: latch(swOf(pick.ix)) || null, ...spot() });
function choices() {
  const O = pick.list = options(), e = $("#edit"), cur = pick.i === null ? null : I.bindings[pick.i]; edit = null; e.hidden = false; busyPick = true;
  const cell = (k, v) => { const w = verdict(raw(k, v), null, who, cur ? [pick.i] : []); return `<button type="button" class="k ${w[0]} ${cur && dstId(cur) === dstId(raw(k, v)) ? "on" : ""}" data-raw="${k}:${esc(v)}" title="${esc(w[1])}">${esc(v)}</button>`; };
  e.innerHTML = `<form style="width:min(760px,94vw)"><h1>${esc(srcName({ src_type: pick.type, src_index: pick.ix }))}</h1><p>${esc(mname(who))}. ${pick.type === "axis" ? "Choose what this direction does. The two change places, so nothing gets lost." : "Choose what happens when it gets there."}</p>
    ${pick.type === "button" && swOf(pick.ix) !== "SD" ? `<div class="top" style="margin:16px 0 4px"><div class="seg" style="background:var(--raise)">${[["", "Always"], ["n", "Only with SD normal"], ["f", "Only with SD flipped"]].map(([k, t]) => `<button type="button" data-sd="${k}" class="${pick.sd === k ? "on" : ""}">${t}</button>`).join("")}</div></div>` : ""}
    <div class="opts">${O.map((o, n) => `${pick.type === "button" && !o.here && (!n || O[n - 1].here || !O[n - 1].on !== !o.on) ? `<h2 class="group" style="margin:12px 0 2px">${o.on ? "Already on your radio" : "Not on your radio yet"}</h2>` : ""}<button type="button" class="opt ${o.here ? "on" : ""}" data-opt="${n}"><i class="st ${o.v[0]}"></i><span><b>${esc(o.t)}</b><small>${esc([o.note === "Free" ? "" : o.note, o.v[0] === "ok" ? "" : o.v[1]].filter(Boolean).join(" "))}</small></span><em>${o.here ? "Now" : o.v[0] === "bad" ? "Won't work" : pick.type === "axis" ? { ok: "Works", warn: "Works, but" }[o.v[0]] : o.on ? "On " + esc(o.on) : "Not set"}</em></button>`).join("")}</div>
    ${pick.type === "button" ? `<h2 class="group">Or any key</h2><div class="ks">${RAWK.map(k => cell("key", k)).join("")}${I.keys.map(k => cell("key", k)).join("")}</div>${I.output === "xbox" ? `<h2 class="group">Or a controller button</h2><div class="ks">${I.xbuttons.map(k => cell("button", k)).join("")}</div>` : ""}<p class="key2" style="margin-top:12px"><i class="st ok"></i>free <i class="st warn"></i>works, but something else uses it too <i class="st bad"></i>won't work</p><p id="kwhy" style="min-height:22px;margin-top:4px"></p>` : ""}
    <div class="foot">${cur && pick.type === "button" ? `<button type="button" class="btn quiet" data-do="none">Nothing</button>` : ""}<span class="gap"></span><button type="button" class="btn" id="ecancel">Close</button></div></form>`;
}
let busyPick = false;
const pulseFor = (b, to) => to.src_type !== "button" || b.dst_kind === "axis" ? {} : latch(swOf(to.src_index)) ? { pulse: true } : latch(swOf(b.src_index)) ? { pulse: null } : {};
async function choose(o) {
  if (o.here) return closeEdit(); const cur = pick.i === null ? null : I.bindings[pick.i], items = [], put = (b, n, to) => items.push({ i: n, set: { src_type: to.src_type, src_index: to.src_index, ...(pick.type === "axis" ? {} : { layer: to.layer, only_if: to.only_if || null, unless: to.unless || null, ...pulseFor(b, to) }) } });
  const to = cur && pick.type === "axis" ? cur : spot();
  if (o.i !== null) { unit(o.b, o.i).forEach(n => put(o.b, n, to)); if (cur) unit(cur, pick.i).forEach(n => put(cur, n, o.b)); }
  else { const c = { ...o.b, ...spot(), ...pulseFor(o.b, spot()), ...(pick.type === "axis" ? { layer: o.b.layer, only_if: o.b.only_if || null, unless: o.b.unless || null } : {}) }; if (o.b.game) { c.pulse = howFor(o.b); stripGame(c); } delete c.camera; delete c.profile; delete c.not_profiles; items.push({ set: c }); if (cur) unit(cur, pick.i).forEach(n => items.push({ i: n, set: {}, remove: true })); }
  const r = await act("place", { machine: who, items }); if (!r.error) { closeEdit(); toast(`${o.b.name} is on ${where({ src_type: pick0.type, src_index: pick0.ix })}`); }
}
async function chooseRaw(k, v) {
  const c = raw(k, v), g = gameFor(who).find(g => g.dst_key && g.is.includes(dstId(c))), items = [{ set: c }]; if (g) { c.name = g.name; c.pulse = howFor(g); } if (pick.i !== null) items.push({ i: pick.i, set: {}, remove: true });
  const r = await act("place", { machine: who, items }); if (!r.error) { closeEdit(); toast(`${c.name} is on ${where(c)}`); }
}
let pick0 = {};

/* ---- changing one control */
function openEdit(i) {
  edit = i === "new" ? { i: null, b: { name: "", src_type: "button", src_index: 3, dst_kind: "key", dst_key: "F", dst_axis: "LeftX", dst_xbutton: "A", dst_button: 1, dst_mouse: "MoveX", layer: "Always", profile: who, invert: false, threshold: .5, direction: "+" } } : { i: +i, b: structuredClone(I.bindings[i]) };
  edit.find = false; form();
}
function form() {
  const b = edit.b, opt = (v, t, on) => `<option value="${esc(v)}" ${on ? "selected" : ""}>${esc(t)}</option>`, only = b.only_if || [], un = b.unless || [];
  const src = AX.map((t, i) => opt("axis" + i, t, b.src_type === "axis" && b.src_index === i)).join("") + Object.entries(SW).flatMap(([k, p]) => Object.entries(p).map(([i, t]) => opt("button" + i, `${swName(k)} ${t}`, b.src_type === "button" && b.src_index == i))).join("");
  const kn = b.src_type === "axis" ? AX[b.src_index] : swOf(b.src_index);
  const dst = b.dst_kind === "key" ? [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789", ...I.keys, ...(b.dst_key.includes("+") ? [b.dst_key] : [])].map(k => opt(k, k, k === b.dst_key)) : b.dst_kind === "mouse" ? [["MoveX", "Sideways"], ["MoveY", "Up and down"], ["LeftButton", "Left button"], ["RightButton", "Right button"], ["MiddleButton", "Middle button"]].map(([k, t]) => opt(k, t, k === b.dst_mouse))
    : b.dst_kind === "axis" ? (I.output === "xbox" ? I.xaxes : I.vaxes).map(k => opt(k, I.output === "xbox" ? cap(XN[k]) : k, k === b.dst_axis)) : I.output === "xbox" ? I.xbuttons.map(k => opt(k, k, k === b.dst_xbutton)) : [...Array(32)].map((_, n) => opt(n + 1, n + 1, n + 1 === +b.dst_button));
  $("#edit").hidden = false;
  $("#edit").innerHTML = `<form><h1>${edit.i === null ? "Add a control" : "Change a control"}</h1><div class="f">
    <span>Name</span><input type="text" id="ename" value="${esc(b.name)}" maxlength="60">
    <span>You move</span><div><select id="esrc">${kn ? "" : opt(b.src_type + b.src_index, srcName(b), true)}${src}</select><button type="button" class="btn" id="efind">${edit.find ? "Move it now" : "Find it"}</button></div>
    <span>The game gets</span><div><select id="ekind">${[["key", "A key"], ["button", "A controller button"], ["axis", "A controller stick"], ["mouse", "The mouse"]].map(([k, t]) => opt(k, t, k === b.dst_kind)).join("")}</select><select id="edst">${dst.join("")}</select></div>
    ${b.src_type === "axis" && ["key", "button"].includes(b.dst_kind) ? `<span>Pushed to</span><div><select id="edir">${opt("+", "Forward or right", b.direction !== "-")}${opt("-", "Back or left", b.direction === "-")}</select></div>` : ""}
    <span>On</span><div><select id="emach">${b.not_profiles?.length ? opt("keep", "Some machines (as it was)", true) : ""}${opt("", "All machines", !b.profile && !b.not_profiles?.length)}${I.machines.map(m => opt(m.id, m.name, b.profile === m.id)).join("")}</select></div>
    <span>Works when</span><div><select id="esd">${opt("", "SD anywhere", !only.includes(10) && !un.includes(10))}${opt("n", "SD normal", un.includes(10))}${opt("f", "SD flipped", only.includes(10))}</select><select id="elay">${opt("Always", "Camera switch on or off", b.layer === "Always")}${opt("Layer A", "Camera switch off", b.layer === "Layer A")}${opt("Camera", "Camera switch on", b.layer === "Camera")}</select></div>
    ${lever(b) ? `<span>The switch</span><div>${howSel(b, `id="ehow"`)}<small style="color:var(--soft)">${HOWT[howOf(b)]}</small></div>` : b.src_type === "button" ? `<span>One tap each time it's flipped</span><div><input type="checkbox" class="switch" id="epulse" ${b.pulse ? "checked" : ""}><small style="color:var(--soft)">${latch(swOf(b.src_index)) ? "Otherwise it stays on until you press another of the six buttons." : "For things the game switches on and off with one press."}</small></div>` : ""}
    <span>Reverse</span><div><input type="checkbox" class="switch" id="einv" ${b.invert ? "checked" : ""}></div><span>Switched on</span><div><input type="checkbox" class="switch" id="eon" ${b.off ? "" : "checked"}></div></div>
    <div class="foot">${edit.i !== null ? `<button type="button" class="btn quiet" id="edel">${edit.sure ? "Yes, remove it" : "Remove"}</button>` : ""}<span class="gap"></span><button type="button" class="btn" id="ecancel">Cancel</button><button class="btn main">Save</button></div></form>`;
}
function take() {
  const b = edit.b, v = q => $(q)?.value, s = v("#esrc").match(/(axis|button)(\d+)/); b.name = v("#ename").trim(); b.src_type = s[1]; b.src_index = +s[2]; if (b.src_type === "axis") b.pulse = null;
  const k = v("#ekind"), same = k === b.dst_kind; b.dst_kind = k; if (same) { const d = v("#edst"); if (k === "key") b.dst_key = d; else if (k === "mouse") b.dst_mouse = d; else if (k === "axis") b.dst_axis = d; else if (I.output === "xbox") b.dst_xbutton = d; else b.dst_button = +d; }
  if (v("#edir")) b.direction = v("#edir"); if (v("#emach") !== "keep") { b.profile = v("#emach") || null; b.not_profiles = null; }
  const rest = a => (a || []).filter(i => i !== 10), sd = v("#esd"); b.only_if = [...rest(b.only_if), ...(sd === "f" ? [10] : [])]; b.unless = [...rest(b.unless), ...(sd === "n" ? [10] : [])]; if (!b.only_if.length) b.only_if = null; if (!b.unless.length) b.unless = null;
  b.layer = v("#elay"); if ($("#ehow")) b.pulse = { flip: true, in: "in", hold: null }[v("#ehow")]; if ($("#epulse")) b.pulse = $("#epulse").checked ? b.pulse || true : null; b.invert = $("#einv").checked; b.off = $("#eon").checked ? null : true;
}
function found() { if (edit.find && S.find) { take(); edit.b.src_type = S.find.type; edit.b.src_index = S.find.index; edit.find = false; act("find", { on: false }); form(); toast("Found: " + srcName(edit.b)); } }
function closeEdit() { const wd = dlg; dlg = null; if (part && (pick || edit || wd)) { if (edit?.find) act("find", { on: false }); pick0 = pick || pick0; pick = edit = null; return partView(); } part = null; pick0 = pick || {}; pick = null; busyPick = false; if (edit?.find) act("find", { on: false }); edit = null; $("#edit").hidden = true; $("#edit").innerHTML = ""; draw(); }

/* ---- clicks */
document.addEventListener("click", async ev => {
  const g = ev.target.closest("[data-part]"); if (g) return openPart(g.dataset.part); const t = ev.target.closest("button"); if (!t) return; const d = t.dataset;
  if (d.radio) { await act("radio", { id: d.radio }); return draw(); }
  if (d.prob !== undefined) { const q = problems()[+d.prob]; if (q?.f) return q.f(); if (q?.g) { gd = { k: q.g[0], n: q.g[1] || 0, arg: q.g }; page = "guides"; return draw(); } return; }
  if (d.guide !== undefined) { if (part) { pick = edit = null; dlg = null; part = null; closeEdit(); } gd = d.guide ? { k: d.guide, n: 0 } : null; if (gd) page = "guides"; draw(); return void ($("#page").scrollTop = 0); }
  if (d.gn) { gd.n = +d.gn; return draw(); }
  if (d.do === "teach") return act("teach"); if (d.do === "tstop") return act("teach", { what: "stop" }); if (d.do === "tskip" || d.do === "tgo") return act("teach", { what: d.do === "tgo" ? "go" : "skip" }); if (d.do === "tforget") { await act("teach", { what: "forget" }); return draw(); }
  if (d.do === "tdone") { const n = S.teach?.problems.length; await act("teach", { what: "stop" }); page = n ? "radio" : page; return draw(); }
  if (d.go === "guides") gd = null;
  if (d.go) { await act("info"); page = d.go; draw(); $("#page").scrollTop = 0; return; }
  if (d.mach) { await act("machine", { id: d.mach }); return draw(); }
  if (d.mode) { await act("feel", { mode: d.mode }); return draw(); }
  if (d.who) { who = d.who; return draw(); }
  if (d.edit) return openEdit(d.edit);
  if (d.pick) return openPick(d.pick, d.src);
  if (d.dial) return openDial(d.dial); if (d.parts) { dlg.parts = +d.parts; return dialView(); } if (d.keep !== undefined) { dialTake(); dlg.keep = !!d.keep; return dialView(); } if (d.way !== undefined) { dialTake(); if (d.way !== dlg.way) { dlg.secs = 0; dlg.keep = false; } dlg.way = d.way; return dialView(); }
  if (d.do === "madd") return openDlg({ k: "add" }); if (d.medit) return openDlg({ k: "edit", id: d.medit });
  if (d.imp) return openDlg({ k: "imp", to: d.imp, from: d.imp === "excavator" ? "loader" : "excavator" });
  if (d.do === "dall") { const L = groups(); dlg.on = new Set(dlg.on.size === L.length ? [] : L.map(g => g.k)); return dlgView(); }
  if (d.do === "mdel") { if (!dlg.sure) { dlg.sure = true; t.textContent = "Yes, remove it with its controls"; return; } const r = await act("remove_machine", { id: dlg.id }); if (r.error) return; if (who === dlg.id) who = null; closeEdit(); return toast("The machine is removed"); }
  if (d.do === "can") return $("#can").scrollIntoView({ behavior: "smooth" });
  if (d.do === "pclose") return closeEdit();
  if (d.pwho) { who = d.pwho; return partView(); }
  if (d.sd !== undefined) { pick.sd = d.sd; return choices(); }
  if (d.tno) return void act("tool", { id: d.tno, own: false }).then(draw);
  if (d.tool) return void act("tool", { id: d.tool, ...(d.tname ? { tool: d.tname } : {}) }).then(async r => { if (r.error) return; if (d.how === "mach") await act("machine", { id: r.id }); if (d.how === "who" || d.how === "pwho") who = r.id; part ? partView() : draw(); toast(`${mname(r.id)} has its own controls now. They start as a copy.`); });
  if (d.upd) return void act("update", { what: d.upd });
  if (d.put) return openPut(+d.put); if (d.putat) return putAt(+d.putat);
  if (d.opt) return choose(pick.list[+d.opt]);
  if (d.raw) { const n = d.raw.indexOf(":"); return chooseRaw(d.raw.slice(0, n), d.raw.slice(n + 1)); }
  if (d.do === "none") { const r = await act("place", { machine: who, items: [{ i: pick.i, set: {}, remove: true }] }); return r.error ? 0 : closeEdit(); }
  if (d.do === "undo") { await act("undo"); return part ? partView() : draw(); }
  if (d.do === "standard") { if (!sureStd) { sureStd = true; draw(); return void setTimeout(() => { sureStd = false; if (page === "controls" && !busy()) draw(); }, 5000); } sureStd = false; await act("standard", { machine: who }); draw(); return toast("The first controls are back"); }
  if (d.forget) { await act("forget", { id: d.forget }); return draw(); }
  if (d.setup) { await act("setup", { what: d.setup, name: d.n }); return draw(); }
  if (t.id === "run" || d.do === "run") return act("run", { on: d.do === "run" || !S.want });
  if (d.do === "measure") { wizStep = null; return act("measure", { what: "start" }); }
  if (d.do === "mfin") return act("measure", { what: "finish" });
  if (d.do === "mstop") return act("measure", { what: "stop" });
  if (d.do === "back") { await act("measure", { what: "back" }); return draw(); }
  if (d.do === "save") { const n = $("#sname").value; if (!n.trim()) return toast("Give it a name first", "bad"); t.focus(); await act("setup", { what: "save", name: n }); return draw(); }
  if (d.do === "donate") return act("donate");
  if (d.do === "quit") return act("quit");
  if (t.id === "efind") { take(); edit.find = !edit.find; await act("find", { on: edit.find }); return form(); }
  if (t.id === "ecancel") return closeEdit();
  if (t.id === "edel") { if (!edit.sure) { take(); edit.sure = true; return form(); } const i = edit.i; await act("remove", { i }); return closeEdit(); }
});
document.addEventListener("submit", async ev => {
  ev.preventDefault(); if (dlg) return dlgGo(); if (!edit) return; take(); const { b, i } = edit, a = { ...b }; delete a.camera; if (!a.name) return toast("Give it a name first", "bad");
  const r = await act("control", i === null ? a : { i, ...a }); if (!r.error) { closeEdit(); toast("Saved"); }
});
let wait; const soon = f => { clearTimeout(wait); wait = setTimeout(f, 60); };
document.addEventListener("input", ev => {
  const t = ev.target, d = t.dataset; if (t.type === "range") fill(t);
  if (d.feel) { I.feel[d.feel] = +t.value; $(`[data-v=${d.feel}]`).textContent = pc(+t.value); soon(() => act("feel", { [d.feel]: +t.value })); }
  if (t.id === "dloff") t.nextElementSibling.textContent = t.value;
  if (t.id === "dlsecs") t.nextElementSibling.textContent = t.value + " s";
  if (t.id === "dlstep") t.nextElementSibling.textContent = t.value;
  if (d.sens) { t.nextElementSibling.textContent = pc(+t.value); clearTimeout(wait); wait = setTimeout(() => act("place", { machine: who, items: [{ i: +d.sens, set: { sens: +t.value } }] }).then(() => page === "controls" && !busy() && !part && draw()), 250); }
  if (d.mouse !== undefined) { t.nextElementSibling.textContent = t.value; clearTimeout(wait); wait = setTimeout(() => act("set", { mouse_speed: +t.value }), 200); }
});
document.addEventListener("change", ev => {
  const t = ev.target, d = t.dataset; if (t.type === "range") return void t.blur();
  if (d.auto !== undefined) act("radio", t.checked ? {} : { id: I.radio }).then(draw); if (d.set) act("set", { [d.set]: t.checked }); if (d.inv) act("place", { machine: who, items: [{ i: +d.inv, set: { invert: t.checked } }] }).then(() => part ? partView() : draw());
  if (d.dev !== undefined && I.devices.length) act("set", { device: +t.value }); if (d.out !== undefined) act("set", { output: t.value }); if (d.cam !== undefined) act("set", { camera_switch: t.value === "" ? null : +t.value });
  if (d.how) return void act("place", { machine: who, items: [{ i: +d.how, set: { pulse: { flip: true, in: "in", hold: null }[t.value] } }] }).then(() => part ? partView() : draw());
  if (d.grp) { t.checked ? dlg.on.add(d.grp) : dlg.on.delete(d.grp); return dlgView(); } if (t.id === "dfrom" || t.id === "dto") { dlg[t.id === "dfrom" ? "from" : "to"] = t.value; dlg.on = null; return dlgView(); }
  if (["esrc", "ekind"].includes(t.id)) { take(); form(); }
});
document.addEventListener("keydown", ev => { const g = ev.target.closest?.("[data-part]"); if (g && (ev.key === "Enter" || ev.key === " ")) { ev.preventDefault(); openPart(g.dataset.part); } if (ev.key === "Escape" && (edit || pick || part || dlg)) closeEdit(); });
document.addEventListener("mouseover", ev => { const k = ev.target.closest?.(".k"); if (k && $("#kwhy")) $("#kwhy").textContent = k.textContent + ": " + (k.title === "Works" ? "free" : k.title); });
addEventListener("resize", () => paint());
fetch("radios.json").then(r => r.json()).then(r => (RADIOS = r)).then(() => act("info")).then(() => { draw(); listen(); });
