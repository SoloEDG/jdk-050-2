import { AlertTriangle, CheckCircle2, Ruler } from 'lucide-react';
import type { BeamId } from '../model/beam';
import { BEAM_COLOR, BEAM_LABEL, fmt } from '../model/beam';
import type { StationResult } from '../lib/analyze';

const DOMAIN_MAX = 1.25;
const X0 = 10;
const X1 = 292;
const sx = (v: number) => X0 + (Math.min(DOMAIN_MAX, Math.max(0, v)) / DOMAIN_MAX) * (X1 - X0);

function BarRow({ beam, eps, lo, hi, truth, full }: { beam: BeamId; eps: number; lo: number; hi: number; truth: number; full: number | null }) {
  const color = BEAM_COLOR[beam];
  const y = 15;
  return (
    <svg className="bps-ibar-svg" viewBox="0 0 300 30" role="img" aria-label={`${BEAM_LABEL[beam]} 发射度区间`}>
      <line x1={X0} x2={X1} y1={y} y2={y} stroke="#dfe7e1" strokeWidth={5} strokeLinecap="round" />
      {/* 全证据估计（空心圈） */}
      {full !== null && Number.isFinite(full) && (
        <circle cx={sx(full)} cy={y} r={4.6} fill="#f9fbf8" stroke="#7c8a82" strokeWidth={1.4} />
      )}
      {/* 95% bootstrap 区间 */}
      <line x1={sx(lo)} x2={sx(hi)} y1={y} y2={y} stroke={color} strokeWidth={3.4} strokeLinecap="round" />
      <line x1={sx(lo)} x2={sx(lo)} y1={y - 6} y2={y + 6} stroke={color} strokeWidth={1.6} />
      <line x1={sx(hi)} x2={sx(hi)} y1={y - 6} y2={y + 6} stroke={color} strokeWidth={1.6} />
      <circle cx={sx(eps)} cy={y} r={4.4} fill={color} stroke="#fff" strokeWidth={1.4} />
      {/* 合成真值菱形 */}
      <path d={`M${sx(truth)},${y - 7.5} L${sx(truth) + 4.6},${y} L${sx(truth)},${y + 7.5} L${sx(truth) - 4.6},${y} Z`} fill="#c98a2b" stroke="#fff" strokeWidth={0.8} />
    </svg>
  );
}

export function EmittancePanel({ result }: { result: StationResult }) {
  const beamIds = (Object.keys(result.runs) as BeamId[]).filter(b => result.runs[b]);
  const biasNotes: string[] = [];
  let covered = 0;
  let total = 0;
  for (const beam of beamIds) {
    const run = result.runs[beam]!;
    for (const si of [0, 1] as const) {
      const s = run.sections[si];
      if (!s.ci) continue;
      total++;
      if (s.ci.lo <= s.truthEps && s.ci.hi >= s.truthEps) covered++;
      else if (s.ci.hi < s.truthEps * 0.92) {
        biasNotes.push(`${s.mark.id}/${beam === 'plus' ? 'P' : beam === 'minus' ? 'N' : '0'}：区间上界 ${fmt(s.ci.hi)} 低于真值 ${fmt(s.truthEps)}`);
      }
    }
  }

  return (
    <section className="bps-card" aria-label="发射度区间">
      <div className="bps-card-head">
        <Ruler size={16} />
        <h2>可解释的发射度区间</h2>
        <div className="bps-head-right"><span className="badge">95% bootstrap</span></div>
      </div>
      <div className="bps-card-body">
        <div className="bps-legend" style={{ marginBottom: 4 }}>
          <span><i className="bps-swatch" style={{ background: '#356851' }} />实测 ε̂ 与区间</span>
          <span><i style={{ width: 9, height: 9, background: '#c98a2b', transform: 'rotate(45deg)', display: 'inline-block' }} />合成真值</span>
          <span><i style={{ width: 9, height: 9, border: '1.4px solid #7c8a82', borderRadius: '50%', display: 'inline-block' }} />全证据估计</span>
        </div>

        {([0, 1] as const).map(si => {
          const mark = result.config.sections[si];
          return (
            <div key={mark.id} style={{ marginTop: 10 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: '#254c3c', display: 'flex', gap: 8, alignItems: 'baseline' }}>
                {mark.id} 标记截面
                <span className="mono" style={{ fontSize: 10.5, color: 'var(--soft)', fontWeight: 400 }}>
                  θ={mark.thetaDeg}° · z={mark.z.toFixed(2)}m · W={mark.width.toFixed(1)}mm
                </span>
              </div>
              {beamIds.map(beam => {
                const s = result.runs[beam]!.sections[si];
                if (!s.ci) return <p key={beam} className="bps-empty">{BEAM_LABEL[beam]}：有效样本不足</p>;
                return (
                  <div className="bps-ibar-row" key={beam}>
                    <div className="bps-ibar-label">
                      <span style={{ color: BEAM_COLOR[beam], fontWeight: 700 }}>{beam === 'plus' ? '对照 P (+ρ)' : beam === 'minus' ? '对照 N (−ρ)' : '无耦合 0'}</span>
                      <small>ε={fmt(s.ci.eps)} [{fmt(s.ci.lo)}, {fmt(s.ci.hi)}] · n={s.ci.n}</small>
                    </div>
                    <BarRow beam={beam} eps={s.ci.eps} lo={s.ci.lo} hi={s.ci.hi} truth={s.truthEps} full={s.fullEps} />
                  </div>
                );
              })}
            </div>
          );
        })}

        <div style={{ overflowX: 'auto' }}>
          <table className="bps-eps-table">
            <thead><tr><th>截面/束</th><th>实测 ε</th><th>区间</th><th>全证据</th><th>真值</th></tr></thead>
            <tbody>
              {([0, 1] as const).flatMap(si => beamIds.map(beam => {
                const s = result.runs[beam]!.sections[si];
                if (!s.ci) return null;
                return (
                  <tr key={`${si}-${beam}`}>
                    <td>{s.mark.id}·{beam === 'plus' ? 'P' : beam === 'minus' ? 'N' : '0'}</td>
                    <td>{fmt(s.ci.eps)}</td>
                    <td>{fmt(s.ci.lo)}–{fmt(s.ci.hi)}</td>
                    <td>{fmt(s.fullEps)}</td>
                    <td style={{ color: '#a8741f' }}>{fmt(s.truthEps)}</td>
                  </tr>
                );
              }))}
            </tbody>
          </table>
        </div>

        {biasNotes.length > 0 ? (
          <div className="bps-warn warn">
            <AlertTriangle size={15} />
            <div>
              <b>裁边偏置：</b>{biasNotes.join('；')}。大振幅粒子在探测边缘被删除，区间系统性偏低；
              台账保留了截断样本的真值，「全证据」列可复核，或加宽截面 W / 改用首次穿越策略。
            </div>
          </div>
        ) : (
          <div className="bps-warn ok">
            <CheckCircle2 size={15} />
            <div>当前口径下 {covered}/{total} 个标记区间覆盖合成真值；区间来自首次/所选策略的独立穿越样本 bootstrap（B={result.config.bootstrapB}）。</div>
          </div>
        )}
      </div>
    </section>
  );
}
