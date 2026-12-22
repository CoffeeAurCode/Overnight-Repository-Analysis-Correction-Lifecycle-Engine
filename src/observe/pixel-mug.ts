// The Coffee Aur Code mug as terminal pixels. Each text row holds two pixel rows (half blocks), so
// it is 30 columns by 14 rows. The mood comes from what the run is really doing.

import type { Mood } from "./feed.ts";

export const RGB = {
  bg: [11, 9, 9], body: [38, 32, 31], cream: [246, 237, 224], red: [245, 34, 45], coffee: [199, 122, 58],
  dim: [179, 165, 152], muted: [132, 116, 105], faint: [96, 82, 74], green: [127, 209, 155], amber: [240, 180, 90]
} as const;
export type Color = keyof typeof RGB;
export const fg = (c: Color) => `\x1b[38;2;${RGB[c].join(";")}m`;
export const bg = (c: Color) => `\x1b[48;2;${RGB[c].join(";")}m`;

export const MUG_WIDTH = 30;
export const MUG_ROWS = 14;

const FLAMES = [
  ["......w.......", ".....ww...r...", "....rww..rr...", "...rrwww.rrw..", "..rrrwwwrrww..", "..rrrrwwrrwww.", "...rrrwwwrww..", ".....rrwrww..."],
  [".......w......", "......ww......", ".....rww..r...", "...rrrww.rr...", "..rrrwwwrrww..", "..rrrrwwwrrww.", "...rrrrwwrww..", ".....rrwrww..."],
  [".....w........", ".....ww....r..", "....rrww..rr..", "...rrrwwwrrw..", "..rrrrwwrrwww.", "..rrrwwwrrwww.", "...rrrwwwrww..", ".....rrwrww..."]
];

