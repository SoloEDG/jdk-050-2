// 束流相空间物理：4D 协方差、漂移传输、旋转投影、可约束性设计矩阵、
// 辛本征发射度与转角谐波重构。全部为纯函数，便于复测与数值校验。

import { CONTROL_SPEC, type BeamId } from '../model/beam';

export const D2R = Math.PI / 180;

/** 构造对照束在入口平面 z=0 的 4×4 协方差，坐标序 (x, y, x', y')。 */
export function controlCovariance(beam: BeamId): number[][] {
  const sign = beam === 'plus' ? 1 : beam === 'minus' ? -1 : 0;
  const w2 = CONTROL_SPEC.widthSigma ** 2;
  const s2 = CONTROL_SPEC.slopeSigma ** 2;
  const cp = sign * CONTROL_SPEC.positionCoupling;
  const cs = sign * CONTROL_SPEC.slopeCoupling;
  return [
    [w2, cp, 0, 0],
    [cp, w2, 0, 0],
    [0, 0, s2, cs],
    [0, 0, cs, s2],
  ];
}

/**
 * 漂移传输 T(z)：q(z) = T q(0)，q=(x,y,x',y')。
 * 单位约定下 x[mm] += z[m]·x'[mrad]。
 */
export function driftMatrix(z: number): number[][] {
  return [
    [1, 0, z, 0],
    [0, 1, 0, z],
    [0, 0, 1, 0],
    [0, 0, 0, 1],
  ];
}

/**
 * 标记截面的观测行 L = M(θ)·T(z)，输出 m=(u,u')：
 * u = c·x(z) + s·y(z)，u' = c·x'(z) + s·y'(z)。
 * 返回两行长度 4 的系数。
 */
export function observationRows(z: number, thetaDeg: number): [number[], number[]] {
  const th = thetaDeg * D2R;
  const c = Math.cos(th);
  const s = Math.sin(th);
  return [
    [c, s, z * c, z * s],
    [0, 0, c, s],
  ];
}

export interface ProjectedMoments {
  varU: number;
  varUp: number;
  cov: number;
  eps: number;
}

/** 解析计算某标记截面（给定协方差）上 (u,u') 的二阶矩与投影发射度 sqrt(det)。 */
export function projectMoments(sigma: number[][], z: number, thetaDeg: number): ProjectedMoments {
  const [la, lb] = observationRows(z, thetaDeg);
  const moment = (a: number[], b: number[]): number => {
    let v = 0;
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) v += a[i] * sigma[i][j] * b[j];
    return v;
  };
  const varU = moment(la, la);
  const varUp = moment(lb, lb);
  const cov = moment(la, lb);
  const det = Math.max(0, varU * varUp - cov * cov);
  return { varU, varUp, cov, eps: Math.sqrt(det) };
}

/** 10 个独立协方差参数的命名（对应 Σ 中 i≤j 的唯一元素）。 */
export const PARAM_NAMES = [
  'Pxx：Var(x) 横向宽度方差',
  'Pxy：Cov(x,y) 位置横向交叉相关',
  'Pyy：Var(y) 横向宽度方差',
  'Sxx：Var(x′) 斜率方差',
  'Sxy：Cov(x′,y′) 斜率横向交叉相关',
  'Syy：Var(y′) 斜率方差',
  'Qxx：Cov(x,x′) 位置-斜率耦合',
  'Qxy：Cov(x,y′) 位置-斜率交叉耦合',
  'Qyx：Cov(y,x′) 位置-斜率交叉耦合',
  'Qyy：Cov(y,y′) 位置-斜率耦合',
] as const;

/** 参数向量 p → 4×4 对称协方差 */
export function sigmaFromParams(p: ArrayLike<number>): number[][] {
  return [
    [p[0], p[1], p[6], p[7]],
    [p[1], p[2], p[8], p[9]],
    [p[6], p[8], p[3], p[4]],
    [p[7], p[9], p[4], p[5]],
  ];
}

/**
 * 观测设计矩阵 A：每行对应一个矩（Var u、Var u′、Cov(u,u′)），
 * 列对应 10 个协方差参数。观测 = A·p。
 */
