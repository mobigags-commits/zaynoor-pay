import React, { useMemo } from 'react';

interface QrMatrixProps {
  value: string;
  size?: number;
}

// Deterministic 9x9 visual finder + payload matrix rendered as pure React SVG
export const QrMatrix: React.FC<QrMatrixProps> = ({ value, size = 80 }) => {
  const cells = useMemo(() => {
    const grid = 9;
    const matrix: boolean[][] = Array.from({ length: grid }, () => Array(grid).fill(false));
    const isCorner = (r: number, c: number) =>
      (r < 3 && c < 3) || (r < 3 && c >= grid - 3) || (r >= grid - 3 && c < 3);

    let hash = 2166136261;
    for (let i = 0; i < value.length; i++) {
      hash ^= value.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }

    for (let r = 0; r < grid; r++) {
      for (let c = 0; c < grid; c++) {
        if (isCorner(r, c)) {
          const lr = r >= grid - 3 ? r - (grid - 3) : r;
          const lc = c >= grid - 3 ? c - (grid - 3) : c;
          matrix[r][c] = lr === 0 || lr === 2 || lc === 0 || lc === 2 || (lr === 1 && lc === 1);
        } else {
          const bit = (hash ^ Math.imul(r + 1, 31) ^ Math.imul(c + 1, 17)) & 3;
          matrix[r][c] = bit === 0 || bit === 2;
        }
      }
    }
    return matrix;
  }, [value]);

  const cellSize = size / 9;

  return (
    <div
      className="bg-white p-1.5 rounded-xl flex items-center justify-center shadow-lg shrink-0"
      style={{ width: size + 12, height: size + 12 }}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label="Merchant QR Code">
        <rect width={size} height={size} fill="#ffffff" />
        {cells.map((row, r) =>
          row.map((active, c) =>
            active ? (
              <rect
                key={`${r}-${c}`}
                x={c * cellSize}
                y={r * cellSize}
                width={cellSize - 0.5}
                height={cellSize - 0.5}
                rx={1}
                fill="#020617"
              />
            ) : null
          )
        )}
      </svg>
    </div>
  );
};
