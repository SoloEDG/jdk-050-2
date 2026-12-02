import { useRef, useState } from 'react';
import { BookOpen, Download, FolderUp, Play, Save, Trash2 } from 'lucide-react';
import { BEAM_LABEL, type BeamRecord } from '../model/beam';
import { downloadBeamRecord } from '../lib/records';

interface Props {
  records: BeamRecord[];
  status: string;
  onSave: (title: string) => void;
  onRetest: (record: BeamRecord) => void;
  onDelete: (id: string) => void;
  onImportFile: (file: File) => void;
}

function recordSubtitle(r: BeamRecord): string {
  const c = r.config;
  const beam = c.beam === 'pair' ? 'P/N 对照' : BEAM_LABEL[c.beam].split('（')[0];
  return `${beam} · S1 ${c.sections[0].thetaDeg}°/S2 ${c.sections[1].thetaDeg}° · N=${c.n} · ${c.passes} 遍 · 秩${r.summary.rank}/10 · ${r.summary.separable ? '耦合已分离' : '耦合未约束'}`;
}

export function BeamRecordsPanel({ records, status, onSave, onRetest, onDelete, onImportFile }: Props) {
  const [title, setTitle] = useState('');
  const picker = useRef<HTMLInputElement>(null);
  return (
    <section className="bps-card records-card" aria-label="束流测量记录">
      <div className="bps-card-head">
        <BookOpen size={16} />
        <h2>标记截面记录与复测</h2>
        <div className="bps-head-right">
          <button className="icon" type="button" aria-label="导入束流记录" title="导入记录 JSON" onClick={() => picker.current?.click()}><FolderUp size={16} /></button>
        </div>
      </div>
      <div className="bps-card-body">
        <input hidden type="file" accept=".json,application/json" ref={picker} onChange={e => {
          const file = e.target.files?.[0];
          if (file) onImportFile(file);
          e.target.value = '';
        }} />
        <form className="bps-record-form" onSubmit={e => { e.preventDefault(); onSave(title.trim()); setTitle(''); }}>
          <input aria-label="记录名称" placeholder="为当前标记截面方案命名，如：盲测 0/90" maxLength={80} value={title} onChange={e => setTitle(e.target.value)} />
          <button className="icon" type="submit" aria-label="保存记录" title="保存当前标记截面与口径"><Save size={15} /></button>
        </form>
        {records.length ? (
          <ul className="bps-record-list">
            {records.map(r => (
              <li key={r.id}>
                <button className="bps-record-entry" type="button" title="从该记录的标记截面复测（确定性重建）" onClick={() => onRetest(r)}>
                  <Play size={13} style={{ color: '#2c614d', flexShrink: 0 }} />
                  <span>{r.title}<small>{recordSubtitle(r)}</small></span>
                </button>
                <span className="bps-record-actions">
                  <button className="icon" type="button" aria-label={`下载 ${r.title}`} title="下载记录 JSON" onClick={() => downloadBeamRecord(r)}><Download size={14} /></button>
                  <button className="icon" type="button" aria-label={`删除 ${r.title}`} title="删除记录" onClick={() => onDelete(r.id)}><Trash2 size={14} /></button>
                </span>
              </li>
            ))}
          </ul>
        ) : <p className="bps-empty">暂无保存记录 —— 调整两处标记截面后命名保存，即可随时从标记复测。</p>}
        <p role="status" className="bps-status">{status}</p>
      </div>
    </section>
  );
}
