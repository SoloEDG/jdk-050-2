// 束流测量记录：本地保存 / 读取 / 校验 / JSON 导入导出。
// 记录保存完整的标记截面配置与种子，复测时由同一确定性仿真重建全部穿越证据。

import { DEFAULT_CONFIG, type BeamConfig, type BeamRecord, type BeamRecordSummary } from '../model/beam';

const KEY = 'beam-phase-station-jdk-050:v1';
const MAX_RECORDS = 20;

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function between(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}
function integerBetween(value: unknown, min: number, max: number): value is number {
  return between(value, min, max) && Number.isInteger(value);
}
function short(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= max;
}

export function validateBeamConfig(raw: unknown): raw is BeamConfig {
  if (!object(raw)) return false;
  if (!['pair', 'plus', 'minus', 'free'].includes(String(raw.beam))) return false;
  if (!integerBetween(raw.n, 200, 8000)) return false;
  if (!integerBetween(raw.seed, 0, 999999999)) return false;
  if (!integerBetween(raw.passes, 1, 4)) return false;
  if (!between(raw.tune, 0, 3.1416)) return false;
  if (!['first', 'dedupe', 'pooled'].includes(String(raw.policy))) return false;
  if (typeof raw.excludeGrazing !== 'boolean') return false;
  if (!integerBetween(raw.bootstrapB, 0, 1000)) return false;
  if (!Array.isArray(raw.sections) || raw.sections.length !== 2) return false;
  const ids = ['S1', 'S2'];
  return raw.sections.every((s, i) => object(s) && s.id === ids[i] &&
    between(s.z, 0, 3) && between(s.thetaDeg, -180, 360) &&
    between(s.width, 0.6, 8) && between(s.edgeMargin, 0, 0.6));
}

export function validateBeamRecord(raw: unknown): raw is BeamRecord {
  if (!object(raw) || raw.version !== 1 || raw.kind !== 'beam-phase-station') return false;
  if (!short(raw.id, 100) || !short(raw.title, 80) || !short(raw.created, 80)) return false;
  if (!Number.isFinite(Date.parse(raw.created))) return false;
  if (!validateBeamConfig(raw.config)) return false;
  if (!object(raw.summary)) return false;
  const summary = raw.summary as Partial<BeamRecordSummary>;
  if (!object(summary.counts) || !between(summary.rank, 0, 10) || !between(summary.nullDim, 0, 10) ||
    typeof summary.separable !== 'boolean' || !Array.isArray(summary.eps)) return false;
  return summary.eps.every(e => object(e) && ['plus', 'minus', 'free'].includes(String(e.beam)) &&
    ['S1', 'S2'].includes(String(e.section)) &&
    between(e.eps, 0, 10) && between(e.lo, 0, 10) && between(e.hi, 0, 10) && integerBetween(e.n, 0, 100000));
}

export function makeBeamRecord(title: string, config: BeamConfig, summary: BeamRecordSummary): BeamRecord {
  return {
    version: 1,
    kind: 'beam-phase-station',
    id: typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `beam-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    title,
    created: new Date().toISOString(),
    config: structuredClone(config),
    summary: structuredClone(summary),
  };
}

export function readBeamRecords(): BeamRecord[] {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    if (!Array.isArray(data)) return [];
    return data.filter(validateBeamRecord).slice(0, MAX_RECORDS);
  } catch {
    return [];
  }
}

export function writeBeamRecords(records: BeamRecord[]): void {
  localStorage.setItem(KEY, JSON.stringify(records.slice(0, MAX_RECORDS)));
}

export function downloadBeamRecord(record: BeamRecord): void {
  const blob = new Blob([JSON.stringify(record, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `beam-station-${record.id.slice(0, 8)}.json`;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function importBeamRecord(file: File): Promise<BeamRecord> {
  if (file.size > 1024 * 1024) throw new Error('束流记录文件超过 1 MB');
  let record: unknown;
  try {
    record = JSON.parse(await file.text());
  } catch {
    throw new Error('无法读取束流记录（JSON 解析失败）');
  }
  if (!validateBeamRecord(record)) throw new Error('束流记录格式不受支持或标记截面参数越界');
  return record;
}

/** 旧记录/异常配置的安全回退：用默认标记补齐缺失字段 */
export function safeConfig(config: BeamConfig | undefined): BeamConfig {
  if (config && validateBeamConfig(config)) return structuredClone(config);
  return structuredClone(DEFAULT_CONFIG);
}
