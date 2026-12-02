import { Aperture, Crosshair, Shuffle, SlidersHorizontal } from 'lucide-react';
import {
  CONTROL_SPEC, MARK_PRESETS, type BeamConfig, type SamplePolicy, type SectionMark,
} from '../model/beam';
import { clamp } from '../model/beam';

interface Props {
  config: BeamConfig;
  onChange: (next: BeamConfig) => void;
  activeSi: 0 | 1;
  onSelectSection: (si: 0 | 1) => void;
}

const BEAM_OPTIONS: Array<{ id: BeamConfig['beam']; label: string; title: string }> = [
  { id: 'pair', label: 'P/N 对照', title: '同时运行交叉相关符号相反的一对合成束' },
  { id: 'plus', label: 'P (+ρ)', title: '横向交叉相关为正的对照束' },
  { id: 'minus', label: 'N (−ρ)', title: '横向交叉相关为负的对照束' },
  { id: 'free', label: '无耦合', title: 'ρ=0 的各向同性基准束' },
];

const POLICY_OPTIONS: Array<{ id: SamplePolicy; label: string; title: string }> = [
  { id: 'first', label: '首次穿越', title: '仅第 1 遍穿越样本（推荐的独立样本）' },
  { id: 'dedupe', label: '粒子去重', title: '每个粒子取所有回穿中首个未截断记录' },
  { id: 'pooled', label: '全部混合', title: '所有遍次事件朴素混合（重复样本不独立，有效 N 虚高）' },
];

const WIDTH_PRESETS = [
  { id: 'wide', label: '宽口径 6.5', width: 6.5 },
  { id: 'std', label: '标准 3.2', width: 3.2 },
  { id: 'narrow', label: '窄裁边 1.4', width: 1.4 },
];

function SectionEditor({ mark, si, active, onSelect, onChange }: {
  mark: SectionMark;
  si: 0 | 1;
  active: boolean;
  onSelect: () => void;
  onChange: (patch: Partial<SectionMark>) => void;
}) {
  return (
    <div className={`bps-mark${active ? ' active' : ''}`}>
      <div className="bps-mark-head">
        <button type="button" className={`bps-mark-badge${si === 1 ? ' s2' : ''}`} onClick={onSelect} title="在图中聚焦该截面">
          {mark.id}
        </button>
        <span className="bps-mark-title">可移动截面 {si + 1}</span>
        <span className="bps-mark-tag">{active ? '图表聚焦中' : '点击聚焦'}</span>
      </div>
      <label className="bps-field">
        <span>纵向位置 z <output>{mark.z.toFixed(2)} m</output></span>
        <input type="range" min={0} max={3} step={0.05} value={mark.z}
          onChange={e => onChange({ z: +e.target.value })} aria-label={`${mark.id} 纵向位置`} />
      </label>
      <label className="bps-field">
        <span>转动角 θ <output>{mark.thetaDeg.toFixed(0)}°</output></span>
        <input type="range" min={0} max={180} step={1} value={mark.thetaDeg}
          onChange={e => onChange({ thetaDeg: +e.target.value })} aria-label={`${mark.id} 转角`} />
      </label>
      <label className="bps-field">
        <span>探测全宽 W <output>{mark.width.toFixed(1)} mm</output></span>
        <input type="range" min={0.8} max={8} step={0.1} value={mark.width}
          onChange={e => onChange({ width: +e.target.value })} aria-label={`${mark.id} 探测宽度`} />
      </label>
      <label className="bps-field">
        <span>擦边带宽 δ <output>{mark.edgeMargin.toFixed(2)} mm</output></span>
        <input type="range" min={0} max={0.5} step={0.01} value={mark.edgeMargin}
          onChange={e => onChange({ edgeMargin: +e.target.value })} aria-label={`${mark.id} 擦边带宽`} />
      </label>
    </div>
  );
}

