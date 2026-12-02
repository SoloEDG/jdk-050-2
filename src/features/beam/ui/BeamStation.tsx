import { useMemo, useState } from 'react';
import { Crosshair, ScanLine, Waves } from 'lucide-react';
import './beam.css';
import {
  CLASS_KEYS, CLASS_META, BEAM_COLOR, DEFAULT_CONFIG,
  type BeamConfig, type BeamId, type BeamRecord, type ClassKey,
} from '../model/beam';
import { buildStationEnsembles } from '../lib/simulate';
import {
  buildSummary, computeScanForSection, runStation, scanEigenInterval,
  SCAN_ANGLES_DEG, type ScanResult,
} from '../lib/analyze';
import { importBeamRecord, makeBeamRecord, readBeamRecords, writeBeamRecords } from '../lib/records';
import { BeamControls } from './BeamControls';
import { StationSchematic } from './StationSchematic';
import { ScanChart, type ScanMetric } from './ScanChart';
import { EvidencePlot } from './EvidencePlot';
import { EmittancePanel } from './EmittancePanel';
import { DirectionPanel } from './DirectionPanel';
import { BeamRecordsPanel } from './BeamRecordsPanel';

const SHORT_CLASS: Record<ClassKey, string> = {
  'first-ok': '首次 · 有效',
  'first-grazing': '首次 · 擦边',
  'first-truncated': '首次 · 截断',
  'repeat-ok': '重复 · 有效',
  'repeat-grazing': '重复 · 擦边',
  'repeat-truncated': '重复 · 截断',
};

const POLICY_HINT: Record<BeamConfig['policy'], string> = {
  first: '仅使用第 1 遍首次穿越的未截断事件（擦边开关生效）',
  dedupe: '每个粒子跨遍取首个未截断记录，重复回穿用于挽救被裁粒子',
  pooled: '全部遍次的未截断事件混合；同一粒子多次出现，区间为事件级、偏窄',
};

const BEAM_TAB: Array<{ id: BeamId; label: string }> = [
  { id: 'plus', label: 'P' },
  { id: 'minus', label: 'N' },
  { id: 'free', label: '0' },
];

const SCAN_COUNT = SCAN_ANGLES_DEG.length;

