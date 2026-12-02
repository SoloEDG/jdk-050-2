import { useMemo } from 'react';
import { AlertTriangle, CheckCircle2, Compass as CompassIcon, Lock } from 'lucide-react';
import { CONTROL_SPEC, BEAM_COLOR, BEAM_LABEL, fmt, type BeamId } from '../model/beam';
import { SCAN_ANGLES_DEG, type ScanResult, type StationResult } from '../lib/analyze';
import { designMatrix, rankAndNull } from '../lib/physics';
import { CouplingCompass } from './CouplingCompass';
import type { scanEigenInterval } from '../lib/analyze';

type ScanCI = ReturnType<typeof scanEigenInterval>;

interface Props {
  result: StationResult;
  si: 0 | 1;
  activeScans: Partial<Record<BeamId, ScanResult>>;
  evidenceBeam: BeamId;
  scanCI: ScanCI;
}

const SHORT: Record<BeamId, string> = { plus: 'P (+)', minus: 'N (−)', free: '0' };

export function DirectionPanel({ result, si, activeScans, evidenceBeam, scanCI }: Props) {
  const mark = result.config.sections[si];
  const separated = result.pairDiff > 0.02;
  const beamIds = (Object.keys(result.runs) as BeamId[]).filter(b => result.runs[b]);

  const scanRank = useMemo(() => {
    const obs = SCAN_ANGLES_DEG.map(a => ({ z: mark.z, thetaDeg: a }));
    return rankAndNull(designMatrix(obs), obs.length * 3);
  }, [mark.z]);

  const arrows = beamIds.map(beam => {
    const fit = activeScans[beam]?.fit;
    return { beam, directionDeg: fit?.directionDeg ?? NaN, strength: Number.isFinite(fit?.couplingStrength) ? fit!.couplingStrength : 0 };
  });

  const scanNullText = scanRank.nullDirections
    .map(d => d.dominant.slice(0, 2).map(x => x.name.split('：')[0]).join(' ↔ '))
    .filter(Boolean)
    .slice(0, 2);

  return (
    <section className="bps-card" aria-label="相关方向与可约束性">
      <div className="bps-card-head">
        <CompassIcon size={16} />
        <h2>无法约束的相关方向</h2>
      </div>
      <div className="bps-card-body">
        <div className={separated ? 'bps-warn ok' : 'bps-warn warn'} style={{ marginTop: 0 }}>
          {separated ? <CheckCircle2 size={15} /> : <AlertTriangle size={15} />}
          <div>
            {separated ? (
              <>当前两处标记已区分对照束：P/N 在标记矩上的最大相对差异为 <b>{(result.pairDiff * 100).toFixed(1)}%</b>，转动后的观测识别出横向交叉相关。</>
            ) : (
              <>当前为两个独立（正交）投影标记：P/N 的全部标记矩相对差异仅 <b>{result.pairDiff.toExponential(1)}</b>，两束在该配置下观测等价 —— 耦合的符号与方向<b>无法约束</b>，必须转动截面。</>
            )}
          </div>
        </div>

        <div className="bps-rank-row" style={{ marginTop: 12 }}>
          <span className="bps-rank-num">{result.rank.rank}<span style={{ fontSize: 14, color: 'var(--soft)' }}>/10</span></span>
          <span className="bps-rank-meta">
            标记设计矩阵秩（2 截面 × 3 矩）<br />
            不可约束参数方向 <b style={{ color: '#93395f' }}>{result.rank.nullDim}</b> 个
          </span>
        </div>

        {result.rank.inactiveParams.length > 0 && (
          <div className="bps-chips">
            {result.rank.inactiveParams.map(i => (
              <span className="bps-chip" key={i} title="该参数在当前标记的观测行中系数全为 0">
                {['Pxx', 'Pxy', 'Pyy', 'Sxx', 'Sxy', 'Syy', 'Qxx', 'Qxy', 'Qyx', 'Qyy'][i]} 未观测
              </span>
            ))}
          </div>
        )}
        <ul className="bps-null-list">
          {result.rank.nullDirections.slice(0, 4).map((d, i) => (
            <li key={i}>
              <Lock size={11} style={{ display: 'inline', marginRight: 4, verticalAlign: -1 }} />
              零空间组合：<b>{d.dominant.map(x => `${x.name.split('：')[0]}(${x.weight.toFixed(1)})`).join(' ≈ ')}</b>
            </li>
          ))}
        </ul>

        <div className="bps-rank-row" style={{ marginTop: 12 }}>
          <span className="bps-rank-num" style={{ fontSize: 19 }}>{scanRank.rank}<span style={{ fontSize: 12, color: 'var(--soft)' }}>/10</span></span>
          <span className="bps-rank-meta">
            转角扫描（{SCAN_ANGLES_DEG.length} 个角度）设计秩<br />
            残余不可约束：{scanNullText.join('；') || '无'}
          </span>
        </div>
        <p className="bps-note" style={{ marginTop: 4 }}>
          同轴 (u,u′) 投影只恢复 Q 块的对称部分；<b>Qxy−Qyx</b>（位置–斜率交叉块的反对称/螺线状耦合）是单轴旋转扫描的固有零方向，需正交第二轴或螺线管配置才能约束。
        </p>

        <div className="bps-compass-box">
          <CouplingCompass arrows={arrows} markAngles={[result.config.sections[0].thetaDeg, result.config.sections[1].thetaDeg]} activeSi={si} />
          <div className="bps-legend" style={{ justifyContent: 'center' }}>
            {beamIds.map(b => (
              <span key={b}><i className="bps-swatch" style={{ background: BEAM_COLOR[b] }} />{BEAM_LABEL[b].split('（')[0]}</span>
            ))}
            <span><i className="bps-swatch dash" style={{ color: '#c98a2b' }} />合成主轴</span>
          </div>
        </div>

        <div style={{ overflowX: 'auto' }}>
          <table className="bps-recon-table">
            <thead>
              <tr><th>束</th><th>主轴 φ</th><th>|ρ̂|</th><th>重构 ε₁/ε₂</th><th>真值 ε₁/ε₂</th></tr>
            </thead>
            <tbody>
              {beamIds.map(beam => {
                const f = activeScans[beam]?.fit;
                const ci = beam === evidenceBeam && scanCI;
                return (
                  <tr key={beam}>
                    <td style={{ color: BEAM_COLOR[beam], fontWeight: 700 }}>{SHORT[beam]}</td>
                    <td>{f ? `${fmt(f.directionDeg, 1)}°` : '—'}</td>
                    <td>{f ? fmt(f.couplingStrength, 2) : '—'}</td>
                    <td title={ci ? `bootstrap 区间 ε₁[${fmt(ci.e1Lo)},${fmt(ci.e1Hi)}] ε₂[${fmt(ci.e2Lo)},${fmt(ci.e2Hi)}]（B=${ci.B}）` : undefined}>
                      {f ? `${fmt(f.eigenEmittance[0], 3)}/${fmt(f.eigenEmittance[1], 3)}` : '—'}
                    </td>
                    <td style={{ color: '#a8741f' }}>{fmt(CONTROL_SPEC.eigenEmittanceLow, 3)}/{fmt(CONTROL_SPEC.eigenEmittanceHigh, 3)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {scanCI && (
          <p className="bps-note">
            {BEAM_LABEL[evidenceBeam]} 扫描重构本征发射度 bootstrap（B={scanCI.B}）：
            ε_low [{fmt(scanCI.e1Lo, 3)}, {fmt(scanCI.e1Hi, 3)}]，
            ε_high [{fmt(scanCI.e2Lo, 3)}, {fmt(scanCI.e2Hi, 3)}]。
          </p>
        )}
      </div>
    </section>
  );
}
