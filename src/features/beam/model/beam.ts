// 束流相空间测量台 —— 领域模型与默认标记截面
// 单位约定：横向位置 x/y 为 mm，切向斜率 x'/y' 为 mrad，纵向位置 z 为 m。
// 漂移关系在该单位下为 x[mm] = x0[mm] + z[m] * x'[mrad]（1 mrad·m = 1 mm）。

export type BeamId = 'plus' | 'minus' | 'free';
/** pair = 同时绘制/分析一对交叉相关相反的对照束 */
export type BeamSelection = BeamId | 'pair';
/** first：仅首次穿越（推荐的独立样本）；dedupe：每个粒子取所有回穿中首个未截断记录；pooled：全部穿越事件混合 */
export type SamplePolicy = 'first' | 'dedupe' | 'pooled';
export type Quality = 'ok' | 'grazing' | 'truncated';
export type ClassKey = 'first-ok' | 'first-grazing' | 'first-truncated' | 'repeat-ok' | 'repeat-grazing' | 'repeat-truncated';

export interface SectionMark {
  id: 'S1' | 'S2';
  /** 截面沿束轴 z 的位置 [m]（可移动） */
  z: number;
  /** 测量轴在横向平面内的转角 [deg]，绕束轴旋转 */
  thetaDeg: number;
  /** 探测有效全宽 W [mm]，测量轴上 |u| ≤ W/2 为裁边内 */
  width: number;
  /** 擦边带宽 δ [mm]：W/2−δ ≤ |u| ≤ W/2 记为擦边 */
  edgeMargin: number;
}

export interface BeamConfig {
  beam: BeamSelection;
  /** 每束合成粒子数 */
  n: number;
  seed: number;
  /** 通过同一组标记截面的遍数（>1 产生重复回穿） */
  passes: number;
  /** 相邻遍之间返回弧的归一化相空间旋转相位 [rad] */
  tune: number;
  policy: SamplePolicy;
  /** 推断时是否剔除擦边样本 */
  excludeGrazing: boolean;
  /** 发射度区间 bootstrap 重采样次数 */
  bootstrapB: number;
  sections: [SectionMark, SectionMark];
}

export interface CrossingEvent {
  pid: number;
  pass: number;
  section: 'S1' | 'S2';
  z: number;
  thetaDeg: number;
  /** 旋转测量轴上的横向位置 u [mm]（仿真真值，截断事件也保留） */
  u: number;
  /** 旋转测量轴上的切向斜率 u' [mrad] */
  up: number;
  halfWidth: number;
  edgeMargin: number;
  quality: Quality;
  kind: 'first' | 'repeat';
  cls: ClassKey;
}

export interface BeamRecord {
  version: 1;
  kind: 'beam-phase-station';
  id: string;
  title: string;
  created: string;
  config: BeamConfig;
  summary: BeamRecordSummary;
}

export interface BeamRecordSummary {
  createdAt?: string;
  counts: { S1: number; S2: number };
  eps: Array<{ beam: BeamId; section: 'S1' | 'S2'; eps: number; lo: number; hi: number; n: number }>;
  rank: number;
  nullDim: number;
  separable: boolean;
}

/**
 * 对照束规格（合成真值）。
 * 两束由同一组正交本征模（腰处 α=0）分别旋转 +45° / −45° 得到，
 * 因此未旋转的 x、y 两个独立投影的边际宽度与斜率方差完全相同，
 * 仅横向交叉相关符号相反 —— 正是“独立投影漏掉耦合”的对照设计。
 */
