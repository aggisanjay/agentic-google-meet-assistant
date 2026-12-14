/** Layered paper landscape. Seeded paths keep server and browser rendering identical. */
function ridge(heights: number[], amplitude: number, seed: number) {
  let n = seed;
  const noise = () => {
    n = (n * 16807) % 2147483647;
    return n / 2147483647 - 0.5;
  };
  function join(
    x: number,
    y: number,
    end: number,
    to: number,
    a: number,
  ): string {
    if (end - x < 5) return "L" + Math.round(end) + " " + Math.round(to);
    const m = (x + end) / 2,
      v = (y + to) / 2 + a * noise();
    return join(x, y, m, v, a * 0.61) + join(m, v, end, to, a * 0.61);
  }
  let d = "M0 " + heights[0];
  for (let i = 1; i < heights.length; i++) {
    const w = 1600 / (heights.length - 1);
    d += join((i - 1) * w, heights[i - 1], i * w, heights[i], amplitude);
  }
  return d + "V800H0Z";
}

const layers = [
  [
    362, 318, 386, 365, 431, 461, 449, 503, 529, 476, 460, 391, 425, 339, 379,
    296, 363,
  ],
  [
    380, 418, 394, 455, 444, 484, 544, 520, 593, 516, 498, 463, 411, 475, 414,
    424, 357,
  ],
  [
    410, 460, 516, 510, 566, 538, 599, 565, 620, 601, 548, 518, 517, 519, 462,
    501, 437,
  ],
  [
    512, 555, 546, 608, 622, 661, 680, 700, 720, 670, 632, 559, 606, 555, 574,
    511, 506,
  ],
  [
    600, 628, 676, 720, 739, 775, 800, 800, 800, 790, 750, 773, 678, 664, 638,
    631, 570,
  ],
];
const shades = [
  ["#979bd7", "#ffe3cc"],
  ["#827fd0", "#d1c8fb"],
  ["#6265bd", "#aea7ef"],
  ["#454fa0", "#7982d6"],
  ["#303879", "#5860ad"],
];
function trees() {
  return Array.from({ length: 102 }, (_, i) => {
    const x = i * 16,
      base = i < 51 ? 600 + x * 0.35 : 570 + (1600 - x) * 0.39;
    const h = 18 + Math.abs(Math.sin(i * 302.33)) * 78;
    const b = Math.round(base) + 20;
    return (
      "M" + x + " " + b + "l12 -" + Math.round(h) + " 12 " + Math.round(h) + "Z"
    );
  }).join(" ");
}
export function Landscape() {
  return (
    <div className="sky" aria-hidden="true">
      <svg viewBox="0 0 1600 800" preserveAspectRatio="none" className="peaks">
        <defs>
          {shades.map(([a, b], i) => (
            <linearGradient id={"ridge" + i} key={a} x2="0" y2="1">
              <stop stopColor={a} />
              <stop offset=".7" stopColor={b} />
            </linearGradient>
          ))}
          <filter id="mist">
            <feGaussianBlur stdDeviation="9" />
          </filter>
          <filter id="cloud">
            <feTurbulence
              baseFrequency=".012 .025"
              numOctaves="4"
              type="fractalNoise"
              seed="14"
            />
            <feDisplacementMap in="SourceGraphic" scale="80" />
            <feGaussianBlur stdDeviation="4" />
          </filter>
        </defs>
        <g className="clouds" fill="#fff" filter="url(#cloud)" opacity=".82">
          <path d="M-120 290Q-90 168 35 164Q94 80 181 195Q273 180 304 235L492 264Z" />
          <path d="M1168 208Q1235 189 1320 192Q1362 144 1435 150Q1480 48 1585 149L1750 181V228Z" />
          <path d="M0 315Q186 265 309 299L621 316ZM1110 290L1378 262L1666 252V304Z" />
        </g>
        {layers.map((ys, i) => (
          <g key={i}>
            <path
              d={ridge(ys, [43, 30, 22, 13, 10][i], 345 + i)}
              fill={"url(#ridge" + i + ")"}
            />
            {i === 0 && (
              <path
                fill="#f2e5fa"
                opacity=".8"
                d="M36 348L100 318L164 360L107 337L121 352L86 334ZM1440 347L1500 296L1584 355L1515 324L1523 339L1492 318L1472 342Z"
              />
            )}
            {i === 2 && (
              <path
                d="M0 522Q245 511 566 609L1258 570L1600 499V547L1194 623L210 590Z"
                fill="#dfd5ff"
                opacity=".42"
                filter="url(#mist)"
              />
            )}
            {i === 4 && <path d={trees()} fill="#343c80" opacity=".85" />}
          </g>
        ))}
        <g
          fill="none"
          stroke="#333960"
          strokeWidth="2.2"
          strokeLinecap="round"
          opacity=".74"
        >
          <path d="M242 270q10 0 15 6 3-9 15-11M275 238q7 0 11 5 4-7 13-7M312 264q5-2 10 2 1-5 8-8M1290 321q5 1 9 6 4-4 10-3M1320 311q7-1 11 6 4-7 12-8" />
        </g>
      </svg>
    </div>
  );
}