export function designMatrix(observations: Array<{ z: number; thetaDeg: number }>): Float64Array {
  const rows = observations.length * 3;
  const a = new Float64Array(rows * 10);
  const paramIndex: Array<[number, number, number]> = [
    [0, 0, 0], [0, 1, 1], [1, 1, 2],
    [2, 2, 3], [2, 3, 4], [3, 3, 5],
    [0, 2, 6], [0, 3, 7], [1, 2, 8], [1, 3, 9],
  ];
  observations.forEach((obs, oi) => {
    const [la, lb] = observationRows(obs.z, obs.thetaDeg);
    const momentRows: Array<[number[], number[]]> = [[la, la], [lb, lb], [la, lb]];
    momentRows.forEach(([ra, rb], mi) => {
      const row = oi * 3 + mi;
      for (const [i, j, k] of paramIndex) {
        let coeff: number;
        if (i === j) coeff = ra[i] * rb[i];
        else coeff = ra[i] * rb[j] + ra[j] * rb[i];
        a[row * 10 + k] = coeff;
      }
    });
  });
  return a;
}

export interface NullDirection {
  vector: number[];
  /** 按绝对值排序后的主要参数方向（参数名 + 分量权重） */
  dominant: Array<{ index: number; name: string; weight: number }>;
}

export interface RankInfo {
  rows: number;
  cols: number;
  rank: number;
  nullDim: number;
  /** 列全零的参数：在当前标记下完全不进入任何观测 */
  inactiveParams: number[];
  nullDirections: NullDirection[];
}

/** 高斯-约当消元求秩与零空间基（数值容差按矩阵尺度）。 */
export function rankAndNull(a: Float64Array, rows: number, cols = 10): RankInfo {
  const r = new Float64Array(a);
  let scale = 0;
  for (let i = 0; i < r.length; i++) scale = Math.max(scale, Math.abs(r[i]));
  const tol = 1e-10 * Math.max(1, scale);
  const pivotCol: number[] = [];
  let row = 0;
  for (let col = 0; col < cols && row < rows; col++) {
    let pivot = row;
    for (let rr = row + 1; rr < rows; rr++) {
      if (Math.abs(r[rr * cols + col]) > Math.abs(r[pivot * cols + col])) pivot = rr;
    }
    if (Math.abs(r[pivot * cols + col]) <= tol) continue;
    if (pivot !== row) {
      for (let c = 0; c < cols; c++) {
        const tmp = r[row * cols + c];
        r[row * cols + c] = r[pivot * cols + c];
        r[pivot * cols + c] = tmp;
      }
    }
    const pv = r[row * cols + col];
    for (let c = 0; c < cols; c++) r[row * cols + c] /= pv;
    for (let rr = 0; rr < rows; rr++) {
      if (rr === row) continue;
      const factor = r[rr * cols + col];
      if (Math.abs(factor) < 1e-15) continue;
      for (let c = 0; c < cols; c++) r[rr * cols + c] -= factor * r[row * cols + c];
    }
    pivotCol.push(col);
    row++;
  }
  const rank = pivotCol.length;
  const inactiveParams: number[] = [];
  for (let j = 0; j < cols; j++) {
    let maxCol = 0;
    for (let i = 0; i < rows; i++) maxCol = Math.max(maxCol, Math.abs(a[i * cols + j]));
    if (maxCol <= tol) inactiveParams.push(j);
  }
  const nullDirections: NullDirection[] = [];
  for (let f = 0; f < cols; f++) {
    if (pivotCol.includes(f)) continue;
    const v = new Array<number>(cols).fill(0);
    v[f] = 1;
    pivotCol.forEach((pc, pr) => {
      v[pc] = -r[pr * cols + f];
    });
    const dominant = v
      .map((weight, index) => ({ index, name: PARAM_NAMES[index], weight: Math.abs(weight) }))
      .sort((x, y) => y.weight - x.weight)
      .slice(0, 3)
      .filter(d => d.weight > 1e-6);
    nullDirections.push({ vector: v, dominant });
  }
  return { rows, cols, rank, nullDim: cols - rank, inactiveParams, nullDirections };
}

