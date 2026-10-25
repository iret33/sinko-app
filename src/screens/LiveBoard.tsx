// The live picture's board (Sinko web/index.html #stage, pb-picture.js and pb-live.js Stage), drawn natively and simpler: the children's
// devices along the top (up to three, or two and "+N"; "Add a device" while there is none) with everyone else, the family box in the middle
// with the black hole beside it, the internet at the bottom, and the page's printed-circuit traces between them (the routes of
// src/core/picture.ts). For a query a light travels its route: into the box, then into the black hole for a no; straight back for an answer
// the box knew; out to the internet and back for a yes. The ported Pacer hands them out at least 380 ms apart from a queue of 10, and at most
// 8 are on the board at once (the page's packet pool). With Reduce Motion, or while the tab is not in front, nothing moves: the box still says
// what it decided, and the list under the picture tells everything (pb-live.js Stage.send: "every callback still runs").
import { useCallback, useEffect, useRef, useState } from 'react';
import { I18nManager, Platform, Pressable, Text as RNText, View, type LayoutChangeEvent } from 'react-native';
import Animated, { Easing, ReduceMotion, cancelAnimation, useAnimatedStyle, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';
import Svg, { Circle, Defs, G, Path, Pattern, Polygon, Rect } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';

import {
  Pacer, answerOf, buildSlots, idleVoice, labelParts, nodeText, packetRoute, resolveLabel, sayFor, slotMaps, trace, whoFor, wireDefs, wireLook, wireOf,
  type Board, type Box, type DeviceStateName, type Leg, type LiveEvent, type PicModel, type Point, type Polyline, type Slot,
} from '../core';
import { t } from '../i18n';
import type { Live } from '../state/live';
import { Icon, boardColors, descent, font, useTheme, type BoardPalette } from '../ui';

/**
 * The board is a drawing of a fixed size, and its labels sit in its chips: they grow with the phone's text size only this far, so none is
 * cut off. Everything on the board is also said by its buttons' labels and by the caption under it, which grow all the way.
 */
const BOARD_TEXT_MAX = 1.3;

// ------------------------------------------------------------------ layout (web/style.css .stage, for a phone)
const PAD_X = 22, PAD_TOP = 30, PAD_BOTTOM = 22, ROW_GAP = 52, COL_GAP = 14;
const DEV_H = 100, BOX_H = 68, NET_H = 50, HOLE = 48, MID_GAP = 30;
/** The page's packet pool (pb-picture.js init: poolSize 8). */
const POOL = 8;
/** How long a trace looks busy after a packet took it (pb-picture.js busy(id, 5000)). */
const BUSY_MS = 5000;
const DOT = 14;
/** The phone's clock, read by the pacer and the timers (never while drawing). */
const phoneNow = (): number => Date.now();

interface Layout { w: number; h: number; rtl: boolean; boxes: Record<string, Box> }

function box(x: number, y: number, w: number, h: number): Box {
  x = Math.round(x); y = Math.round(y); w = Math.round(w); h = Math.round(h);
  return { x, y, w, h, cx: x + w / 2, cy: y + h / 2 };
}

/** Where each block is drawn: the device row on top (the first child at the reading start), the box and the black hole, the internet. */
function layoutBoard(w: number, slots: Slot[], rtl: boolean): Layout {
  const inner = w - 2 * PAD_X, n = slots.length, boxes: Record<string, Box> = {};
  const colW = (inner - COL_GAP * (n - 1)) / n;
  slots.forEach((s, i) => {
    boxes[s.id] = box(rtl ? w - PAD_X - (i + 1) * colW - i * COL_GAP : PAD_X + i * (colW + COL_GAP), PAD_TOP, colW, DEV_H);
  });
  const yMid = PAD_TOP + DEV_H + ROW_GAP;
  const boxW = Math.min(304, Math.min(384, inner) - MID_GAP - HOLE);
  const gx = (w - (boxW + MID_GAP + HOLE)) / 2;
  boxes.box = box(rtl ? gx + HOLE + MID_GAP : gx, yMid, boxW, BOX_H);
  boxes.hole = box(rtl ? gx : gx + boxW + MID_GAP, yMid + (BOX_H - HOLE) / 2, HOLE, HOLE);
  const yNet = yMid + BOX_H + ROW_GAP, netW = Math.min(336, inner);
  boxes.net = box((w - netW) / 2, yNet, netW, NET_H);
  return { w, h: yNet + NET_H + PAD_BOTTOM, rtl, boxes };
}

/** pb-live.js Stage.layout: every trace from its route, with 45-degree corners (none on the short one into the black hole). */
function drawWires(L: Layout): Record<string, Polyline> {
  const S: Board = { box: (id) => L.boxes[id] || null, w: L.w, h: L.h, rtl: L.rtl };
  const out: Record<string, Polyline> = {};
  wireDefs().forEach((d) => {
    const pts = d.route(S);
    if (pts && pts.length >= 2) out[d.id] = trace(pts, d.chamfer === undefined ? 6 : d.chamfer);
  });
  return out;
}

/** The arrow where a trace ends (pb-live.js marker #pcb-pin): it points into the input it feeds, just short of the pad. */
function arrow(g: Polyline): string {
  const a = g.pts[g.pts.length - 2], b = g.pts[g.pts.length - 1];
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1, ux = (b.x - a.x) / len, uy = (b.y - a.y) / len;
  const tip = { x: b.x - ux * 5, y: b.y - uy * 5 }, base = { x: b.x - ux * 13, y: b.y - uy * 13 };
  const r = (n: number) => Math.round(n * 10) / 10;
  return [tip, { x: base.x - uy * 4, y: base.y + ux * 4 }, { x: base.x + uy * 4, y: base.y - ux * 4 }].map((p) => r(p.x) + ',' + r(p.y)).join(' ');
}

// ------------------------------------------------------------------ the packets
/**
 * A packet's way, flattened for the UI thread: for each leg its points and the fraction of the leg's length at each (0 to 1), and what the
 * leg is: 0 along a trace (eased, as pb-core.js easeInOut), 1 a pause, 2 the spin into the black hole, 3 the fade at the end.
 */
interface Geo { xs: number[][]; ys: number[][]; fs: number[][]; types: number[] }
const EMPTY_GEO: Geo = { xs: [], ys: [], fs: [], types: [] };

function buildGeo(legs: Leg[], wires: Record<string, Polyline>): { geo: Geo; ms: number[]; first: number } | null {
  const geo: Geo = { xs: [], ys: [], fs: [], types: [] }, ms: number[] = [];
  let last: Point | null = null;
  for (const leg of legs) {
    if ('wire' in leg) {
      const w = wires[leg.wire];
      if (!w) return null;
      const pts = leg.back ? w.pts.slice().reverse() : w.pts, lens = leg.back ? w.lens.slice().reverse() : w.lens;
      const fs = [0];
      let run = 0;
      lens.forEach((l) => { run += l; fs.push(w.total ? run / w.total : 1); });
      geo.xs.push(pts.map((p) => p.x)); geo.ys.push(pts.map((p) => p.y)); geo.fs.push(fs); geo.types.push(0); ms.push(leg.ms);
      last = pts[pts.length - 1];
    } else {
      if (!last) return null;
      geo.xs.push([last.x]); geo.ys.push([last.y]); geo.fs.push([0]);
      geo.types.push('hold' in leg ? 1 : 2); ms.push('hold' in leg ? leg.hold : leg.sink);
    }
  }
  if (!last) return null;
  geo.xs.push([last.x]); geo.ys.push([last.y]); geo.fs.push([0]); geo.types.push(3); ms.push(220);      // pb-live.js: fade out over 220 ms
  return { geo, ms, first: ms[0] };
}

/** What the board asks of one packet of the pool. */
interface DotHandle { run(geo: Geo, kind: number, ms: number[], done: () => void): void; clear(): void }
const KIND: Record<string, number> = { allowed: 0, memory: 1, blocked: 2 };
const POOL_IDS = Array.from({ length: POOL }, (_, i) => i);

/**
 * One packet of the pool: a small light (amber on its way, green with an answer, blue from the box's memory, a red round one with a cross
 * for a no; shape and mark, not only colour). It hands the board its controls once it is drawn.
 */
function Dot({ index, register, b }: { index: number; register: (i: number, h: DotHandle | null) => void; b: BoardPalette }) {
  const t = useSharedValue(-1), kind = useSharedValue(0), geo = useSharedValue<Geo>(EMPTY_GEO);
  useEffect(() => {
    register(index, {
      run(g, k, ms, done) {
        cancelAnimation(t);
        geo.set(g); kind.set(k); t.set(0);
        const finish = (finished?: boolean) => { 'worklet'; if (finished) scheduleOnRN(done); };
        const steps = ms.map((d, i) => withTiming(i + 1, {
          duration: d, easing: g.types[i] === 0 ? Easing.inOut(Easing.cubic) : Easing.linear, reduceMotion: ReduceMotion.Never,
        }, i === ms.length - 1 ? finish : undefined));
        t.set(withSequence(...steps));
      },
      clear() { cancelAnimation(t); t.set(-1); },
    });
    return () => register(index, null);
  }, [index, register, t, kind, geo]);

  const { ask, yes, mem, no } = b;
  const place = useAnimatedStyle(() => {
    const g = geo.get(), tv = t.get(), n = g.types.length;
    if (!n || tv < 0) return { opacity: 0, transform: [{ translateX: -40 }, { translateY: -40 }, { scale: 1 }] };
    const i = Math.min(n - 1, Math.floor(tv)), e = Math.min(1, Math.max(0, tv - i));
    const xs = g.xs[i], ys = g.ys[i], fs = g.fs[i];
    let x = xs[xs.length - 1], y = ys[ys.length - 1];
    if (g.types[i] === 0) {                              // pb-core.js pointAt on a trace, at an even speed
      for (let j = 0; j < fs.length - 1; j++) {
        if (e <= fs[j + 1] || j === fs.length - 2) {
          const span = fs[j + 1] - fs[j], f = span > 0 ? Math.min(1, Math.max(0, (e - fs[j]) / span)) : 1;
          x = xs[j] + (xs[j + 1] - xs[j]) * f; y = ys[j] + (ys[j + 1] - ys[j]) * f;
          break;
        }
      }
    }
    let scale = 1, opacity = 1;
    if (g.types[i] === 2) scale = 1 - 0.9 * e;                               // spun down to nothing where it stands
    if (g.types[i] === 3) { opacity = 1 - e; scale = i > 0 && g.types[i - 1] === 2 ? 0.1 : 1; }
    return { opacity, transform: [{ translateX: x - DOT / 2 }, { translateY: y - DOT / 2 }, { scale }] };
  });
  const look = useAnimatedStyle(() => {
    // It travels as a question; the box decides what it becomes when it gets there. A yes turns green once the reply is back at the box.
    const tv = t.get(), k = kind.get(), arrived = tv >= 1;
    const bg = arrived && k === 2 ? no : arrived && k === 1 ? mem : k === 0 && tv >= 5 ? yes : ask;
    return { backgroundColor: bg, borderRadius: arrived && k === 2 ? DOT / 2 : 3 };
  });
  const cross = useAnimatedStyle(() => ({ opacity: t.get() >= 1 && kind.get() === 2 ? 1 : 0 }));
  return (
    <Animated.View style={[{ position: 'absolute', left: 0, top: 0, width: DOT, height: DOT }, place]}>
      <Animated.View style={[{ flex: 1, borderWidth: 2, borderColor: 'rgba(255,255,255,0.85)', alignItems: 'center', justifyContent: 'center' }, look]}>
        <Animated.Text maxFontSizeMultiplier={BOARD_TEXT_MAX} style={[{ color: '#FFFFFF', fontSize: 7, lineHeight: 8, fontWeight: '900', includeFontPadding: false }, cross]}>✕</Animated.Text>
      </Animated.View>
    </Animated.View>
  );
}

// ------------------------------------------------------------------ the blocks
function Chip({ s, r, kidState, clientsHidden, b, onPress }:
  { s: Slot; r: Box; kidState: Record<string, DeviceStateName>; clientsHidden: boolean; b: BoardPalette; onPress: () => void }) {
  const { c } = useTheme();
  const { name, state, st } = nodeText(s, kidState, clientsHidden, t);
  const empty = s.kind === 'rest' || s.kind === 'add';
  const tone = s.kind === 'add' ? b.yes : st === 'active' ? b.yes : st === 'overridden' || st === 'unreachable' ? b.ask : null;
  const off = st === 'paused' || st === 'offline';
  const border = s.kind === 'add' ? b.yes : empty ? b.silkDim : tone || (off ? b.mem : b.chipEdge);
  const dashed = empty || st === 'overridden' || st === 'unreachable';
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={name + '. ' + state} onPress={onPress} testID={'live-node-' + s.id}
      style={({ pressed }) => ({ position: 'absolute', left: r.x, top: r.y, width: r.w, height: r.h, alignItems: 'center', gap: 3, paddingTop: 8,
        paddingHorizontal: 4, borderRadius: 4, borderWidth: 2, borderStyle: dashed ? 'dashed' : 'solid', borderColor: border,
        backgroundColor: empty ? 'transparent' : b.chip, transform: [{ translateY: pressed ? 1 : 0 }] })}>
      <View style={{ width: 28, height: 28, borderRadius: 3, alignItems: 'center', justifyContent: 'center',
        backgroundColor: s.kind === 'add' ? b.yes : off ? c.night2 : 'rgba(255,255,255,0.08)' }}>
        {s.kind === 'more' ? <RNText maxFontSizeMultiplier={BOARD_TEXT_MAX} style={{ color: b.silk, fontSize: 12.5, writingDirection: 'ltr', ...font(700) }}>{'+' + s.kids.length}</RNText>
          : <Icon name={s.kind === 'rest' ? 'home' : s.kind === 'add' ? 'add' : 'device'} size={18} color={s.kind === 'add' ? b.chip : off ? '#FFFFFF' : b.silk} />}
      </View>
      <RNText maxFontSizeMultiplier={BOARD_TEXT_MAX} numberOfLines={2} style={{ color: b.silk, fontSize: 12, lineHeight: 15, textAlign: 'center', ...font(600),
        ...descent(12, 15, BOARD_TEXT_MAX) }} testID={'live-node-name-' + s.id}>{name}</RNText>
      <View style={{ flexDirection: I18nManager.isRTL ? 'row-reverse' : 'row', alignItems: 'flex-start', justifyContent: 'center', gap: 4, maxWidth: '100%' }}>
        {st && s.kind !== 'add' ? <View style={{ width: 7, height: 7, borderRadius: 4, marginTop: 4, backgroundColor: tone || b.silkDim, opacity: tone ? 1 : 0.6 }} /> : null}
        <RNText maxFontSizeMultiplier={BOARD_TEXT_MAX} numberOfLines={2} style={{ flexShrink: 1, color: tone || b.silkDim, fontSize: 10.5, lineHeight: 14, textAlign: 'center', ...font(600),
          ...descent(10.5, 14, BOARD_TEXT_MAX) }}
          testID={'live-node-state-' + s.id}>{state}</RNText>
      </View>
    </Pressable>
  );
}

