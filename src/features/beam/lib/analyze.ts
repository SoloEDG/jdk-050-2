// 测量分析：按样本策略筛选穿越事件、估计 (u,u') 协方差与发射度 bootstrap 区间、
// 计算转角扫描曲线与谐波重构、汇总标记截面的可约束性。

import type { BeamConfig, BeamId, BeamRecordSummary, ClassKey, CrossingEvent, SectionMark } from '../model/beam';
import { D2R, designMatrix, fitHarmonic, projectMoments, rankAndNull, reconstructFromScan, type RankInfo, type ScanReconstruction } from './physics';
import { mulberry32 } from './rng';
import { countClasses, simulateBeam, type BeamSimulation, type Ensemble } from './simulate';

export const SCAN_ANGLES_DEG: number[] = Array.from({ length: 36 }, (_, k) => k * 5); // 0..175°，轴方向周期 180°

export interface MomentEstimate {
  n: number;
  meanU: number;
  meanUp: number;
  varU: number;
  varUp: number;
  cov: number;
  eps: number;
}

export interface Interval extends MomentEstimate {
  lo: number;
  hi: number;
  B: number;
}

export interface ScanResult {
  anglesDeg: number[];
  measuredVarU: number[];
  measuredVarUp: number[];
  measuredCov: number[];
  measuredN: number[];
  valid: boolean[];
  truthVarU: number[];
  truthVarUp: number[];
  truthCov: number[];
  truthEps: number[];
  fit: ScanReconstruction | null;
}

export interface SectionResult {
  mark: SectionMark;
  counts: Record<ClassKey, number>;
  usedN: number;
  moments: MomentEstimate | null;
  ci: Interval | null;
  /** 合成协方差在该标记 (z,θ) 的解析投影发射度（无裁边真值） */
  truthEps: number;
  /** 全部首次穿越粒子（含被截断，用仿真真值）的经验发射度 */
  fullEps: number | null;
  /** 朴素探测器读数：首次穿越且未被裁边删除（擦边保留）的发射度 */
  naiveClippedEps: number | null;
  scan: ScanResult;
}

export interface BeamRun {
  beam: BeamId;
  sim: BeamSimulation;
  sections: [SectionResult, SectionResult];
}

export interface StationResult {
  config: BeamConfig;
  runs: Partial<Record<BeamId, BeamRun>>;
  rank: RankInfo;
  observations: Array<{ z: number; thetaDeg: number }>;
  /** 对照束 P/N 在当前标记下六个预测矩的最大相对差异 */
  pairDiff: number;
  pairPredicted: { plus: number[]; minus: number[] } | null;
}

const BEAM_SEED_CODE: Record<BeamId, number> = { plus: 11, minus: 23, free: 37 };

