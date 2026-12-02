import type { SectionMark } from '../model/beam';
import { CONTROL_SPEC } from '../model/beam';

interface Props {
  sections: [SectionMark, SectionMark];
  activeSi: 0 | 1;
  passes: number;
  onSelect: (si: 0 | 1) => void;
}

const W = 780;
const H = 218;
const AXIS_Y = 128;
const X0 = 58;
const X1 = 724;
const Z_MAX = 3;

function xOfZ(z: number): number {
  return X0 + (Math.min(Z_MAX, Math.max(0, z)) / Z_MAX) * (X1 - X0);
}

/** 横向 mm → 示意像素（仅用于口径与束包络的视觉比例） */
function mmToPx(mm: number): number {
  return mm * 15;
}

export function StationSchematic({ sections, activeSi, passes, onSelect }: Props) {
  const envUpper: string[] = [];
  const envLower: string[] = [];
  for (let z = 0; z <= Z_MAX + 1e-9; z += 0.1) {
    const sigma = Math.sqrt(CONTROL_SPEC.widthSigma ** 2 + (z * CONTROL_SPEC.slopeSigma) ** 2);
    const x = xOfZ(z);
    const h = Math.min(62, mmToPx(sigma * 2.2));
    envUpper.push(`${z === 0 ? 'M' : 'L'}${x.toFixed(1)},${(AXIS_Y - h).toFixed(1)}`);
    envLower.push(`${z === 0 ? 'M' : 'L'}${x.toFixed(1)},${(AXIS_Y + h).toFixed(1)}`);
  }
  const envPath = `${envUpper.join(' ')} ${envLower.slice().reverse().join(' ').replace(/^M/, 'L')} Z`;

  return (
    <div className="bps-schematic">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="两处可移动标记截面与束轴示意图">
        <defs>
          <marker id="bps-arrow" markerWidth="9" markerHeight="9" refX="7" refY="4.5" orient="auto">
            <path d="M0,0 L8,4.5 L0,9 Z" fill="#526b60" />
          </marker>
          <marker id="bps-arrow-dark" markerWidth="9" markerHeight="9" refX="7" refY="4.5" orient="auto">
            <path d="M0,0 L8,4.5 L0,9 Z" fill="#214739" />
          </marker>
        </defs>

        {/* 束包络（等向参考束 ±2.2σ） */}
        <path d={envPath} fill="#79e8cc" opacity={0.16} stroke="none" />
        <path d={envUpper.join(' ')} fill="none" stroke="#7fb8a4" strokeWidth={1} strokeDasharray="3 4" opacity={0.8} />
        <path d={envLower.join(' ')} fill="none" stroke="#7fb8a4" strokeWidth={1} strokeDasharray="3 4" opacity={0.8} />

        {/* 束轴 */}
        <line x1={X0 - 14} x2={X1 + 16} y1={AXIS_Y} y2={AXIS_Y} stroke="#3d574b" strokeWidth={1.6} markerEnd="url(#bps-arrow-dark)" />
        <text x={X0 - 16} y={AXIS_Y - 10} fontSize={11} fill="#3d574b" textAnchor="end">入射束</text>
        <text x={X1 + 18} y={AXIS_Y + 4} fontSize={10.5} fill="#526b60" fontFamily='"IBM Plex Mono",monospace'>z [m]</text>

        {/* z 刻度 */}
        {[0, 0.5, 1, 1.5, 2, 2.5, 3].map(z => (
          <g key={`zt${z}`}>
            <line x1={xOfZ(z)} x2={xOfZ(z)} y1={AXIS_Y + 4} y2={AXIS_Y + 8} stroke="#9ab0a4" />
            <text x={xOfZ(z)} y={AXIS_Y + 22} textAnchor="middle" fontSize={9.5} fill="#7a8f84" fontFamily='"IBM Plex Mono",monospace'>{z}</text>
          </g>
        ))}

        {/* 多遍回穿弧 */}
        {passes > 1 && (
          <g>
            <path d={`M${xOfZ(sections[1].z) + 6},${AXIS_Y - 66} C ${xOfZ(sections[1].z) + 30},26 ${X0 + 30},26 ${X0 + 6},${AXIS_Y - 70}`}
              fill="none" stroke="#b07a3c" strokeWidth={1.6} strokeDasharray="6 4" markerEnd="url(#bps-arrow)" />
            <text x={(xOfZ(sections[1].z) + X0) / 2} y={24} textAnchor="middle" fontSize={10.5} fill="#8a5a1e">
              返回弧：同一组截面再穿越 {passes - 1} 遍（重复穿越证据）
            </text>
          </g>
        )}

        {sections.map((mark, si) => {
          const x = xOfZ(mark.z);
          const active = si === activeSi;
          const color = active ? '#214739' : '#8a5a3b';
          const halfPx = Math.min(74, 10 + mark.width * 15);
          const th = mark.thetaDeg * Math.PI / 180;
          const gx = x;
          const gy = 52;
          const glyphR = 15;
          const dx = Math.cos(th) * glyphR;
          const dy = -Math.sin(th) * glyphR; // SVG y 向下，物理 +y 向上
          return (
            <g key={mark.id} className="sec-hit" role="button" tabIndex={0}
              aria-label={`选择 ${mark.id} 标记截面`}
              onClick={() => onSelect(si as 0 | 1)}
              onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(si as 0 | 1); } }}>
              {/* 透明热区 */}
              <rect x={x - 34} y={20} width={68} height={180} fill="transparent" />
              {/* 截面平面（虚线全高） */}
              <line x1={x} x2={x} y1={AXIS_Y - 86} y2={AXIS_Y + 78} stroke={color} strokeWidth={1} strokeDasharray="3 4" opacity={0.55} />
              {/* 探测口径 bracket */}
              <line className="sec-bar" x1={x} x2={x} y1={AXIS_Y - halfPx} y2={AXIS_Y + halfPx} stroke={color} strokeWidth={active ? 4 : 3} strokeLinecap="round" />
              <line x1={x - 6} x2={x + 6} y1={AXIS_Y - halfPx} y2={AXIS_Y - halfPx} stroke={color} strokeWidth={2.4} />
              <line x1={x - 6} x2={x + 6} y1={AXIS_Y + halfPx} y2={AXIS_Y + halfPx} stroke={color} strokeWidth={2.4} />
              {/* 截面视角转角罗盘 */}
              <circle cx={gx} cy={gy} r={glyphR + 3} fill="#f9fbf8" stroke={color} strokeWidth={1.2} />
              <line x1={gx - dx} y1={gy - dy} x2={gx + dx} y2={gy + dy} stroke={color} strokeWidth={2.2} strokeLinecap="round" />
              <circle cx={gx} cy={gy} r={2.2} fill={color} />
              <text x={gx + glyphR + 7} y={gy + 4} fontSize={10.5} fontWeight={700} fill={color} fontFamily='"IBM Plex Mono",monospace'>θ={mark.thetaDeg}°</text>
              {/* 标记标签 */}
              <rect x={x - 40} y={AXIS_Y + 34} width={80} height={34} rx={5} fill={active ? '#214739' : '#f2f6f1'} stroke={color} strokeWidth={1.2} />
              <text x={x} y={AXIS_Y + 48} textAnchor="middle" fontSize={11.5} fontWeight={700} fill={active ? '#d9f2e4' : color} fontFamily='"IBM Plex Mono",monospace'>{mark.id} 标记截面</text>
              <text x={x} y={AXIS_Y + 62} textAnchor="middle" fontSize={9.5} fill={active ? '#b8dac9' : '#526b60'} fontFamily='"IBM Plex Mono",monospace'>z={mark.z.toFixed(2)}m · W={mark.width.toFixed(1)}mm</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
