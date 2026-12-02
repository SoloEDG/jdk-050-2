import { useMemo } from 'react';
import type { BeamId } from '../model/beam';
import { BEAM_COLOR } from '../model/beam';
import type { ScanResult } from '../lib/analyze';
import { linePath, makeScale, niceTicks } from './chartUtils';

export type ScanMetric = 'varU' | 'varUp' | 'eps';

interface ScanSeries {
  beam: BeamId;
  scan: ScanResult;
}

interface Props {
  series: ScanSeries[];
  metric: ScanMetric;
  showTruth: boolean;
  /** 两个标记截面的转角（用于竖线标注） */
  markAngles: [number, number];
  /** 当前扫描对应的截面序号（高亮其标记线） */
  activeSi: 0 | 1;
}

const W = 780;
const H = 404;
const M = { l: 56, r: 18, t: 18, b: 44 };
const PW = W - M.l - M.r;
const PH = H - M.t - M.b;

const METRIC_META: Record<ScanMetric, { label: string; unit: string }> = {
  varU: { label: '旋转轴位置方差', unit: 'mm²' },
  varUp: { label: '旋转轴斜率方差', unit: 'mrad²' },
  eps: { label: '旋转投影发射度 ε_u', unit: 'mm·mrad' },
};

function measuredValues(scan: ScanResult, metric: ScanMetric): Array<number | null> {
  if (metric === 'varU') return scan.measuredVarU.map(v => (Number.isFinite(v) ? v : null));
  if (metric === 'varUp') return scan.measuredVarUp.map(v => (Number.isFinite(v) ? v : null));
  return scan.measuredVarU.map((vu, i) => {
    const vup = scan.measuredVarUp[i];
    const cov = scan.measuredCov[i];
    if (![vu, vup, cov].every(Number.isFinite)) return null;
    return Math.sqrt(Math.max(0, vu * vup - cov * cov));
  });
}

function truthValues(scan: ScanResult, metric: ScanMetric): number[] {
  if (metric === 'varU') return scan.truthVarU;
  if (metric === 'varUp') return scan.truthVarUp;
  return scan.truthEps;
}

export function ScanChart({ series, metric, showTruth, markAngles, activeSi }: Props) {
  const { yMin, yMax } = useMemo(() => {
    let lo = Infinity;
    let hi = -Infinity;
    for (const { scan } of series) {
      for (const v of measuredValues(scan, metric)) if (v !== null) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
      for (const v of truthValues(scan, metric)) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    }
    if (!Number.isFinite(lo)) { lo = 0; hi = 1; }
    const pad = (hi - lo) * 0.12 || hi * 0.1 || 0.1;
    return { yMin: Math.max(0, lo - pad), yMax: hi + pad };
  }, [series, metric]);

  const sx = makeScale(0, 180, M.l, M.l + PW);
  const sy = makeScale(yMin, yMax, M.t + PH, M.t);
  const yTicks = niceTicks(yMin, yMax, 5);
  const xTicks = [0, 30, 60, 90, 120, 150, 180];
  const meta = METRIC_META[metric];

  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`转角扫描 ${meta.label}曲线`}>
      <rect x={M.l} y={M.t} width={PW} height={PH} fill="#fbfdfa" stroke="#e2e9e3" />
      {/* 网格与 y 轴刻度 */}
      {yTicks.map(t => (
        <g key={`y${t}`}>
          <line x1={M.l} x2={M.l + PW} y1={sy(t)} y2={sy(t)} stroke="#e6ece7" strokeWidth={1} />
          <text x={M.l - 7} y={sy(t) + 3.5} textAnchor="end" fontSize={10} fill="#526b60" fontFamily='"IBM Plex Mono",monospace'>{t.toFixed(yMax < 3 ? 2 : 1)}</text>
        </g>
      ))}
      {xTicks.map(t => (
        <g key={`x${t}`}>
          <line x1={sx(t)} x2={sx(t)} y1={M.t} y2={M.t + PH} stroke="#eef2ef" strokeWidth={1} />
          <text x={sx(t)} y={M.t + PH + 17} textAnchor="middle" fontSize={10} fill="#526b60" fontFamily='"IBM Plex Mono",monospace'>{t}°</text>
        </g>
      ))}
      {/* 标记截面转角竖线 */}
      {markAngles.map((angle, i) => {
        const active = i === activeSi;
        const x = sx(Math.min(180, Math.max(0, angle)));
        const color = active ? '#214739' : '#8a5a3b';
        return (
          <g key={`mark${i}`}>
            <line x1={x} x2={x} y1={M.t} y2={M.t + PH} stroke={color} strokeWidth={active ? 1.8 : 1.2} strokeDasharray={active ? 'none' : '5 4'} opacity={active ? 0.85 : 0.65} />
            <text x={x + 4} y={M.t + 12} fontSize={10.5} fontWeight={700} fill={color} fontFamily='"IBM Plex Mono",monospace'>
              {i === 0 ? 'S1' : 'S2'}·{angle}°
            </text>
          </g>
        );
      })}
      {/* 真值虚线 + 实测实线 */}
      {series.map(({ beam, scan }) => {
        const color = BEAM_COLOR[beam];
        const meas = measuredValues(scan, metric);
        const truth = truthValues(scan, metric);
        return (
          <g key={beam}>
            {showTruth && (
              <path d={linePath(scan.anglesDeg, truth, sx, sy)} fill="none" stroke={color} strokeWidth={1.4} strokeDasharray="6 4" opacity={0.75} />
            )}
            <path d={linePath(scan.anglesDeg, meas, sx, sy)} fill="none" stroke={color} strokeWidth={2.4} strokeLinejoin="round" strokeLinecap="round" />
          </g>
        );
      })}
      {/* 轴标题 */}
      <text x={M.l + PW / 2} y={H - 8} textAnchor="middle" fontSize={11.5} fill="#3d574b">截面转角 θ（绕束轴旋转测量方向）</text>
      <text transform={`translate(15, ${M.t + PH / 2}) rotate(-90)`} textAnchor="middle" fontSize={11.5} fill="#3d574b">
        {meta.label} [{meta.unit}]
      </text>
    </svg>
  );
}
