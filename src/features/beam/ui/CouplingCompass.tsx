import { BEAM_COLOR, type BeamId } from '../model/beam';
import { clamp01 } from './chartUtils';

export interface CompassArrow {
  beam: BeamId;
  directionDeg: number;
  strength: number;
}

interface Props {
  arrows: CompassArrow[];
  markAngles: [number, number];
  activeSi: 0 | 1;
}

const CX = 160;
const CY = 146;
const R = 104;

function polar(phiDeg: number, radius: number): { x: number; y: number; dx: number; dy: number } {
  const th = (phiDeg * Math.PI) / 180;
  const dx = Math.cos(th);
  const dy = -Math.sin(th); // 物理 +y 朝屏幕上方
  return { x: CX + radius * dx, y: CY + radius * dy, dx, dy };
}

function ArrowHead({ x, y, dx, dy, color }: { x: number; y: number; dx: number; dy: number; color: string }) {
  const size = 9;
  const back = 22 * Math.PI / 180;
  const ux = dx * Math.cos(back) - dy * Math.sin(back);
  const uy = dx * Math.sin(back) + dy * Math.cos(back);
  const vx = dx * Math.cos(-back) - dy * Math.sin(-back);
  const vy = dx * Math.sin(-back) + dy * Math.cos(-back);
  return (
    <path d={`M${x},${y} L${x - size * ux},${y - size * uy} M${x},${y} L${x - size * vx},${y - size * vy}`}
      stroke={color} strokeWidth={2.6} strokeLinecap="round" fill="none" />
  );
}

export function CouplingCompass({ arrows, markAngles, activeSi }: Props) {
  const truthDir: Partial<Record<BeamId, number>> = { plus: 45, minus: 135 };
  return (
    <svg viewBox="0 0 320 292" role="img" aria-label="横向交叉相关方向罗盘">
      <circle cx={CX} cy={CY} r={R} fill="#fbfdfa" stroke="#d5dfd8" strokeWidth={1.2} />
      <circle cx={CX} cy={CY} r={R * 0.62} fill="none" stroke="#e6ece7" strokeWidth={1} />
      <line x1={CX - R} x2={CX + R} y1={CY} y2={CY} stroke="#dde6df" strokeWidth={1} />
      <line x1={CX} x2={CX} y1={CY - R} y2={CY + R} stroke="#dde6df" strokeWidth={1} />
      <text x={CX + R + 2} y={CY + 4} fontSize={10} fill="#7a8f84" fontFamily='"IBM Plex Mono",monospace'>0° x</text>
      <text x={CX - 14} y={CY - R - 4} fontSize={10} fill="#7a8f84" fontFamily='"IBM Plex Mono",monospace'>90° y</text>
      <text x={CX - R - 30} y={CY + 4} fontSize={10} fill="#7a8f84" fontFamily='"IBM Plex Mono",monospace'>180°</text>

      {/* 合成真值主轴（金虚线） */}
      {(Object.keys(truthDir) as BeamId[]).map(beam => {
        const phi = truthDir[beam]!;
        const a = polar(phi, -R * 0.92);
        const b = polar(phi, R * 0.92);
        return <line key={`truth-${beam}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#c98a2b" strokeWidth={1.5} strokeDasharray="5 4" opacity={0.85} />;
      })}

      {/* 当前标记角度 rim 标记 */}
      {markAngles.map((angle, i) => {
        const p = polar(angle, R + 2);
        const color = i === activeSi ? '#214739' : '#8a5a3b';
        return (
          <g key={`rim-${i}`}>
            <circle cx={p.x} cy={p.y} r={4.5} fill={color} stroke="#fff" strokeWidth={1.4} />
            <text x={polar(angle, R + 18).x} y={polar(angle, R + 18).y + 3} textAnchor="middle" fontSize={10} fontWeight={700} fill={color} fontFamily='"IBM Plex Mono",monospace'>
              {i === 0 ? 'S1' : 'S2'}
            </text>
          </g>
        );
      })}

      {/* 扫描重构方向轴（双向箭头） */}
      {arrows.map(({ beam, directionDeg, strength }) => {
        const color = BEAM_COLOR[beam];
        if (!Number.isFinite(directionDeg)) return null;
        const len = 26 + 66 * clamp01(strength / 0.8);
        const a = polar(directionDeg, -len);
        const b = polar(directionDeg, len);
        const tipB = polar(directionDeg, len);
        const tipA = polar(directionDeg, -len);
        return (
          <g key={`arr-${beam}`}>
            <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={color} strokeWidth={3.2} strokeLinecap="round" opacity={0.92} />
            <ArrowHead x={tipB.x} y={tipB.y} dx={tipB.dx} dy={tipB.dy} color={color} />
            <ArrowHead x={tipA.x} y={tipA.y} dx={-tipA.dx} dy={-tipA.dy} color={color} />
            {strength < 0.05 && <circle cx={CX} cy={CY} r={5} fill={color} opacity={0.7} />}
          </g>
        );
      })}
      <circle cx={CX} cy={CY} r={3.4} fill="#214739" />
      <text x={CX} y={CY + R + 26} textAnchor="middle" fontSize={10.5} fill="#526b60">
        箭头=转角扫描重构的耦合主轴 φ；金虚线=合成真值（P 45° / N 135°）； rim 圆点=当前标记转角
      </text>
    </svg>
  );
}