export function BeamStation() {
  const [config, setConfig] = useState<BeamConfig>(() => structuredClone(DEFAULT_CONFIG));
  const [activeSi, setActiveSi] = useState<0 | 1>(0);
  const [evidenceBeam, setEvidenceBeam] = useState<BeamId>('plus');
  const [showRepeats, setShowRepeats] = useState(false);
  const [metric, setMetric] = useState<ScanMetric>('eps');
  const [showTruth, setShowTruth] = useState(true);
  const [scanFull, setScanFull] = useState(false);
  const [records, setRecords] = useState<BeamRecord[]>(() => readBeamRecords());
  const [status, setStatus] = useState('');

  // 公共随机数配对的三束系综（仅随 N/种子重建）
  const ensembles = useMemo(() => buildStationEnsembles(config), [config.n, config.seed]);
  const result = useMemo(() => runStation(config, ensembles), [config, ensembles]);

  const availableBeams = (Object.keys(result.runs) as BeamId[]).filter(b => result.runs[b]);
  const evBeam: BeamId = result.runs[evidenceBeam] ? evidenceBeam : (availableBeams[0] ?? 'plus');
  const evRun = result.runs[evBeam]!;
  const activeMark = result.config.sections[activeSi];

  // 活动截面的扫描曲线：默认裁边实测口径；「全证据」用截断真值重投影
  const activeScans = useMemo(() => {
    const out: Partial<Record<BeamId, ScanResult>> = {};
    for (const b of availableBeams) {
      const run = result.runs[b]!;
      out[b] = scanFull
        ? computeScanForSection(run.sim.firstStates, result.config.n, activeSi, result.config.sections[activeSi], result.config, ensembles[b].sigma, true)
        : run.sections[activeSi].scan;
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result, activeSi, scanFull]);

  const scanCI = useMemo(
    () => scanEigenInterval(evRun, activeSi, result.config, 120, scanFull),
    [evRun, activeSi, result.config, scanFull],
  );

  function persist(next: BeamRecord[]) {
    setRecords(next);
    try { writeBeamRecords(next); } catch { setStatus('本地存储不可用，请用下载按钮导出记录文件。'); }
  }
  function saveRecord(title: string) {
    const name = title.trim() || `标记方案 ${new Date().toLocaleTimeString('zh-CN')}`;
    const record = makeBeamRecord(name, config, buildSummary(result));
    persist([record, ...records.filter(r => r.id !== record.id)].slice(0, 20));
    setStatus(`已保存「${name}」：完整记录两处标记截面的 z/θ/W/δ、样本策略与种子；在下方列表点击 ▶ 即可从标记复测。`);
  }
  function retest(record: BeamRecord) {
    setConfig(structuredClone(record.config));
    setStatus(`已从记录「${record.title}」的标记截面复测：种子 ${record.config.seed}、N=${record.config.n}、${record.config.passes} 遍 —— 穿越证据由同一确定性仿真重建。`);
  }
  async function importFile(file: File) {
    try {
      const record = await importBeamRecord(file);
      persist([record, ...records.filter(r => r.id !== record.id)].slice(0, 20));
      setConfig(structuredClone(record.config));
      setStatus(`已导入记录「${record.title}」并按其标记截面复测。`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : '记录导入失败');
    }
  }
  function deleteRecord(id: string) {
    persist(records.filter(r => r.id !== id));
    setStatus('记录已删除。');
  }

  const scanSeries = availableBeams
    .map(b => ({ beam: b, scan: activeScans[b] }))
    .filter((s): s is { beam: BeamId; scan: ScanResult } => Boolean(s.scan));
  const evidenceCounts = evRun.sections[activeSi].counts;
  const policyUsedN = evRun.sections[activeSi].usedN;

  return (
    <div className="bps">
      <div className="bps-grid">
        <BeamControls config={config} onChange={setConfig} activeSi={activeSi} onSelectSection={setActiveSi} />

        <main className="bps-col bps-stage">
          <section className="bps-card" aria-label="测量台布局">
            <div className="bps-card-head">
              <ScanLine size={16} />
              <h2>测量台布局 · 两处可移动标记截面</h2>
              <div className="bps-head-right">
                <span className="badge mono">{config.beam === 'pair' ? 'P/N 配对对照' : config.beam}</span>
              </div>
            </div>
            <div className="bps-card-body tight">
              <StationSchematic sections={config.sections} activeSi={activeSi} passes={config.passes} onSelect={setActiveSi} />
            </div>
          </section>

          <section className="bps-card" aria-label="转角扫描">
            <div className="bps-card-head" style={{ flexWrap: 'wrap', rowGap: 6 }}>
              <Waves size={16} />
              <h2>转动截面后的耦合调制</h2>
              <div className="bps-head-right bps-chart-tools">
                <div className="bps-mini-seg" role="group" aria-label="扫描纵轴指标">
                  <button type="button" aria-pressed={metric === 'eps'} onClick={() => setMetric('eps')}>ε_u</button>
                  <button type="button" aria-pressed={metric === 'varU'} onClick={() => setMetric('varU')}>σ_u²</button>
                  <button type="button" aria-pressed={metric === 'varUp'} onClick={() => setMetric('varUp')}>σ_u′²</button>
                </div>
                <label className="bps-toggle-line"><input type="checkbox" checked={showTruth} onChange={e => setShowTruth(e.target.checked)} />解析真值</label>
                <label className="bps-toggle-line" title="忽略探测裁边，用台账中截断样本的真值重投影">
                  <input type="checkbox" checked={scanFull} onChange={e => setScanFull(e.target.checked)} />全证据扫描
                </label>
              </div>
            </div>
            <div className="bps-card-body">
              <div className="bps-legend">
                {availableBeams.map(b => (
                  <span key={b}><i className="bps-swatch" style={{ background: BEAM_COLOR[b] }} />{b === 'plus' ? '对照束 P（+ρ）' : b === 'minus' ? '对照束 N（−ρ）' : '无耦合基准'}</span>
                ))}
                <span><i className="bps-swatch" style={{ background: '#334' }} />实线=扫描实测{scanFull ? '（全证据）' : '（裁边口径）'}</span>
                <span><i className="bps-swatch dash" style={{ color: '#667' }} />虚线=合成协方差真值</span>
              </div>
              <div className="bps-chart-wrap">
                <ScanChart series={scanSeries} metric={metric} showTruth={showTruth}
                  markAngles={[config.sections[0].thetaDeg, config.sections[1].thetaDeg]} activeSi={activeSi} />
              </div>
              <p className="bps-chart-caption">
                扫描在 {SCAN_COUNT} 个转角上重投影首次穿越粒子；竖线为当前两处标记截面的转角，聚焦 {activeMark.id}（θ={activeMark.thetaDeg}°）。
                {scanFull
                  ? '「全证据扫描」保留被裁边删除粒子的仿真真值，用于核对理想旋转观测与重构上限。'
                  : '实测曲线按当前 W/δ 口径逐角度裁边与擦边筛选；曲线与真值虚线的偏离即探测裁边造成的失真。'}
              </p>
            </div>
          </section>

          <section className="bps-card" aria-label="穿越证据">
            <div className="bps-card-head" style={{ flexWrap: 'wrap', rowGap: 6 }}>
              <Crosshair size={16} />
              <h2>使用的穿越证据 · {activeMark.id}</h2>
              <div className="bps-head-right bps-evidence-head">
                <div className="bps-section-tabs" role="group" aria-label="选择证据截面">
                  <button type="button" aria-pressed={activeSi === 0} onClick={() => setActiveSi(0)}>S1</button>
                  <button type="button" aria-pressed={activeSi === 1} onClick={() => setActiveSi(1)}>S2</button>
                </div>
                {availableBeams.length > 1 && (
                  <div className="bps-mini-seg" role="group" aria-label="证据束">
                    {BEAM_TAB.filter(t => availableBeams.includes(t.id)).map(t => (
                      <button key={t.id} type="button" aria-pressed={evBeam === t.id} onClick={() => setEvidenceBeam(t.id)}>{t.label}</button>
                    ))}
                  </div>
                )}
                <label className="bps-toggle-line"><input type="checkbox" checked={showRepeats} onChange={e => setShowRepeats(e.target.checked)} />含重复回穿</label>
              </div>
            </div>
            <div className="bps-card-body">
              <EvidencePlot events={evRun.sim.events} mark={activeMark} showRepeats={showRepeats} />
              <div className="bps-counts">
                {CLASS_KEYS.map(k => (
                  <div className="bps-count-cell" key={k}>
                    <div className="n" style={{ color: CLASS_META[k].color }}>{evidenceCounts[k]}</div>
                    <div className="t"><i className="dot" style={{ background: CLASS_META[k].color }} />{SHORT_CLASS[k]}</div>
                  </div>
                ))}
              </div>
              <p className="bps-policy-note">
                推断策略「{config.policy === 'first' ? '首次穿越' : config.policy === 'dedupe' ? '粒子去重' : '全部混合'}」下，
                {activeMark.id} 实际进入矩估计的样本 n=<b className="mono">{policyUsedN}</b>；{POLICY_HINT[config.policy]}。
                散点中 × 为裁边截断事件（位于 ±W/2 之外，探测器删除但台账保留），金色带为擦边区间 δ。
              </p>
            </div>
          </section>
        </main>

        <aside className="bps-col bps-analysis">
          <EmittancePanel result={result} />
          <DirectionPanel result={result} si={activeSi} activeScans={activeScans} evidenceBeam={evBeam} scanCI={scanCI} />
          <BeamRecordsPanel records={records} status={status} onSave={saveRecord} onRetest={retest}
            onDelete={deleteRecord} onImportFile={importFile} />
        </aside>
      </div>

      <footer className="bps-footer">
        <span>BEAM PHASE-SPACE STATION / JDK-050 · 耦合相空间与发射度测量台</span>
        <span>单位 mm · mrad · m · 确定性合成种子 {config.seed} · 区间 bootstrap B={config.bootstrapB}</span>
      </footer>
    </div>
  );
}
