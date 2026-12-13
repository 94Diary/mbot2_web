import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { HttpError, notFound } from '../http.js';

const NAME_RE = /^[A-Za-z0-9_]+$/;
const TILT_LIMIT = 0.01;
const MAX_DEPTH = 64;
const unreadable = () => new HttpError(422, 'WORLD_UNREADABLE', 'อ่านผังของสนามนี้ไม่ได้');
const round3 = (v) => Math.round(v * 1000) / 1000;

const numbers = (text, count) => {
  const parts = text.trim().split(/\s+/).map(Number);
  return parts.length >= count && parts.slice(0, count).every(Number.isFinite) ? parts.slice(0, count) : null;
};

/** Where one box visual sits, flattened to 2D. null when any layer is tilted. */
function placeVisual(visual) {
  let x = 0;
  let y = 0;
  let yaw = 0;
  for (const frame of visual.chain) {
    const pose = frame.pose;
    if (!pose) continue;
    if (Math.abs(pose[3]) > TILT_LIMIT || Math.abs(pose[4]) > TILT_LIMIT) return null;
    x += pose[0] * Math.cos(yaw) - pose[1] * Math.sin(yaw);
    y += pose[0] * Math.sin(yaw) + pose[1] * Math.cos(yaw);
    yaw += pose[5];
  }
  return { x, y, yaw };
}

function classify([, , sz], color) {
  if (sz >= 0.02) return 'walls';
  if (!color) return null;
  const [r, g, b] = color;
  if (Math.max(r, g, b) <= 0.15) return 'lines';
  if (r >= 0.6 && g <= 0.3 && b <= 0.3) return 'goals';
  if (b >= 0.6 && r <= 0.3 && g <= 0.7) return 'starts';
  return null;
}

/** Drops `<open … close>` spans in one pass; an unterminated span drops the rest of the text. */
function stripSpans(text, open, close) {
  let out = '';
  let at = 0;
  for (;;) {
    const start = text.indexOf(open, at);
    if (start < 0) return out + text.slice(at);
    out += text.slice(at, start);
    const end = text.indexOf(close, start + open.length);
    if (end < 0) return out;
    at = end + close.length;
  }
}

/** Top-down rectangles from a Gazebo .sdf: only box visuals; the rest of the file is ignored. */
export function parseWorldLayout(sdfText, { maxShapes = 10000 } = {}) {
  const text = stripSpans(stripSpans(String(sdfText), '<!--', '-->'), '<?', '?>');
  const tokens = /<(\/?)([A-Za-z_][\w:.-]*)[^<>]*?(\/?)>|([^<]+)/g;
  const stack = [];
  const open = new Map(); // tag → how many are on the stack, so a stray close tag costs O(1)
  const visuals = [];
  for (const m of text.matchAll(tokens)) {
    const [, closing, tag, selfClosing, chars] = m;
    if (chars !== undefined) {
      if (stack.length) stack.at(-1).text += chars;
      continue;
    }
    if (!closing) {
      if (!selfClosing) { stack.push({ tag, text: '', pose: null }); open.set(tag, (open.get(tag) ?? 0) + 1); }
      continue;
    }
    if (!open.get(tag)) continue;
    let frame = stack.pop();
    while (frame.tag !== tag) { open.set(frame.tag, open.get(frame.tag) - 1); frame = stack.pop(); }
    open.set(tag, open.get(tag) - 1);
    const parent = stack.at(-1);
    if (!parent) continue;
    if (tag === 'pose' && ['model', 'link', 'visual'].includes(parent.tag)) parent.pose = numbers(frame.text, 6);
    else if (tag === 'size' && parent.tag === 'box' && stack.at(-2)?.tag === 'geometry' && stack.at(-3)?.tag === 'visual') {
      stack.at(-3).size = numbers(frame.text, 3);
    } else if ((tag === 'diffuse' || tag === 'ambient') && parent.tag === 'material' && stack.at(-2)?.tag === 'visual') {
      const color = numbers(frame.text, 3);
      const holder = stack.at(-2);
      if (color && (tag === 'diffuse' || !holder.color)) holder.color = color;
    } else if (tag === 'visual' && frame.size && stack.length <= MAX_DEPTH) { // deeper than any real world: skip, keeps memory bounded
      visuals.push({ size: frame.size, color: frame.color ?? null, chain: [...stack.filter((f) => f.tag === 'model' || f.tag === 'link'), frame] });
    }
  }
  const out = { frame: 'world', bounds: null, lines: [], walls: [], starts: [], goals: [] };
  let count = 0;
  for (const visual of visuals) {
    const kind = classify(visual.size, visual.color);
    if (!kind) continue;
    const spot = placeVisual(visual);
    if (!spot) continue;
    if (++count > maxShapes) throw unreadable();
    const rect = { x: round3(spot.x), y: round3(spot.y), w: round3(visual.size[0]), h: round3(visual.size[1]), yaw: round3(spot.yaw) };
    out[kind].push(rect);
    const cos = Math.cos(spot.yaw);
    const sin = Math.sin(spot.yaw);
    for (const [dx, dy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const px = spot.x + (dx * visual.size[0] / 2) * cos - (dy * visual.size[1] / 2) * sin;
      const py = spot.y + (dx * visual.size[0] / 2) * sin + (dy * visual.size[1] / 2) * cos;
      const b = out.bounds ?? { min_x: px, min_y: py, max_x: px, max_y: py };
      out.bounds = { min_x: Math.min(b.min_x, px), min_y: Math.min(b.min_y, py), max_x: Math.max(b.max_x, px), max_y: Math.max(b.max_y, py) };
    }
  }
  if (out.bounds) out.bounds = Object.fromEntries(Object.entries(out.bounds).map(([k, v]) => [k, round3(v)]));
  return out;
}

/** Reads `<dir>/<world>.sdf` (name allowlisted) and caches the parse by mtime + size. */
export function createWorldLayoutReader({ dir, maxBytes = 2 * 1024 * 1024, maxShapes = 10000 }) {
  const cache = new Map();
  return {
    async read(world) {
      if (!NAME_RE.test(world)) throw notFound('ไม่พบสนามนี้');
      const file = join(dir, `${world}.sdf`);
      let info;
      try {
        info = await stat(file);
      } catch (error) {
        throw error?.code === 'ENOENT' ? notFound('ไม่พบสนามนี้') : unreadable();
      }
      if (!info.isFile() || info.size > maxBytes) throw unreadable();
      const hit = cache.get(world);
      if (hit && hit.mtimeMs === info.mtimeMs && hit.size === info.size) return hit.layout;
      let layout;
      try {
        layout = { world, ...parseWorldLayout(await readFile(file, 'utf8'), { maxShapes }) };
      } catch (error) {
        if (error instanceof HttpError) throw error;
        if (error?.code === 'ENOENT') throw notFound('ไม่พบสนามนี้');
        throw unreadable();
      }
      cache.set(world, { mtimeMs: info.mtimeMs, size: info.size, layout });
      return layout;
    },
  };
}