function quantileSorted(sorted: Float64Array | number[], q: number): number {
  const n = sorted.length;
  const pos = (n - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  return sorted[lo] * (hi - pos) + sorted[hi] * (pos - lo);
}

export function momentsOf(u: ArrayLike<number>, up: ArrayLike<number>): MomentEstimate | null {
  const n = u.length;
  if (n < 3) return null;
  let su = 0, sup = 0;
  for (let i = 0; i < n; i++) { su += u[i]; sup += up[i]; }
  const mu = su / n;
  const mup = sup / n;
  let vu = 0, vup = 0, cv = 0;
  for (let i = 0; i < n; i++) {
    const du = u[i] - mu;
    const dup = up[i] - mup;
    vu += du * du;
    vup += dup * dup;
    cv += du * dup;
  }
  vu /= n - 1;
  vup /= n - 1;
  cv /= n - 1;
  return { n, meanU: mu, meanUp: mup, varU: vu, varUp: vup, cov: cv, eps: Math.sqrt(Math.max(0, vu * vup - cv * cv)) };
}

function bootstrapInterval(u: Float64Array, up: Float64Array, B: number, seed: number): Interval | null {
  const point = momentsOf(u, up);
  if (!point || u.length < 8 || B < 20) return point ? { ...point, lo: point.eps, hi: point.eps, B: 0 } : null;
  const rand = mulberry32(seed);
  const vals = new Array<number>(B);
  const n = u.length;
  for (let b = 0; b < B; b++) {
    let su = 0, sup = 0, suu = 0, supp = 0, supu = 0;
    for (let k = 0; k < n; k++) {
      const idx = (rand() * n) | 0;
      const a = u[idx];
      const c = up[idx];
      su += a; sup += c; suu += a * a; supp += c * c; supu += a * c;
    }
    const mu = su / n;
    const mup = sup / n;
    const vu = (suu - su * mu) / (n - 1);
    const vup = (supp - sup * mup) / (n - 1);
    const cv = (supu - su * mup) / (n - 1);
    vals[b] = Math.sqrt(Math.max(0, vu * vup - cv * cv));
  }
  vals.sort((a, b) => a - b);
  return { ...point, lo: quantileSorted(vals, 0.025), hi: quantileSorted(vals, 0.975), B };
}

/** 按样本策略从事件台账中取出用于推断的 (u,u') 样本。 */
export function usedPairs(events: CrossingEvent[], si: number, cfg: BeamConfig): { u: Float64Array; up: Float64Array; n: number } {
  const sectionId = cfg.sections[si].id;
  let picked: CrossingEvent[] = [];
  if (cfg.policy === 'dedupe') {
    // 事件按 pass→pid→section 生成，首次遇到即最早遍；取每个粒子首个未截断（并满足擦边开关）记录
    const first = new Map<number, CrossingEvent>();
    for (const e of events) {
      if (e.section !== sectionId || e.quality === 'truncated') continue;
      if (cfg.excludeGrazing && e.quality === 'grazing') continue;
      if (!first.has(e.pid)) first.set(e.pid, e);
    }
    picked = [...first.values()];
  } else {
    picked = events.filter(e => {
      if (e.section !== sectionId) return false;
      if (cfg.policy === 'first' && e.kind !== 'first') return false;
      if (e.quality === 'truncated') return false;
      if (cfg.excludeGrazing && e.quality === 'grazing') return false;
      return true; // pooled：所有未截断穿越事件
    });
  }
  const u = new Float64Array(picked.length);
  const up = new Float64Array(picked.length);
  picked.forEach((e, i) => { u[i] = e.u; up[i] = e.up; });
  return { u, up, n: picked.length };
}

function eventPairs(events: CrossingEvent[], predicate: (e: CrossingEvent) => boolean): { u: Float64Array; up: Float64Array } {
  const picked = events.filter(predicate);
  const u = new Float64Array(picked.length);
  const up = new Float64Array(picked.length);
  picked.forEach((e, i) => { u[i] = e.u; up[i] = e.up; });
  return { u, up };
}

interface ScanAccum {
  varU: number[];
  varUp: number[];
  cov: number[];
  n: number[];
  valid: boolean[];
  posFit: ReturnType<typeof fitHarmonic>;
  angFit: ReturnType<typeof fitHarmonic>;
  covFit: ReturnType<typeof fitHarmonic>;
}

/** 转角扫描累加：对每个角度按该角度的探测口径做裁边/擦边筛选。rand 存在时做粒子级 bootstrap 重采样。
 *  fullEvidence=true 时保留全部粒子（用台账中截断事件的仿真真值重投影），用于对照理想旋转观测。 */
function accumulateScan(
  firstStates: Float64Array,
  n: number,
  si: number,
  mark: SectionMark,
  excludeGrazing: boolean,
  rand?: () => number,
  fullEvidence = false,
): ScanAccum {
  const M = SCAN_ANGLES_DEG.length;
  const su = new Float64Array(M), sup = new Float64Array(M);
  const suu = new Float64Array(M), supp = new Float64Array(M), supu = new Float64Array(M);
  const cnt = new Int32Array(M);
  const half = mark.width / 2;
  const edge = Math.max(0, half - mark.edgeMargin);
  const trig = SCAN_ANGLES_DEG.map(a => {
    const th = a * D2R;
    return { c: Math.cos(th), s: Math.sin(th) };
  });
  for (let i = 0; i < n; i++) {
    const pi = rand ? Math.min(n - 1, (rand() * n) | 0) : i;
    const fb = si * n * 4 + pi * 4;
    const X = firstStates[fb];
    const Y = firstStates[fb + 1];
    const Xp = firstStates[fb + 2];
    const Yp = firstStates[fb + 3];
    for (let j = 0; j < M; j++) {
      const { c, s } = trig[j];
      const u = c * X + s * Y;
      const up = c * Xp + s * Yp;
      if (!fullEvidence) {
        const au = Math.abs(u);
        if (au > half) continue;
        if (excludeGrazing && au >= edge) continue;
      }
      cnt[j]++;
      su[j] += u; sup[j] += up;
      suu[j] += u * u; supp[j] += up * up; supu[j] += u * up;
    }
  }
  const varU: number[] = new Array(M).fill(NaN);
  const varUp: number[] = new Array(M).fill(NaN);
  const cov: number[] = new Array(M).fill(NaN);
  const valid: boolean[] = new Array(M).fill(false);
  for (let j = 0; j < M; j++) {
    const m = cnt[j];
    if (m < 12) continue;
    const mu = su[j] / m;
    const mup = sup[j] / m;
    varU[j] = (suu[j] - m * mu * mu) / (m - 1);
    varUp[j] = (supp[j] - m * mup * mup) / (m - 1);
    cov[j] = (supu[j] - m * mu * mup) / (m - 1);
    valid[j] = Number.isFinite(varU[j]) && varU[j] > 0;
  }
  return {
    varU, varUp, cov, n: Array.from(cnt), valid,
    posFit: fitHarmonic(SCAN_ANGLES_DEG, varU, valid),
    angFit: fitHarmonic(SCAN_ANGLES_DEG, varUp, valid),
    covFit: fitHarmonic(SCAN_ANGLES_DEG, cov, valid),
  };
}

export function computeScanForSection(
  firstStates: Float64Array,
  n: number,
  si: number,
  mark: SectionMark,
  cfg: BeamConfig,
  sigma: number[][],
  fullEvidence = false,
): ScanResult {
  const acc = accumulateScan(firstStates, n, si, mark, cfg.excludeGrazing, undefined, fullEvidence);
  const truthVarU: number[] = [];
  const truthVarUp: number[] = [];
  const truthCov: number[] = [];
  const truthEps: number[] = [];
  for (const a of SCAN_ANGLES_DEG) {
    const t = projectMoments(sigma, mark.z, a);
    truthVarU.push(t.varU);
    truthVarUp.push(t.varUp);
    truthCov.push(t.cov);
    truthEps.push(t.eps);
  }
  return {
    anglesDeg: SCAN_ANGLES_DEG,
    measuredVarU: acc.varU,
    measuredVarUp: acc.varUp,
    measuredCov: acc.cov,
    measuredN: acc.n,
    valid: acc.valid,
    truthVarU, truthVarUp, truthCov, truthEps,
    fit: reconstructFromScan(acc.posFit, acc.angFit, acc.covFit, mark.z),
  };
}

/** 扫描重构本征发射度的粒子级 bootstrap 区间（按需在 UI 切换束/截面/口径时计算）。 */
export function scanEigenInterval(run: BeamRun, si: number, cfg: BeamConfig, B = 120, fullEvidence = false): {
  e1Point: number; e2Point: number; e1Lo: number; e1Hi: number; e2Lo: number; e2Hi: number; B: number;
} | null {
  const point = run.sections[si].scan.fit?.eigenEmittance;
  if (!point) return null;
  const rand = mulberry32(cfg.seed ^ 0x51ee7b ^ BEAM_SEED_CODE[run.beam] * 131 ^ si * 977 ^ B ^ (fullEvidence ? 0x9e37 : 0));
  const e1 = new Array<number>(B);
  const e2 = new Array<number>(B);
  let ok = 0;
  for (let b = 0; b < B; b++) {
    const acc = accumulateScan(run.sim.firstStates, cfg.n, si, cfg.sections[si], cfg.excludeGrazing, rand, fullEvidence);
    const recon = reconstructFromScan(acc.posFit, acc.angFit, acc.covFit, cfg.sections[si].z);
    if (recon && Number.isFinite(recon.eigenEmittance[0]) && Number.isFinite(recon.eigenEmittance[1])) {
      e1[ok] = recon.eigenEmittance[0];
      e2[ok] = recon.eigenEmittance[1];
      ok++;
    }
  }
  if (ok < 20) return null;
  const a1 = e1.slice(0, ok).sort((x, y) => x - y);
  const a2 = e2.slice(0, ok).sort((x, y) => x - y);
  return {
    e1Point: point[0], e2Point: point[1],
    e1Lo: quantileSorted(a1, 0.025), e1Hi: quantileSorted(a1, 0.975),
    e2Lo: quantileSorted(a2, 0.025), e2Hi: quantileSorted(a2, 0.975),
    B: ok,
  };
}

function predictMoments(sigma: number[][], observations: Array<{ z: number; thetaDeg: number }>): number[] {
  const out: number[] = [];
  for (const o of observations) {
    const m = projectMoments(sigma, o.z, o.thetaDeg);
    out.push(m.varU, m.varUp, m.cov);
  }
  return out;
}

function maxRelativeDiff(a: number[], b: number[]): number {
  let d = 0;
  for (let i = 0; i < a.length; i++) {
    const scale = Math.max(1e-9, Math.abs(a[i]), Math.abs(b[i]));
    d = Math.max(d, Math.abs(a[i] - b[i]) / scale);
  }
  return d;
}

export function runStation(cfg: BeamConfig, ensembles: Record<BeamId, Ensemble>): StationResult {
  const beamList: BeamId[] = cfg.beam === 'pair' ? ['plus', 'minus', 'free'] : [cfg.beam];
  const runs: StationResult['runs'] = {};
  const observations = cfg.sections.map(s => ({ z: s.z, thetaDeg: s.thetaDeg }));

  for (const beam of beamList) {
    const ensemble = ensembles[beam];
    const sim = simulateBeam(beam, cfg, ensemble);
    const sections = cfg.sections.map((mark, si): SectionResult => {
      const counts = countClasses(sim.events, mark.id);
      const used = usedPairs(sim.events, si, cfg);
      const moments = momentsOf(used.u, used.up);
      const ci = moments
        ? bootstrapInterval(used.u, used.up, cfg.bootstrapB, cfg.seed ^ (si + 1) * 7919 ^ cfg.bootstrapB)
        : null;

      // 全部首次穿越（含截断真值）的经验发射度
      const firstAll = eventPairs(sim.events, e => e.section === mark.id && e.kind === 'first');
      const fullMoments = momentsOf(firstAll.u, firstAll.up);
      // 朴素裁边读数：首次穿越 + 未被裁边删除（擦边保留）
      const naive = eventPairs(sim.events, e => e.section === mark.id && e.kind === 'first' && e.quality !== 'truncated');
      const naiveMoments = momentsOf(naive.u, naive.up);

      const scan = computeScanForSection(sim.firstStates, cfg.n, si, mark, cfg, ensemble.sigma, false);
      const truth = projectMoments(ensemble.sigma, mark.z, mark.thetaDeg);

      return {
        mark,
        counts,
        usedN: used.n,
        moments,
        ci,
        truthEps: truth.eps,
        fullEps: fullMoments ? fullMoments.eps : null,
        naiveClippedEps: naiveMoments ? naiveMoments.eps : null,
        scan,
      };
    }) as [SectionResult, SectionResult];
    runs[beam] = { beam, sim, sections };
  }

  const a = designMatrix(observations);
  const rank = rankAndNull(a, observations.length * 3);
  let pairPredicted: StationResult['pairPredicted'] = null;
  let pairDiff = 0;
  if (runs.plus && runs.minus) {
    const plus = predictMoments(ensembles.plus.sigma, observations);
    const minus = predictMoments(ensembles.minus.sigma, observations);
    pairPredicted = { plus, minus };
    pairDiff = maxRelativeDiff(plus, minus);
  }
  return { config: cfg, runs, rank, observations, pairDiff, pairPredicted };
}

export function buildSummary(result: StationResult): BeamRecordSummary {
  const eps: BeamRecordSummary['eps'] = [];
  const beamIds = (Object.keys(result.runs) as BeamId[]);
  for (const beam of beamIds) {
    const run = result.runs[beam];
    if (!run) continue;
    for (const si of [0, 1] as const) {
      const s = run.sections[si];
      if (s.ci) eps.push({ beam, section: s.mark.id, eps: s.ci.eps, lo: s.ci.lo, hi: s.ci.hi, n: s.ci.n });
    }
  }
  const primary = result.runs.plus ?? result.runs[beamIds[0]];
  const counts = { S1: 0, S2: 0 };
  if (primary) {
    counts.S1 = Object.values(primary.sections[0].counts).reduce((x, y) => x + y, 0);
    counts.S2 = Object.values(primary.sections[1].counts).reduce((x, y) => x + y, 0);
  }
  return { counts, eps, rank: result.rank.rank, nullDim: result.rank.nullDim, separable: result.pairDiff > 0.02 };
}