export const CONTROL_SPEC = {
  /** 公共截面宽度标准差 σ_x = σ_y [mm] */
  widthSigma: Math.sqrt(1.0625),
  /** 公共各向斜率标准差 σ_x' = σ_y' [mrad] */
  slopeSigma: Math.sqrt(0.365),
  /** P 块非对角系数 Cov(x,y) = ±Cp [mm²] */
  positionCoupling: 0.76,
  /** S 块非对角系数 Cov(x',y') = ±Cs [mrad²] */
  slopeCoupling: 0.275,
  /** 位置横向相关系数 ρ_xy = ±Cp / w² */
  rhoPosition: 0.76 / 1.0625,
  /** 斜率横向相关系数 ρ_x'y' = ±Cs / s² */
  rhoSlope: 0.275 / 0.365,
  /** 旋转到耦合主轴后测得的两个本征投影发射度 [mm·mrad] */
  eigenEmittanceHigh: 1.35 * 0.8,
  eigenEmittanceLow: 0.55 * 0.3,
  /** θ=0/90 独立投影测得的公共发射度 w·s [mm·mrad] */
  isoProjectionEmittance: Math.sqrt(1.0625 * 0.365),
} as const;

export const BEAM_LABEL: Record<BeamId, string> = {
  plus: '对照束 P（ρ_xy = +）',
  minus: '对照束 N（ρ_xy = −）',
  free: '无耦合基准（ρ = 0）',
};

export const BEAM_COLOR: Record<BeamId, string> = {
  plus: '#2f7d63',
  minus: '#c05b86',
  free: '#7c8a82',
};

export const CLASS_META: Record<ClassKey, { label: string; color: string; kind: 'first' | 'repeat'; quality: Quality }> = {
  'first-ok': { label: '首次穿越 · 有效', color: '#2f7d63', kind: 'first', quality: 'ok' },
  'first-grazing': { label: '首次穿越 · 擦边', color: '#d99a3d', kind: 'first', quality: 'grazing' },
  'first-truncated': { label: '首次穿越 · 裁边截断', color: '#c05b86', kind: 'first', quality: 'truncated' },
  'repeat-ok': { label: '重复回穿 · 有效', color: '#5aa78d', kind: 'repeat', quality: 'ok' },
  'repeat-grazing': { label: '重复回穿 · 擦边', color: '#e3b86f', kind: 'repeat', quality: 'grazing' },
  'repeat-truncated': { label: '重复回穿 · 裁边截断', color: '#d98aae', kind: 'repeat', quality: 'truncated' },
};

export const CLASS_KEYS: ClassKey[] = [
  'first-ok', 'first-grazing', 'first-truncated',
  'repeat-ok', 'repeat-grazing', 'repeat-truncated',
];

export const DEFAULT_SECTIONS: [SectionMark, SectionMark] = [
  { id: 'S1', z: 0.05, thetaDeg: 0, width: 3.2, edgeMargin: 0.1 },
  { id: 'S2', z: 1.0, thetaDeg: 90, width: 3.2, edgeMargin: 0.1 },
];

export const DEFAULT_CONFIG: BeamConfig = {
  beam: 'pair',
  n: 2600,
  seed: 20261202,
  passes: 2,
  tune: 0.7,
  policy: 'first',
  excludeGrazing: false,
  bootstrapB: 300,
  sections: structuredClone(DEFAULT_SECTIONS),
};

export interface MarkPreset {
  id: string;
  name: string;
  hint: string;
  angles: [number, number];
}

/** 标记截面方案：保存记录时完整保留 z/θ/W/δ，复测即按此标记重跑 */
export const MARK_PRESETS: MarkPreset[] = [
  { id: 'blind', name: '独立投影 0°/90°', hint: 'S1 测 x、S2 测 y；P/N 两束所有统计重合，耦合方向不可约束', angles: [0, 90] },
  { id: 'rotated', name: '转动截面 45°/135°', hint: '两截面转到耦合主轴；P/N 的发射度区间分开，相关方向被识别', angles: [45, 135] },
  { id: 'oblique', name: '斜置正交 30°/120°', hint: '任意转角复核：调制相位仍与对照束符号一致', angles: [30, 120] },
];

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function fmt(value: number | null | undefined, digits = 3): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return value.toFixed(digits);
}
