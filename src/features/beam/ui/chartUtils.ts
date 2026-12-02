// SVG 图表小工具：线性刻度、路径生成、坐标映射

export interface Scale {
  x: (v: number) => number;
  y: (v: number) => number;
}

export function makeScale(domainMin: number, domainMax: number, rangeMin: number, rangeMax: number): (v: number) => number {
  const span = domainMax - domainMin || 1;
  return (v: number) => rangeMin + ((v - domainMin) / span) * (rangeMax - rangeMin);
}

/** 生成折线 path，null/NaN 处断开 */
export function linePath(xs: number[], ys: Array<number | null>, sx: (v: number) => number, sy: (v: number) => number): string {
  let d = '';
  let pen = false;
  for (let i = 0; i < xs.length; i++) {
    const y = ys[i];
    if (y === null || !Number.isFinite(y)) { pen = false; continue; }
    const px = sx(xs[i]);
    const py = sy(y);
    d += `${pen ? 'L' : 'M'}${px.toFixed(2)},${py.toFixed(2)} `;
    pen = true;
  }
  return d.trim();
}

export function niceTicks(min: number, max: number, count = 5): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max) || min === max) return [min];
  const span = max - min;
  const raw = span / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  const step = (norm >= 5 ? 10 : norm >= 2 ? 5 : norm >= 1 ? 2 : 1) * mag;
  const start = Math.ceil(min / step) * step;
  const ticks: number[] = [];
  for (let v = start; v <= max + step * 1e-6; v += step) ticks.push(Number(v.toFixed(10)));
  return ticks;
}

export function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}
