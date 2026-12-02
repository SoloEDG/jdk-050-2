import { useEffect, useRef } from 'react';
import { CLASS_META, type CrossingEvent, type SectionMark } from '../model/beam';
import { makeScale, niceTicks } from './chartUtils';

interface Props {
  events: CrossingEvent[];
  mark: SectionMark;
  showRepeats: boolean;
}

const CW = 960;
const CH = 520;
const M = { l: 58, r: 18, t: 16, b: 46 };
const PW = CW - M.l - M.r;
const PH = CH - M.t - M.b;

export function EvidencePlot({ events, mark, showRepeats }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, CW, CH);
    ctx.fillStyle = '#fbfdfa';
    ctx.fillRect(0, 0, CW, CH);

    const shown = events.filter(e => e.section === mark.id && (showRepeats || e.kind === 'first'));
    const half = mark.width / 2;
    const edge = Math.max(0, half - mark.edgeMargin);

    let uMax = half * 1.25;
    let upMin = Infinity;
    let upMax = -Infinity;
    for (const e of shown) {
      uMax = Math.max(uMax, Math.abs(e.u) * 1.04);
      upMin = Math.min(upMin, e.up);
      upMax = Math.max(upMax, e.up);
    }
    if (!Number.isFinite(upMin)) { upMin = -2; upMax = 2; }
    const upPad = (upMax - upMin) * 0.12 || 0.3;
    upMin -= upPad;
    upMax += upPad;

    const sx = makeScale(-uMax, uMax, M.l, M.l + PW);
    const sy = makeScale(upMin, upMax, M.t + PH, M.t);

    // 裁边删除区（|u|>W/2）与擦边带
    ctx.fillStyle = 'rgba(192,91,134,0.10)';
    ctx.fillRect(M.l, M.t, sx(-half) - M.l, PH);
    ctx.fillRect(sx(half), M.t, M.l + PW - sx(half), PH);
    ctx.fillStyle = 'rgba(217,154,61,0.13)';
    ctx.fillRect(sx(-half), M.t, sx(-edge) - sx(-half), PH);
    ctx.fillRect(sx(edge), M.t, sx(half) - sx(edge), PH);

    // 网格
    ctx.font = '10px "IBM Plex Mono", monospace';
    ctx.lineWidth = 1;
    for (const t of niceTicks(-uMax, uMax, 8)) {
      const x = sx(t);
      ctx.strokeStyle = '#e8eeea';
      ctx.beginPath(); ctx.moveTo(x, M.t); ctx.lineTo(x, M.t + PH); ctx.stroke();
      ctx.fillStyle = '#7a8f84';
      ctx.textAlign = 'center';
      ctx.fillText(t.toFixed(uMax < 3 ? 1 : 0), x, M.t + PH + 16);
    }
    for (const t of niceTicks(upMin, upMax, 6)) {
      const y = sy(t);
      ctx.strokeStyle = '#e8eeea';
      ctx.beginPath(); ctx.moveTo(M.l, y); ctx.lineTo(M.l + PW, y); ctx.stroke();
      ctx.fillStyle = '#7a8f84';
      ctx.textAlign = 'right';
      ctx.fillText(t.toFixed(1), M.l - 7, y + 3.5);
    }
    // 零轴
    ctx.strokeStyle = '#b9c9c0';
    ctx.beginPath(); ctx.moveTo(M.l, sy(0)); ctx.lineTo(M.l + PW, sy(0)); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(sx(0), M.t); ctx.lineTo(sx(0), M.t + PH); ctx.stroke();

    // 边界线
    ctx.strokeStyle = '#c05b86';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([7, 4]);
    for (const b of [-half, half]) {
      ctx.beginPath(); ctx.moveTo(sx(b), M.t); ctx.lineTo(sx(b), M.t + PH); ctx.stroke();
    }
    ctx.strokeStyle = '#d99a3d';
    ctx.lineWidth = 1.1;
    ctx.setLineDash([3, 4]);
    for (const b of [-edge, edge]) {
      ctx.beginPath(); ctx.moveTo(sx(b), M.t); ctx.lineTo(sx(b), M.t + PH); ctx.stroke();
    }
    ctx.setLineDash([]);

    // 事件点：先画重复（淡），再画首次
    const drawPoint = (e: CrossingEvent) => {
      const x = sx(e.u);
      const y = sy(e.up);
      const color = CLASS_META[e.cls].color;
      ctx.fillStyle = color;
      ctx.strokeStyle = color;
      if (e.quality === 'truncated') {
        const r = 4.2;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(x - r, y - r); ctx.lineTo(x + r, y + r);
        ctx.moveTo(x + r, y - r); ctx.lineTo(x - r, y + r);
        ctx.stroke();
      } else {
        ctx.globalAlpha = e.kind === 'repeat' ? 0.5 : 0.85;
        ctx.beginPath();
        ctx.arc(x, y, e.kind === 'repeat' ? 1.7 : 2.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    };
    for (const e of shown) if (e.kind === 'repeat') drawPoint(e);
    for (const e of shown) if (e.kind === 'first') drawPoint(e);

    // 边框与轴标题
    ctx.strokeStyle = '#cdd9d1';
    ctx.lineWidth = 1;
    ctx.strokeRect(M.l, M.t, PW, PH);
    ctx.fillStyle = '#3d574b';
    ctx.font = '11.5px "Source Sans 3","PingFang SC",sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('横向位置 u [mm]（沿截面测量轴）', M.l + PW / 2, CH - 12);
    ctx.save();
    ctx.translate(16, M.t + PH / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText('切向斜率 u′ [mrad]', 0, 0);
    ctx.restore();
    // 边界标注
    ctx.font = '10px "IBM Plex Mono",monospace';
    ctx.fillStyle = '#93395f';
    ctx.textAlign = 'center';
    ctx.fillText(`−W/2 ${(-half).toFixed(1)}`, sx(-half), M.t + 12);
    ctx.fillText(`+W/2 ${half.toFixed(1)}`, sx(half), M.t + 12);
  }, [events, mark, showRepeats]);

  return (
    <div className="bps-canvas-box">
      <canvas ref={canvasRef} width={CW} height={CH} aria-label={`${mark.id} 截面穿越证据相空间散点`} />
    </div>
  );
}
