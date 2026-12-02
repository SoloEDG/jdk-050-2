// 粒子系综与两次标记截面的穿越仿真。
// 每次穿越生成一条带分类标签的事件；首次穿越的截面全状态另存，供任意转角扫描重投影。

import { CONTROL_SPEC, type BeamConfig, type BeamId, type ClassKey, type CrossingEvent, type Quality, type SectionMark } from '../model/beam';
import { cholesky4, mulberry32, gaussian, sampleGaussian4 } from './rng';
import { controlCovariance } from './physics';

export interface Ensemble {
  beam: BeamId;
  n: number;
  seed: number;
  /** 入口平面 z=0 的粒子状态，布局 n×4：[x,y,x',y'] */
  q: Float64Array;
  sigma: number[][];
}

export function buildEnsemble(beam: BeamId, n: number, seed: number): Ensemble {
  const sigma = controlCovariance(beam);
  return { beam, n, seed, sigma, q: sampleGaussian4(n, sigma, seed) };
}

/**
 * 对照站成套系综：三束（P/N/无耦合）使用同一组标准正态扰动，
 * 仅经各自协方差的 Cholesky 变换 —— 公共随机数对照，
 * 使 θ=0/90 独立投影上 P/N 的样本差异只剩蒙特卡洛二阶噪声（θ=0 的 x 投影甚至逐点相同）。
 */
export function buildStationEnsembles(config: BeamConfig): Record<BeamId, Ensemble> {
  const { n, seed } = config;
  const rand = mulberry32(seed);
  const common = new Float64Array(n * 4);
  for (let i = 0; i < n * 4; i++) common[i] = gaussian(rand);
  const beams: BeamId[] = ['plus', 'minus', 'free'];
  const out = {} as Record<BeamId, Ensemble>;
  for (const beam of beams) {
    const sigma = controlCovariance(beam);
    const l = cholesky4(sigma);
    const q = new Float64Array(n * 4);
    for (let i = 0; i < n; i++) {
      for (let r = 0; r < 4; r++) {
        let v = 0;
        for (let k = 0; k <= r; k++) v += l[r * 4 + k] * common[i * 4 + k];
        q[i * 4 + r] = v;
      }
    }
    out[beam] = { beam, n, seed, sigma, q };
  }
  return out;
}

/** 相邻遍之间的返回弧：在归一化相空间中对两个横向平面做同相位旋转（辛映射）。 */
function applyRecycle(q: Float64Array, n: number, tune: number): void {
  const c = Math.cos(tune);
  const s = Math.sin(tune);
  const wx = CONTROL_SPEC.widthSigma;
  const ws = CONTROL_SPEC.slopeSigma;
  for (let i = 0; i < n; i++) {
    const b = i * 4;
    const x = q[b];
    const y = q[b + 1];
    const xp = q[b + 2];
    const yp = q[b + 3];
    const xn = x / wx;
    const xpn = xp / ws;
    q[b] = (c * xn - s * xpn) * wx;
    q[b + 2] = (s * xn + c * xpn) * ws;
    const yn = y / wx;
    const ypn = yp / ws;
    q[b + 1] = (c * yn - s * ypn) * wx;
    q[b + 3] = (s * yn + c * ypn) * ws;
  }
}

function classify(u: number, mark: SectionMark): Quality {
  const half = mark.width / 2;
  const edge = Math.max(0, half - mark.edgeMargin);
  const au = Math.abs(u);
  if (au > half) return 'truncated';
  if (au >= edge) return 'grazing';
  return 'ok';
}

export interface BeamSimulation {
  beam: BeamId;
  events: CrossingEvent[];
  /** 首次穿越时各截面的全状态，布局 2×n×4，截面顺序与 config.sections 一致 */
  firstStates: Float64Array;
}

export function simulateBeam(beam: BeamId, config: BeamConfig, ensemble: Ensemble): BeamSimulation {
  const n = config.n;
  // 每束使用独立的工作副本，避免多束/多次运行相互污染
  const q = new Float64Array(ensemble.q);
  const events: CrossingEvent[] = [];
  const firstStates = new Float64Array(2 * n * 4);
  const radians = config.sections.map(s => (s.thetaDeg * Math.PI) / 180);

  for (let pass = 1; pass <= config.passes; pass++) {
    for (let pid = 0; pid < n; pid++) {
      const b = pid * 4;
      const x0 = q[b];
      const y0 = q[b + 1];
      const xp0 = q[b + 2];
      const yp0 = q[b + 3];
      for (let si = 0; si < 2; si++) {
        const mark = config.sections[si];
        const th = radians[si];
        const c = Math.cos(th);
        const s = Math.sin(th);
        // 漂移到截面 z：x(z)=x0+z·x'（单位见 model 注释）
        const X = x0 + mark.z * xp0;
        const Y = y0 + mark.z * yp0;
        const Xp = xp0;
        const Yp = yp0;
        const u = c * X + s * Y;
        const up = c * Xp + s * Yp;
        const quality = classify(u, mark);
        const kind = pass === 1 ? 'first' : 'repeat';
        const cls = `${kind}-${quality}` as ClassKey;
        if (pass === 1) {
          const fb = si * n * 4 + pid * 4;
          firstStates[fb] = X;
          firstStates[fb + 1] = Y;
          firstStates[fb + 2] = Xp;
          firstStates[fb + 3] = Yp;
        }
        events.push({
          pid, pass, section: mark.id, z: mark.z, thetaDeg: mark.thetaDeg,
          u, up, halfWidth: mark.width / 2, edgeMargin: mark.edgeMargin,
          quality, kind, cls,
        });
      }
    }
    if (pass < config.passes) applyRecycle(q, n, config.tune);
  }
  return { beam, events, firstStates };
}

/** 统计六个穿越类别计数 */
export function emptyCounts(): Record<ClassKey, number> {
  return {
    'first-ok': 0, 'first-grazing': 0, 'first-truncated': 0,
    'repeat-ok': 0, 'repeat-grazing': 0, 'repeat-truncated': 0,
  };
}

export function countClasses(events: CrossingEvent[], sectionId: 'S1' | 'S2'): Record<ClassKey, number> {
  const counts = emptyCounts();
  for (const e of events) {
    if (e.section === sectionId) counts[e.cls]++;
  }
  return counts;
}
