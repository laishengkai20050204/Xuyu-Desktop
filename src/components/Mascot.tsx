import React from 'react';

interface MascotProps {
  size?: number;
  active?: boolean;
  className?: string;
}

/**
 * 极简曜石黑白几何 L 徽标：修长利落的建筑线条配双 45° 精密斜切角。
 * 精确复刻 Xuyu-iOS/Xuyu/Sources/Mascot.swift 中的 ArchitecturalLShape。
 */
export const Mascot: React.FC<MascotProps> = ({ size = 32, active = false, className = '' }) => {
  // Coordinates calculated in a 100x100 viewBox matching ArchitecturalLShape
  const s = 100;
  const h = s * 0.84; // 84
  const w = h * (0.46 / 0.62); // 62.3226
  const t = h * (0.106 / 0.62); // 14.3613
  const c = t * (0.042 / 0.106); // 5.6903

  const x0 = 50 - w * 0.5 + w * 0.04; // 21.3316
  const x1 = x0 + w; // 83.6542
  const y0 = 50 - h * 0.5; // 8
  const y1 = y0 + h; // 92

  const rMicro = t * (0.012 / 0.106); // 1.6258
  const rInner = t * (0.02 / 0.106); // 2.7097
  const rOuter = t * (0.042 / 0.106); // 5.6903

  const fmt = (n: number) => n.toFixed(2);

  // Path with exact rounded corners (quadratic Bézier approximates SwiftUI addArc(tangent1End:tangent2End:radius:))
  const d = [
    `M ${fmt(x0)} ${fmt(y0 + rMicro)}`,
    `Q ${fmt(x0)} ${fmt(y0)} ${fmt(x0 + rMicro)} ${fmt(y0)}`,
    `L ${fmt(x0 + t - c)} ${fmt(y0)}`,
    `L ${fmt(x0 + t)} ${fmt(y0 + c)}`,
    `L ${fmt(x0 + t)} ${fmt(y1 - t - rInner)}`,
    `Q ${fmt(x0 + t)} ${fmt(y1 - t)} ${fmt(x0 + t + rInner)} ${fmt(y1 - t)}`,
    `L ${fmt(x1 - c)} ${fmt(y1 - t)}`,
    `L ${fmt(x1)} ${fmt(y1 - t + c)}`,
    `L ${fmt(x1)} ${fmt(y1 - rMicro)}`,
    `Q ${fmt(x1)} ${fmt(y1)} ${fmt(x1 - rMicro)} ${fmt(y1)}`,
    `L ${fmt(x0 + rOuter)} ${fmt(y1)}`,
    `Q ${fmt(x0)} ${fmt(y1)} ${fmt(x0)} ${fmt(y1 - rOuter)}`,
    'Z',
  ].join(' ');

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 ${active ? 'animate-xuyu-breathe' : ''} ${className}`}
    >
      <path d={d} fill="currentColor" style={{ color: 'var(--accent)' }} />
    </svg>
  );
};
