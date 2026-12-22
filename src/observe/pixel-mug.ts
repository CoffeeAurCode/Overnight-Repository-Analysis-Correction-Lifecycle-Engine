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

  const pupil: Partial<Record<Mood, [number, number]>> = { think: [1, 12], code: [1, 14], oops: [1, 13], scan: [frame % 24 < 12 ? 1 : 0, 13] };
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
  } else code(17 + o, "cream");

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
