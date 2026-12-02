// 确定性随机数与多元高斯采样（无第三方依赖）

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Box–Muller 标准正态 */
export function gaussian(rand: () => number): number {
  let u = 0;
  let v = 0;
  while (u === 0) u = rand();
  while (v === 0) v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/** 4×4 对称正定矩阵的 Cholesky 下三角（行优先 16 长度） */
export function cholesky4(a: number[][]): Float64Array {
  const l = new Float64Array(16);
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j <= i; j++) {
      let s = a[i][j];
      for (let k = 0; k < j; k++) s -= l[i * 4 + k] * l[j * 4 + k];
      if (i === j) {
        l[i * 4 + j] = Math.sqrt(Math.max(s, 1e-12));
      } else {
        l[i * 4 + j] = s / l[j * 4 + j];
      }
    }
  }
  return l;
}

/** 用 Cholesky 因子把 N 个标准正态向量变换为协方差 sigma 的样本，布局 [x,y,xp,yp] */
export function sampleGaussian4(n: number, sigma: number[][], seed: number): Float64Array {
  const l = cholesky4(sigma);
  const rand = mulberry32(seed);
  const out = new Float64Array(n * 4);
  for (let i = 0; i < n; i++) {
    const g0 = gaussian(rand);
    const g1 = gaussian(rand);
    const g2 = gaussian(rand);
    const g3 = gaussian(rand);
    const g = [g0, g1, g2, g3];
    for (let r = 0; r < 4; r++) {
      let v = 0;
      for (let k = 0; k <= r; k++) v += l[r * 4 + k] * g[k];
      out[i * 4 + r] = v;
    }
  }
  return out;
}
