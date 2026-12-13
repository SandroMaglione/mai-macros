import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import path from "node:path";

// Geometry of the Mai mark on a 450-unit square that it fills exactly, built
// on the Typeonce construction (φ = 1.618). Three bars of 106 = 450 / φ³ with
// two gaps of 66 ≈ 106 / φ: 3 · 106 + 2 · 66 = 450, because 3 + 2 / φ = φ³.
// Bar heights are 354 ≈ 450 / √φ, 450 and 278 ≈ 450 / φ. Every bar is a leaf:
// radius 96 (106 − 10) top-left and bottom-right, tips of radius 10 ≈ 106 / φ⁵
// on the other diagonal.
const PHI = (1 + Math.sqrt(5)) / 2;
const SIZE = 450;
const BAR = Math.round(SIZE / PHI ** 3);
const GAP = (SIZE - 3 * BAR) / 2;
const TIP = 10;
const LEAF = BAR - TIP;

const INK = "#111111";
const PAPER = "#ffffff";

const leaf = ({
  x,
  height,
}: {
  readonly x: number;
  readonly height: number;
}): string => {
  const top = SIZE - height;
  return [
    `M${x} ${top + LEAF}`,
    `A${LEAF} ${LEAF} 0 0 1 ${x + LEAF} ${top}`,
    `A${TIP} ${TIP} 0 0 1 ${x + BAR} ${top + TIP}`,
    `V${SIZE - LEAF}`,
    `A${LEAF} ${LEAF} 0 0 1 ${x + TIP} ${SIZE}`,
    `A${TIP} ${TIP} 0 0 1 ${x} ${SIZE - TIP}`,
    "Z",
  ].join("");
};

const MAI_MARK = {
  size: SIZE,
  paths: [
    leaf({ x: 0, height: Math.round(SIZE / Math.sqrt(PHI)) }),
    leaf({ x: BAR + GAP, height: SIZE }),
    leaf({ x: 2 * (BAR + GAP), height: Math.round(SIZE / PHI) }),
  ],
} as const;

const CANVAS = 1024;
// App icon and splash: margin 242 ≈ 1024 / φ³ on every side.
const ICON_MARK = CANVAS - 2 * Math.round(CANVAS / PHI ** 3);
// Android adaptive icon: margin 316 ≈ 1024 / 2φ, so the mark is 1024 / φ² wide
// and stays inside the 626-unit safe circle.
const ADAPTIVE_MARK = CANVAS - 2 * Math.round(CANVAS / (2 * PHI));

const svg = ({
  mark,
  background,
}: {
  readonly mark: number;
  readonly background: string | null;
}): string => {
  const inset = (CANVAS - mark) / 2;
  const backdrop =
    background === null
      ? ""
      : `<rect width="${CANVAS}" height="${CANVAS}" fill="${background}"/>`;
  const paths = MAI_MARK.paths
    .map((d) => `<path d="${d}" fill="${PAPER}"/>`)
    .join("");
  return `<svg width="${CANVAS}" height="${CANVAS}" viewBox="0 0 ${CANVAS} ${CANVAS}" fill="none" xmlns="http://www.w3.org/2000/svg">${backdrop}<g transform="translate(${inset} ${inset}) scale(${mark / MAI_MARK.size})">${paths}</g></svg>\n`;
};

const images = path.join(import.meta.dirname, "..", "assets", "images");

const outputs = [
  { name: "icon.png", mark: ICON_MARK, background: INK },
  { name: "splash-icon.png", mark: ICON_MARK, background: null },
  {
    name: "android-icon-foreground.png",
    mark: ADAPTIVE_MARK,
    background: null,
  },
  {
    name: "android-icon-monochrome.png",
    mark: ADAPTIVE_MARK,
    background: null,
  },
] as const;

writeFileSync(
  path.join(images, "mai-logo.svg"),
  svg({ mark: ICON_MARK, background: INK })
);

for (const output of outputs) {
  // Rasterised with librsvg (`brew install librsvg`).
  execFileSync(
    "rsvg-convert",
    [
      "--width",
      String(CANVAS),
      "--height",
      String(CANVAS),
      "--output",
      path.join(images, output.name),
    ],
    { input: svg({ mark: output.mark, background: output.background }) }
  );
}