export function BeamControls({ config, onChange, activeSi, onSelectSection }: Props) {
  const patch = (p: Partial<BeamConfig>) => onChange({ ...config, ...p });
  const patchSection = (si: 0 | 1, p: Partial<SectionMark>) => {
    const sections = config.sections.map((s, i) => (i === si ? { ...s, ...p } : s)) as BeamConfig['sections'];
    patch({ sections });
  };
  const activeWidthPreset = WIDTH_PRESETS.find(w => config.sections.every(s => Math.abs(s.width - w.width) < 0.06))?.id;

  return (
    <div className="bps-col bps-controls">
      <section className="bps-card" aria-label="合成对照束">
        <div className="bps-card-head"><Aperture size={16} /><h2>合成束与对照设计</h2></div>
        <div className="bps-card-body">
          <div className="bps-seg" role="group" aria-label="选择合成束">
            {BEAM_OPTIONS.map(o => (
              <button key={o.id} type="button" title={o.title} aria-pressed={config.beam === o.id}
                onClick={() => patch({ beam: o.id })}>{o.label}</button>
            ))}
          </div>

          <label className="bps-field">
            <span>每束粒子数 N <output>{config.n}</output></span>
            <input type="range" min={400} max={6000} step={100} value={config.n}
              onChange={e => patch({ n: +e.target.value })} aria-label="每束粒子数" />
          </label>
          <div className="bps-row">
            <label htmlFor="bps-seed">随机种子</label>
            <input id="bps-seed" type="number" min={0} max={999999999} value={config.seed}
              onChange={e => patch({ seed: clamp(Math.round(Number(e.target.value) || 0), 0, 999999999) })} />
            <button className="icon" type="button" title="更换种子（对照束保持公共扰动配对）" aria-label="更换种子"
              onClick={() => patch({ seed: (config.seed * 193 + 673) % 1000000000 })}><Shuffle size={15} /></button>
          </div>
          <label className="bps-field">
            <span>穿越遍数（回穿） <output>{config.passes}</output></span>
            <input type="range" min={1} max={4} step={1} value={config.passes}
              onChange={e => patch({ passes: +e.target.value })} aria-label="穿越遍数" />
          </label>
          <label className="bps-field">
            <span>返回弧相位推进 <output>{config.tune.toFixed(2)} rad</output></span>
            <input type="range" min={0} max={2.5} step={0.05} value={config.tune}
              onChange={e => patch({ tune: +e.target.value })} aria-label="返回弧相位" />
          </label>

          <table className="bps-spec" aria-label="对照束规格">
            <thead><tr><th>公共规格</th><th className="pos">P (+ρ)</th><th className="neg">N (−ρ)</th></tr></thead>
            <tbody>
              <tr><td>σ_x = σ_y [mm]</td><td className="pos">{CONTROL_SPEC.widthSigma.toFixed(3)}</td><td className="neg">{CONTROL_SPEC.widthSigma.toFixed(3)}</td></tr>
              <tr><td>σ_x′ = σ_y′ [mrad]</td><td className="pos">{CONTROL_SPEC.slopeSigma.toFixed(3)}</td><td className="neg">{CONTROL_SPEC.slopeSigma.toFixed(3)}</td></tr>
              <tr><td>ρ_xy 横向位置相关</td><td className="pos">+{CONTROL_SPEC.rhoPosition.toFixed(3)}</td><td className="neg">−{CONTROL_SPEC.rhoPosition.toFixed(3)}</td></tr>
              <tr><td>ρ_x′y′ 斜率相关</td><td className="pos">+{CONTROL_SPEC.rhoSlope.toFixed(3)}</td><td className="neg">−{CONTROL_SPEC.rhoSlope.toFixed(3)}</td></tr>
              <tr><td>θ=0/90 投影 ε</td><td>{CONTROL_SPEC.isoProjectionEmittance.toFixed(3)}</td><td>{CONTROL_SPEC.isoProjectionEmittance.toFixed(3)}</td></tr>
              <tr><td>主轴本征 ε [低/高]</td><td>0.165 / 1.080</td><td>0.165 / 1.080</td></tr>
            </tbody>
          </table>
          <p className="bps-note">两束在未旋转的 x、y 独立投影上统计完全相同（P/N 的 S1 事件逐点一致）；耦合只存在于横向交叉项，转动截面后按 sin 2θ 调制显现。</p>
        </div>
      </section>

      <section className="bps-card" aria-label="标记截面设置">
        <div className="bps-card-head"><Crosshair size={16} /><h2>两处可移动标记截面</h2></div>
        <div className="bps-card-body">
          <div className="bps-preset-row" role="group" aria-label="标记转角方案">
            {MARK_PRESETS.map(p => (
              <button key={p.id} type="button" title={p.hint}
                aria-pressed={config.sections[0].thetaDeg === p.angles[0] && config.sections[1].thetaDeg === p.angles[1]}
                onClick={() => onChange({ ...config, sections: [
                  { ...config.sections[0], thetaDeg: p.angles[0] },
                  { ...config.sections[1], thetaDeg: p.angles[1] },
                ] })}>
                {p.name}
              </button>
            ))}
          </div>
          <div className="bps-preset-row" style={{ marginTop: 7 }} role="group" aria-label="探测宽度口径">
            {WIDTH_PRESETS.map(w => (
              <button key={w.id} type="button" aria-pressed={activeWidthPreset === w.id}
                onClick={() => onChange({ ...config, sections: config.sections.map(s => ({ ...s, width: w.width })) as BeamConfig['sections'] })}>
                {w.label}
              </button>
            ))}
          </div>
          <SectionEditor mark={config.sections[0]} si={0} active={activeSi === 0} onSelect={() => onSelectSection(0)} onChange={p => patchSection(0, p)} />
          <SectionEditor mark={config.sections[1]} si={1} active={activeSi === 1} onSelect={() => onSelectSection(1)} onChange={p => patchSection(1, p)} />
        </div>
      </section>

      <section className="bps-card" aria-label="样本策略">
        <div className="bps-card-head"><SlidersHorizontal size={16} /><h2>有效样本与质量口径</h2></div>
        <div className="bps-card-body">
          <div className="bps-seg three" role="group" aria-label="样本策略">
            {POLICY_OPTIONS.map(o => (
              <button key={o.id} type="button" title={o.title} aria-pressed={config.policy === o.id}
                onClick={() => patch({ policy: o.id })}>{o.label}</button>
            ))}
          </div>
          <label className="bps-check">
            <input type="checkbox" checked={config.excludeGrazing} onChange={e => patch({ excludeGrazing: e.target.checked })} />
            <span>推断时排除擦边样本（|u| 进入边缘 δ 带）；擦边事件仍保留在证据台账与计数中</span>
          </label>
          <div className="bps-row">
            <label htmlFor="bps-b">区间 bootstrap 次数</label>
            <select id="bps-b" value={config.bootstrapB} onChange={e => patch({ bootstrapB: +e.target.value })}>
              <option value={120}>120（快）</option>
              <option value={300}>300（标准）</option>
              <option value={600}>600（精细）</option>
            </select>
          </div>
          <p className="bps-note">裁边截断事件不进入矩估计（探测器已删除），但其仿真真值作为「截断证据」保留，用于偏置核对与全证据复算。</p>
        </div>
      </section>
    </div>
  );
}