/** One animation frame as MUG_ROWS strings, each MUG_WIDTH columns wide. */
export function mugFrame(mood: Mood, frame: number): string[] {
  const grid: (Color | undefined)[][] = Array.from({ length: 30 }, () => Array<Color | undefined>(MUG_WIDTH).fill(undefined));
  const dot = (x: number, y: number, c: Color) => {
    if (grid[y] && x >= 0 && x < MUG_WIDTH) grid[y]![x] = c;
  };
  const row = (y: number, a: number, b: number, c: Color) => {
    for (let x = a; x <= b; x++) dot(x, y, c);
  };
  const under = (y: number, a: number, b: number, c: Color) => {
    for (let x = a; x <= b; x++) if (!grid[y]![x]) dot(x, y, c);
  };
  const asleep = mood === "sleep";
  const o = mood === "happy" && frame % 6 < 3 ? 0 : 2; // hop when happy

  const flame = FLAMES[Math.floor(frame / 3) % 3]!;
  flame.slice(asleep ? 3 : 0).forEach((line, y) => [...line].forEach((ch, x) => ch !== "." && dot(x + 6, y + o + (asleep ? 3 : 0), ch === "r" ? "red" : "cream")));

  // rim, coffee, body, handle, feet
  under(7 + o, 6, 19, "cream");
  row(8 + o, 4, 5, "cream");
  under(8 + o, 6, 19, "coffee");
  row(8 + o, 20, 21, "cream");
  row(9 + o, 4, 21, "cream");
  for (let y = 10; y <= 21; y++) {
    const inset = y > 19 ? y - 19 : 0;
    dot(4 + inset, y + o, "cream");
    row(y + o, 5 + inset, 20 - inset, "body");
    dot(21 - inset, y + o, "cream");
  }
  row(22 + o, 7, 18, "cream");
  row(11 + o, 22, 25, "cream");
  row(12 + o, 22, 25, "body");
  dot(26, 12 + o, "cream");
  for (let y = 13; y <= 16; y++) {
    dot(23, y + o, "cream");
    row(y + o, 24, 25, "body");
    dot(26, y + o, "cream");
  }
  row(17 + o, 22, 25, "body");
  dot(26, 17 + o, "cream");
  row(18 + o, 22, 25, "cream");
  if (!asleep) {
    row(23 + o, 7, 10, "cream");
    row(23 + o, 15, 18, "cream");
  }

  // Where the magnifying glass is: it slides from one eye to the other and back.
  const swing = frame % 32;
  const lens = 9 + Math.round((7 * (swing < 16 ? swing : 32 - swing)) / 16);
  const reading = Math.floor(frame / 4) % 3 === 1 ? 1 : 0;
  const pupil: Partial<Record<Mood, [number, number]>> = { scout: [lens > 12 ? 1 : 0, 13], plan: [Math.floor(frame / 6) % 2, 14], write: [reading, 14], review: [reading, 14], think: [1, 12], code: [1, 14], oops: [1, 13], scan: [frame % 24 < 12 ? 1 : 0, 13] };
  for (const x of [8, 15]) {
    if (mood === "happy") {
      dot(x, 13 + o, "cream");
      row(12 + o, x + 1, x + 2, "cream");
      dot(x + 3, 13 + o, "cream");
    } else if (asleep) {
      dot(x, 13 + o, "cream");
      row(14 + o, x + 1, x + 2, "cream");
      dot(x + 3, 13 + o, "cream");
    } else if (mood === "test") {
      row(11 + o, 6, 19, "cream");
      for (let y = 12; y <= 14; y++) row(y + o, x - 1, x + 3, "bg");
      dot(x, 13 + o, "cream");
      dot(x + 1, 12 + o, "cream");
    } else if (frame % 44 > 41) row(14 + o, x, x + 2, "cream"); // blink
    else {
      for (let y = 12; y <= 15; y++) row(y + o, x, x + 2, "cream");
      const [px, py] = pupil[mood] ?? [1, 13];
      for (const a of [0, 1]) for (const b of [0, 1]) dot(x + px + a, py + b + o, "bg");
      if (mood === "code") dot(x === 8 ? x + 2 : x, 12 + o, "body");
    }
  }
  const code = (y: number, c: Color) => {
    for (const [x, dy] of [[9, 0], [8, 1], [9, 2], [13, 0], [12, 1], [12, 2], [16, 0], [17, 1], [16, 2]] as const) dot(x, y + dy, c);
  };
  if (mood === "code") {
    row(16 + o, 5, 20, "cream");
    for (let y = 17; y <= 23; y++) {
      dot(5, y + o, "cream");
      row(y + o, 6, 19, "body");
      dot(20, y + o, "cream");
    }
    row(24 + o, 3, 22, "cream");
    const tap = frame % 2;
    row(21 + o - tap, 3, 4, "cream");
    row(20 + o + tap, 21, 22, "cream");
    code(19 + o, "red");
      // Little bits of code fly off while it types.
    for (let i = 0; i < 3; i++) {
      const up = (frame + i * 7) % 21;
      if (up < 16) dot(27 + (i % 2) + (Math.floor(up / 4) % 2), 19 - up, i === 1 ? "coffee" : "red");
    }
  } else if (mood === "plan") {
    // A board where the plan appears box by box: do this, then this, then this.
    row(18 + o, 2, 23, "cream");
    for (let y = 19; y <= 24; y++) {
      dot(2, y + o, "cream");
      row(y + o, 3, 22, "bg");
      dot(23, y + o, "cream");
    }
    row(25 + o, 2, 23, "cream");
    const at = Math.floor(frame / 3) % 10;
    for (const [i, x] of [4, 11, 18].entries()) {
      if (at >= i * 2) for (let y = 20; y <= 23; y++) row(y + o, x, x + 3, y === 20 || y === 23 ? "red" : at > i * 2 ? "coffee" : "red");
      if (i < 2 && at > i * 2) row(22 + o, x + 4, x + 6, "cream");
    }
    // Thinking dots.
    for (let i = 0; i <= Math.floor(frame / 4) % 4; i++) if (i < 3) row(6 - i, 23 + i * 2, 24 + i * 2, "cream");
  } else if (mood === "write") {
    // A sheet of paper, a pencil, and lines that get longer.
    for (let y = 18; y <= 25; y++) row(y + o, 4, 21, "cream");
    const n = frame % 48;
    const lengths = [14, 11, 13];
    let left = n;
    let tip: [number, number] = [6, 19];
    for (const [i, len] of lengths.entries()) {
      const part = Math.max(0, Math.min(len, left));
      if (part > 0) row(19 + i * 2 + o, 6, 5 + part, "muted");
      if (left > 0) tip = [6 + part, 19 + i * 2];
      left -= len;
    }
    for (let i = 0; i < 6; i++) for (const w of [0, 1]) dot(tip[0] + i + w, tip[1] + o - i - (frame % 2), i === 0 ? "body" : i === 5 ? "cream" : "red");
  } else if (mood === "review") {
    // Round glasses, and a list that gets ticked off.
    for (const x of [8, 15]) {
      row(11 + o, x - 1, x + 3, "amber");
      row(16 + o, x - 1, x + 3, "amber");
      for (let y = 12; y <= 15; y++) (dot(x - 2, y + o, "amber"), dot(x + 4, y + o, "amber"));
    }
    for (let y = 18; y <= 25; y++) row(y + o, 4, 21, "cream");
    row(17 + o, 10, 15, "coffee");
    const seen = Math.floor(frame / 7) % 5;
    for (const i of [0, 1, 2]) {
      const y = 19 + i * 2 + o;
      row(y, 11, 19 - (i % 2) * 2, "muted");
      if (seen > i) for (const [dx, dy] of [[0, 0], [1, 1], [2, 0], [3, -1]] as const) dot(6 + dx, y + dy, "green");
      else row(y, 6, 7, "dim");
    }
  } else code(17 + o, "cream");

  if (mood === "scout") {
    // The magnifying glass, with one very big eye in it.
    const cy = 14 + o;
    for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) {
      const d = Math.hypot(x, y);
      if (d < 3.4) dot(lens + x, cy + y, "cream");
      else if (d < 4.4) dot(lens + x, cy + y, "coffee");
    }
    for (const a of [0, 1, 2]) for (const b of [-1, 0, 1]) dot(lens - 1 + a, cy + b, "bg");
    dot(lens - 1, cy - 1, "cream");
    for (let i = 0; i < 5; i++) for (const w of [0, 1]) dot(lens + 3 + i + w, cy + 4 + i, "coffee");
  }
  if (mood === "test") {
    // A test tube that bubbles while the tests or the scan run.
    for (let y = 11; y <= 22; y++) (dot(0, y, "cream"), dot(2, y, "cream"));
    dot(1, 23, "cream");
    const top = 15 + (Math.floor(frame / 4) % 2);
    for (let y = top; y <= 22; y++) dot(1, y, "green");
    for (let i = 0; i < 3; i++) {
      const y = 22 - ((frame + i * 6) % 18);
      dot(1, y, y >= top ? "cream" : "green");
    }
  }

  if (mood === "happy") {
    for (let i = 0; i < 12; i++) {
      const x = (i * 11) % MUG_WIDTH;
      const y = (i * 7 + frame) % 26;
      if (!grid[y]![x]) dot(x, y, (["red", "cream", "coffee"] as const)[i % 3]!);
    }
  }
  const sign = mood === "think" ? ["rrr", "..r", ".rr", "...", ".r."] : mood === "oops" ? [".r.", ".r.", ".r.", "...", ".r."] : [];
  sign.forEach((line, y) => [...line].forEach((ch, x) => ch === "r" && dot(25 + x, y + 2, "red")));
  if (asleep) {
    const zed = (x: number, y: number, size: number) => {
      row(y, x, x + size - 1, "dim");
      for (let i = 1; i < size - 1; i++) dot(x + size - 1 - i, y + i, "dim");
      row(y + size - 1, x, x + size - 1, "dim");
    };
    const n = Math.floor(frame / 5) % 4;
    if (n > 0) zed(22, 7, 3);
    if (n > 1) zed(26, 2, 4);
  }

  const out: string[] = [];
  for (let y = 0; y < MUG_ROWS * 2; y += 2) {
    out.push(grid[y]!.map((top, x) => {
      const bottom = grid[y + 1]![x];
      return !top && !bottom ? `${bg("bg")} ` : `${fg(top ?? "bg")}${bg(bottom ?? "bg")}▀`;
    }).join("") + bg("bg"));
  }
  return out;
}