/** 对 y(θ) = a0 + a2c·cos2θ + a2s·sin2θ 做最小二乘拟合（仅使用有效点）。 */
export function fitHarmonic(anglesDeg: number[], y: number[], valid: boolean[]): { a0: number; a2c: number; a2s: number } {
  let s00 = 0, s01 = 0, s02 = 0, s11 = 0, s12 = 0, s22 = 0;
  let t0 = 0, t1 = 0, t2 = 0, count = 0;
  for (let i = 0; i < anglesDeg.length; i++) {
    if (!valid[i]) continue;
    const th = anglesDeg[i] * D2R;
    const c2 = Math.cos(2 * th);
    const s2 = Math.sin(2 * th);
    const yi = y[i];
    s00 += 1; s01 += c2; s02 += s2;
    s11 += c2 * c2; s12 += c2 * s2; s22 += s2 * s2;
    t0 += yi; t1 += c2 * yi; t2 += s2 * yi;
    count++;
  }
  if (count < 4) return { a0: NaN, a2c: NaN, a2s: NaN };
  // 3×3 正规方程高斯消元
  const m = [
    [s00, s01, s02, t0],
    [s01, s11, s12, t1],
    [s02, s12, s22, t2],
  ];
  for (let col = 0; col < 3; col++) {
    let pivot = col;
    for (let rr = col + 1; rr < 3; rr++) if (Math.abs(m[rr][col]) > Math.abs(m[pivot][col])) pivot = rr;
    [m[col], m[pivot]] = [m[pivot], m[col]];
    const pv = m[col][col];
    if (Math.abs(pv) < 1e-12) return { a0: NaN, a2c: NaN, a2s: NaN };
    for (let c = col; c < 4; c++) m[col][c] /= pv;
    for (let rr = 0; rr < 3; rr++) {
      if (rr === col) continue;
      const factor = m[rr][col];
      for (let c = col; c < 4; c++) m[rr][c] -= factor * m[col][c];
    }
  }
  return { a0: m[0][3], a2c: m[1][3], a2s: m[2][3] };
}

/** 对称矩阵 Jacobi 特征分解，返回按特征值升序的 values 与 vectors[r][k]（第 k 个特征向量的第 r 分量）。 */
export function jacobiEigen(a: number[][]): { values: number[]; vectors: number[][] } {
  const n = a.length;
  const x = a.map(row => row.slice());
  const v: number[][] = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)));
  for (let sweep = 0; sweep < 120; sweep++) {
    let off = 0;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) off += x[i][j] * x[i][j];
    if (off < 1e-20) break;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        if (Math.abs(x[i][j]) < 1e-18) continue;
        const tau = (x[j][j] - x[i][i]) / (2 * x[i][j]);
        const t = (tau >= 0 ? 1 : -1) / (Math.abs(tau) + Math.sqrt(1 + tau * tau));
        const c = 1 / Math.sqrt(1 + t * t);
        const s = t * c;
        for (let k = 0; k < n; k++) {
          const xki = x[k][i], xkj = x[k][j];
          x[k][i] = c * xki - s * xkj;
          x[k][j] = s * xki + c * xkj;
        }
        for (let k = 0; k < n; k++) {
          const xik = x[i][k], xjk = x[j][k];
          x[i][k] = c * xik - s * xjk;
          x[j][k] = s * xik + c * xjk;
        }
        for (let k = 0; k < n; k++) {
          const vki = v[k][i], vkj = v[k][j];
          v[k][i] = c * vki - s * vkj;
          v[k][j] = s * vki + c * vkj;
        }
      }
    }
  }
  const values = x.map((row, i) => row[i]);
  const order = values.map((_, i) => i).sort((a, b) => values[a] - values[b]);
  return { values: order.map(i => values[i]), vectors: order.map(k => v.map(row => row[k])) };
}