// ------------------------------------------------------------------ the board
export interface LiveBoardProps {
  live: Live;
  m: PicModel;
  kidState: Record<string, DeviceStateName>;
  /** Polling runs and the tab is in front: packets may move. */
  active: boolean;
  reduce: boolean;
  /** A block was tapped: 'box', 'net', or a slot id ('dev-0', 'rest', ...). */
  onExplain: (which: string) => void;
}

export function LiveBoard({ live, m, kidState, active, reduce, onExplain }: LiveBoardProps) {
  const { scheme } = useTheme();
  const b = boardColors(scheme);
  const pic = live.picture;
  const rtl = I18nManager.isRTL;
  const [width, setWidth] = useState(0);
  const [voice, setVoice] = useState<{ text: string; tone: 'yes' | 'no' } | null>(null);
  const [busy, setBusy] = useState<{ until: Record<string, number>; at: number }>({ until: {}, at: 0 });

  const slots = buildSlots(m.kids);
  const L = width ? layoutBoard(width, slots, rtl) : null;
  const wires = L ? drawWires(L) : {};

  // What the timers and the pacer read: the latest drawing, not the one they were started with.
  const latest = useRef({ wires, slots, m, active, reduce });
  useEffect(() => { latest.current = { wires, slots, m, active, reduce }; });
  const handles = useRef<(DotHandle | null)[]>([]);
  const moving = useRef<boolean[]>([]);
  const pacer = useRef<Pacer<LiveEvent> | null>(null);
  const until = useRef<Record<string, number>>({});
  const timers = useRef({ pump: null as ReturnType<typeof setTimeout> | null, busy: null as ReturnType<typeof setTimeout> | null,
    voice: null as ReturnType<typeof setTimeout> | null, lastVoice: 0, later: new Set<ReturnType<typeof setTimeout>>() });
  const register = useCallback((i: number, h: DotHandle | null) => { handles.current[i] = h; moving.current[i] = false; }, []);
  const queue = () => (pacer.current = pacer.current || new Pacer<LiveEvent>({ gap: 380, max: 10 }));

  /** pb-picture.js busy (line 293) and paintWires' timer (line 288): a trace looks busy for a while, drawn again when that ends. */
  function markBusy(ids: string[]) {
    const n = phoneNow(), tm = timers.current;
    ids.forEach((id) => { until.current[id] = n + BUSY_MS; });
    setBusy({ until: { ...until.current }, at: n });
    let soonest = 0;
    Object.keys(until.current).forEach((k) => { const u = until.current[k]; if (u > n && (!soonest || u < soonest)) soonest = u; });
    if (tm.busy) clearTimeout(tm.busy);
    tm.busy = soonest ? setTimeout(() => markBusy([]), Math.max(100, soonest - n + 50)) : null;
  }

  /** pb-picture.js say (line 347): what the box decided, for 2.6 s, at most one every 1.2 s. */
  function say(text: string, tone: 'yes' | 'no') {
    const n = phoneNow(), tm = timers.current;
    if (n - tm.lastVoice < 1200) return;
    tm.lastVoice = n;
    setVoice({ text, tone });
    if (tm.voice) clearTimeout(tm.voice);
    tm.voice = setTimeout(() => setVoice(null), 2600);
  }

  /** pb-picture.js animate (line 491). */
  function animate(ev: LiveEvent) {
    const cur = latest.current, tm = timers.current;
    if (!cur.wires[wireOf(ev.slot)]) return;
    const route = packetRoute(ev.kind, ev.slot, !!cur.wires[answerOf(ev.slot)]);
    const { kidByIp } = slotMaps(cur.slots);
    const lab = resolveLabel(labelParts(ev, kidByIp, cur.m), cur.m, t), who = whoFor(ev, kidByIp, t);
    const spoken = () => say(sayFor(ev.kind, lab.text, who, t), ev.kind === 'blocked' ? 'no' : 'yes');
    markBusy(route.busy);
    const i = cur.reduce || !cur.active ? -1 : POOL_IDS.findIndex((k) => handles.current[k] && !moving.current[k]);
    const h = i >= 0 ? handles.current[i] : null;
    const built = h ? buildGeo(route.legs, cur.wires) : null;
    if (!h || !built) { spoken(); return; }                     // Stage._instant: nothing moves, the box still answers
    moving.current[i] = true;
    h.run(built.geo, KIND[ev.kind] || 0, built.ms, () => { moving.current[i] = false; });
    const later = setTimeout(() => { tm.later.delete(later); spoken(); }, built.first);      // arrived at the box
    tm.later.add(later);
  }

  /** pb-picture.js pump and schedulePump (lines 542-552): queued events at a gentle pace. */
  function pump() {
    const p = queue(), tm = timers.current;
    tm.pump = null;
    if (!latest.current.active) { p.queue.length = 0; return; }
    const ev = p.next(phoneNow());
    if (ev) animate(ev);
    if (p.queue.length) tm.pump = setTimeout(pump, Math.max(60, p.gap - (phoneNow() - p.last) + 20));
  }
  function schedulePump() {
    const p = queue(), tm = timers.current;
    if (tm.pump || !p.queue.length) return;
    tm.pump = setTimeout(pump, Math.max(0, p.gap - (phoneNow() - p.last)));
  }

  useEffect(() => {
    if (!active) return undefined;
    return live.onFresh((evs) => { queue().push(evs); schedulePump(); });
  }, [active, live]);              // eslint-disable-line react-hooks/exhaustive-deps

  // pb-picture.js onGate (line 867): not in front any more, or Reduce Motion switched on: everything that moves stops, nothing waits.
  useEffect(() => {
    if (active && !reduce) return;
    const tm = timers.current;
    handles.current.forEach((h, i) => { if (h) h.clear(); moving.current[i] = false; });
    if (pacer.current) pacer.current.queue.length = 0;
    tm.later.forEach(clearTimeout); tm.later.clear();
  }, [active, reduce]);

  useEffect(() => {
    const tm = timers.current;
    return () => {
      [tm.pump, tm.busy, tm.voice].forEach((x) => { if (x) clearTimeout(x); });
      tm.later.forEach(clearTimeout);
    };
  }, []);

  const isBusy = (id: string) => (busy.until[id] || 0) > busy.at;
  const bySlot: Record<string, Slot> = {};
  slots.forEach((s) => { bySlot[s.id] = s; });

  /** paintWires (line 272): each trace's colour, dashes and whether it is busy. */
  function look(id: string): { stroke: string; dash?: string; opacity: number; flow: string | null } {
    const slotId = id === 'w-rest' || id === 'a-rest' ? 'rest' : id.replace(/^[wa]-/, '');
    const s = bySlot[slotId], hot = isBusy(id);
    if (s) {
      const k = wireLook(s, kidState), answer = id.startsWith('a-');
      const flow = hot ? (k === 'warn' || k === 'off' ? b.ask : answer ? b.yes : b.copperHot) : null;
      if (k === 'warn') return { stroke: b.ask, dash: '6 5', opacity: 1, flow };
      if (k === 'off') return { stroke: b.off, opacity: 1, flow };
      if (k === 'ok') return { stroke: b.copper, opacity: 1, flow };
      return { stroke: hot ? b.copper : b.copperDim, opacity: 0.75, flow };
    }
    if (id === 'w-hole') return { stroke: b.hole, opacity: 1, flow: hot ? b.no : null };
    return { stroke: hot ? b.copper : b.copperDim, opacity: 1, flow: hot ? b.copperHot : null };
  }

  // Inside the board's 2 pt border; its own frame is left to right, and it mirrors itself for Arabic as the page's board does.
  const onLayout = (e: LayoutChangeEvent) => { const w = Math.round(e.nativeEvent.layout.width) - 4; if (w !== width) setWidth(w); };
  const boxR = L ? L.boxes.box : null, hole = L ? L.boxes.hole : null, net = L ? L.boxes.net : null;
  const boxSub = voice ? voice.text : idleVoice(m, pic.blockingOff, t);
  const mono = Platform.select({ ios: 'Menlo', default: 'monospace' });

  return (
    <View onLayout={onLayout} testID="live-board"
      style={{ height: L ? L.h + 4 : 384, direction: 'ltr', borderRadius: 14, borderWidth: 2, borderColor: b.pcbLine, backgroundColor: b.pcb, overflow: 'hidden' }}>
      {L && boxR && hole && net ? (
        <>
          <Svg width={L.w} height={L.h} style={{ position: 'absolute', left: 0, top: 0 }} pointerEvents="none">
            <Defs>
              <Pattern id="pcb-dots" width={14} height={14} patternUnits="userSpaceOnUse">
                <Circle cx={1} cy={1} r={1} fill="rgba(255,255,255,0.07)" />
              </Pattern>
            </Defs>
            <Rect x={0} y={0} width={L.w} height={L.h} fill="url(#pcb-dots)" />
            {/* fiducials: the round alignment marks every board carries in two corners */}
            {[{ x: rtl ? 14.5 : L.w - 14.5, y: 13.5 }, { x: rtl ? L.w - 14.5 : 14.5, y: L.h - 13.5 }].map((p, i) => (
              <G key={'f' + i}>
                <Circle cx={p.x} cy={p.y} r={8.5} fill={b.copperDim} />
                <Circle cx={p.x} cy={p.y} r={7.5} fill={b.pcb} />
                <Circle cx={p.x} cy={p.y} r={4.5} fill={b.copper} />
              </G>
            ))}
            {/* a chip's silver legs on both sides */}
            {slots.filter((s) => s.kind === 'kid' || s.kind === 'more').map((s) => {
              const r = L.boxes[s.id];
              return [r.x - 5.5, r.x + r.w + 5.5].map((x, i) => (
                <Path key={s.id + i} d={'M' + x + ' ' + (r.y + 16) + 'V' + (r.y + r.h - 16)} stroke={b.leg} strokeWidth={5} strokeDasharray="3 5" />
              ));
            })}
            {Object.keys(wires).map((id) => {
              const g = wires[id], lk = look(id), first = g.pts[0], last = g.pts[g.pts.length - 1];
              return (
                <G key={id} opacity={lk.opacity}>
                  <Path d={g.d} stroke={lk.stroke} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={lk.dash} fill="none" />
                  {lk.flow ? <Path d={g.d} stroke={lk.flow} strokeWidth={3} strokeLinecap="round" strokeDasharray="2 11" fill="none" /> : null}
                  <Polygon points={arrow(g)} fill={b.silk} />
                  <Circle cx={first.x} cy={first.y} r={4.5} fill={b.pad} />
                  <Circle cx={first.x} cy={first.y} r={1.6} fill={b.drill} />
                  <Circle cx={last.x} cy={last.y} r={4.5} fill={b.pad} />
                  <Circle cx={last.x} cy={last.y} r={1.6} fill={b.drill} />
                </G>
              );
            })}
            {/* the black hole: a big drain via, a copper ring, a dark core that swallows a no */}
            <Circle cx={hole.cx} cy={hole.cy} r={hole.w / 2 + 7} stroke={b.copper} strokeWidth={2} strokeDasharray="4 4" fill="none" />
            <Circle cx={hole.cx} cy={hole.cy} r={hole.w * 0.33} fill={b.copperDim} />
            <Circle cx={hole.cx} cy={hole.cy} r={hole.w * 0.28} fill="#1E1408" />
            <Circle cx={hole.cx} cy={hole.cy} r={hole.w * 0.18} fill="#000000" />
            <Circle cx={hole.cx} cy={hole.cy} r={7} fill="#3B2B7A" />
            <Circle cx={hole.cx} cy={hole.cy} r={3.5} fill="#000000" />
          </Svg>

          {slots.map((s) => (
            <Chip key={s.id} s={s} r={L.boxes[s.id]} kidState={kidState} clientsHidden={pic.clientsHidden} b={b} onPress={() => onExplain(s.id)} />
          ))}

          <Pressable accessibilityRole="button" accessibilityLabel={t('lvBox') + '. ' + boxSub} onPress={() => onExplain('box')} testID="live-node-box"
            style={({ pressed }) => ({ position: 'absolute', left: boxR.x, top: boxR.y, width: boxR.w, height: boxR.h, flexDirection: rtl ? 'row-reverse' : 'row',
              alignItems: 'center', gap: 10, paddingHorizontal: 12, borderRadius: 4, borderWidth: 2, borderColor: voice && voice.tone === 'no' ? b.no : b.copper,
              backgroundColor: b.chip, transform: [{ translateY: pressed ? 1 : 0 }] })}>
            <RNText maxFontSizeMultiplier={BOARD_TEXT_MAX} style={[{ position: 'absolute', top: 3, color: b.silkDim, fontSize: 8, fontFamily: mono, fontWeight: '700' }, rtl ? { right: 6 } : { left: 6 }]}>IC1</RNText>
            <View style={[{ position: 'absolute', top: 6, width: 8, height: 8, borderRadius: 2,
              backgroundColor: voice && voice.tone === 'no' ? b.no : b.yes, opacity: voice ? 1 : 0.55 }, rtl ? { left: 7 } : { right: 7 }]} />
            <View style={{ width: 40, height: 40, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.08)', alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="shield" size={24} color={b.silk} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <RNText maxFontSizeMultiplier={BOARD_TEXT_MAX} numberOfLines={1} style={{ color: b.silk, fontSize: 15, lineHeight: 19, textAlign: rtl ? 'right' : 'left', ...font(700),
                ...descent(15, 19, BOARD_TEXT_MAX) }}>{t('lvBox')}</RNText>
              <RNText maxFontSizeMultiplier={BOARD_TEXT_MAX} numberOfLines={2} style={{ color: voice && voice.tone === 'no' ? '#FFC2BC' : b.silkDim, fontSize: 12, lineHeight: 16,
                textAlign: rtl ? 'right' : 'left', ...font(400), ...descent(12, 16, BOARD_TEXT_MAX) }} testID="live-box-voice">{boxSub}</RNText>
            </View>
          </Pressable>

          <Pressable accessibilityRole="button" accessibilityLabel={t('lvNet')} onPress={() => onExplain('net')} testID="live-node-net"
            style={({ pressed }) => ({ position: 'absolute', left: net.x, top: net.y, width: net.w, height: net.h, flexDirection: rtl ? 'row-reverse' : 'row',
              alignItems: 'center', justifyContent: 'center', gap: 9, borderRadius: 4, borderWidth: 2, borderColor: b.netEdge, backgroundColor: b.net,
              transform: [{ translateY: pressed ? 1 : 0 }] })}>
            <RNText maxFontSizeMultiplier={BOARD_TEXT_MAX} style={[{ position: 'absolute', top: 3, color: '#A9B4D6', fontSize: 8, fontFamily: mono, fontWeight: '700' }, rtl ? { right: 6 } : { left: 6 }]}>J1</RNText>
            <Icon name="globe" size={20} color={b.silk} />
            <RNText maxFontSizeMultiplier={BOARD_TEXT_MAX} style={{ color: b.silk, fontSize: 14.5, ...font(700) }}>{t('lvNet')}</RNText>
          </Pressable>

          <View pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden
            style={{ position: 'absolute', left: 0, top: 0, width: L.w, height: L.h }}>
            {POOL_IDS.map((i) => <Dot key={i} index={i} register={register} b={b} />)}
          </View>
        </>
      ) : null}
    </View>
  );
}