/** 4D 协方差的两个辛本征发射度（Williamson 辛特征值），按升序返回。 */
export function symplecticEmittances(sigma: number[][]): [number, number] {
  const eig = jacobiEigen(sigma);
  const sqrtVals = eig.values.map(v => Math.sqrt(Math.max(0, v)));
  // Σ^{1/2} = V diag(√λ) V^T
  const sqrtSigma: number[][] = Array.from({ length: 4 }, () => new Array<number>(4).fill(0));
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += eig.vectors[r][k] * sqrtVals[k] * eig.vectors[c][k];
      sqrtSigma[r][c] = sum;
    }
  }
  // J = [[0,I],[-I,0]]（坐标序 x,y,x',y'）
  const j = [
    [0, 0, 1, 0],
    [0, 0, 0, 1],
    [-1, 0, 0, 0],
    [0, -1, 0, 0],
  ];
  const mul = (a: number[][], b: number[][]): number[][] =>
    a.map(row => b[0].map((_, c) => row.reduce((s, aik, k) => s + aik * b[k][c], 0)));
  const aMat = mul(mul(sqrtSigma, j), sqrtSigma); // 实反对称
  const ata = mul(transpose(aMat), aMat); // A^T A 的特征值即辛特征值平方的成对拷贝
  const sv = jacobiEigen(ata).values.map(v => Math.sqrt(Math.max(0, v))).sort((a, b) => a - b);
  return [(sv[0] + sv[1]) / 2, (sv[2] + sv[3]) / 2];
}

function transpose(a: number[][]): number[][] {
  return a[0].map((_, c) => a.map(row => row[c]));
}

/** 由转角扫描的三组谐波拟合重构入口平面 z=0 的协方差与耦合方向。 */
export interface ScanReconstruction {
  pos: { a0: number; a2c: number; a2s: number };
  ang: { a0: number; a2c: number; a2s: number };
  cov: { a0: number; a2c: number; a2s: number };
  /** 位置耦合主轴方向角 [deg, 0..180) */
  directionDeg: number;
  /** 位置调制幅度 Amp = sqrt(a2c²+a2s²) [mm²] */
  amplitude: number;
  /** 归一化耦合强度 Amp/a0（近似 |ρ_xy|） */
  couplingStrength: number;
  eigenEmittance: [number, number];
  sigma0: number[][];
}

export function reconstructFromScan(
  posFit: { a0: number; a2c: number; a2s: number },
  angFit: { a0: number; a2c: number; a2s: number },
  covFit: { a0: number; a2c: number; a2s: number },
  z: number,
): ScanReconstruction | null {
  if ([posFit, angFit, covFit].some(f => !Number.isFinite(f.a0))) return null;
  // 截面 z 处的块（仅能恢复 Q 的对称部分）
  const pz: number[][] = [
    [posFit.a0 + posFit.a2c, posFit.a2s],
    [posFit.a2s, posFit.a0 - posFit.a2c],
  ];
  const sz: number[][] = [
    [angFit.a0 + angFit.a2c, angFit.a2s],
    [angFit.a2s, angFit.a0 - angFit.a2c],
  ];
  const qs: number[][] = [
    [covFit.a0 + covFit.a2c, covFit.a2s],
    [covFit.a2s, covFit.a0 - covFit.a2c],
  ];
  // 逆漂移回 z=0：Q0 = Qs − z·S；P0 = Pz − 2z·Qs + z²·S
  const p0: number[][] = [
    [pz[0][0] - 2 * z * qs[0][0] + z * z * sz[0][0], pz[0][1] - 2 * z * qs[0][1] + z * z * sz[0][1]],
    [pz[1][0] - 2 * z * qs[1][0] + z * z * sz[1][0], pz[1][1] - 2 * z * qs[1][1] + z * z * sz[1][1]],
  ];
  const q0: number[][] = [
    [qs[0][0] - z * sz[0][0], qs[0][1] - z * sz[0][1]],
    [qs[1][0] - z * sz[1][0], qs[1][1] - z * sz[1][1]],
  ];
  const sigma0: number[][] = [
    [p0[0][0], p0[0][1], q0[0][0], q0[0][1]],
    [p0[1][0], p0[1][1], q0[1][0], q0[1][1]],
    [q0[0][0], q0[1][0], sz[0][0], sz[0][1]],
    [q0[0][1], q0[1][1], sz[1][0], sz[1][1]],
  ];
  const amplitude = Math.hypot(posFit.a2c, posFit.a2s);
  let direction = 0.5 * Math.atan2(posFit.a2s, posFit.a2c) / D2R;
  direction = ((direction % 180) + 180) % 180;
  const eigen = symplecticEmittances(sigma0);
  return {
    pos: posFit, ang: angFit, cov: covFit,
    directionDeg: direction,
    amplitude,
    couplingStrength: posFit.a0 > 0 ? amplitude / posFit.a0 : NaN,
    eigenEmittance: eigen,
    sigma0,
  };
}
