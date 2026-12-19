import React, { useId } from 'react';
import type { MediaItem } from '@/core/types';

interface PosterArtProps {
  readonly item: MediaItem;
  readonly aspect?: 'poster' | 'backdrop';
  readonly className?: string;
}

/**
 * Glossy procedural 2:3 cinema poster or 16:9 widescreen backdrop SVG artwork
 * keyed deterministically to each media item's palette and motif.
 */
export const PosterArt: React.FC<PosterArtProps> = ({
  item,
  aspect = 'poster',
  className = '',
}) => {
  const uid = useId().replace(/:/g, '');
  const [darkStop, primaryStop, secondaryStop] = item.posterPalette;
  const isBackdrop = aspect === 'backdrop';
  const width = isBackdrop ? 320 : 200;
  const height = isBackdrop ? 180 : 300;
  const cx = width * 0.52;
  const cy = isBackdrop ? height * 0.48 : height * 0.4;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient id={`bg-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor={darkStop} />
          <stop offset="55%" stopColor="#121423" />
          <stop offset="100%" stopColor="#080910" />
        </linearGradient>
        <radialGradient id={`glow1-${uid}`} cx="28%" cy="24%" r="70%">
          <stop offset="0%" stopColor={primaryStop} stopOpacity="0.62" />
          <stop offset="55%" stopColor={primaryStop} stopOpacity="0.14" />
          <stop offset="100%" stopColor={darkStop} stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`glow2-${uid}`} cx="80%" cy="76%" r="65%">
          <stop offset="0%" stopColor={secondaryStop} stopOpacity="0.54" />
          <stop offset="60%" stopColor={secondaryStop} stopOpacity="0.1" />
          <stop offset="100%" stopColor={darkStop} stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`beam-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor={primaryStop} stopOpacity="0.9" />
          <stop offset="100%" stopColor={secondaryStop} stopOpacity="0.85" />
        </linearGradient>
        <linearGradient id={`vignette-${uid}`} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#000000" stopOpacity="0.15" />
          <stop offset="58%" stopColor="#000000" stopOpacity="0" />
          <stop offset="100%" stopColor="#06070d" stopOpacity="0.88" />
        </linearGradient>
      </defs>

      <rect width={width} height={height} fill={`url(#bg-${uid})`} />
      <rect width={width} height={height} fill={`url(#glow1-${uid})`} />
      <rect width={width} height={height} fill={`url(#glow2-${uid})`} />

      {/* Motif Layer */}
      {item.posterMotif === 'orbit' && (
        <g opacity="0.85">
          <circle
            cx={cx}
            cy={cy}
            r={isBackdrop ? 52 : 56}
            fill="none"
            stroke={`url(#beam-${uid})`}
            strokeWidth="1.5"
            strokeDasharray="4 4"
          />
          <ellipse
            cx={cx}
            cy={cy}
            rx={isBackdrop ? 95 : 78}
            ry={isBackdrop ? 28 : 24}
            transform={`rotate(-18 ${cx} ${cy})`}
            fill="none"
            stroke={secondaryStop}
            strokeOpacity="0.55"
            strokeWidth="1.4"
          />
          <circle
            cx={cx}
            cy={cy}
            r={isBackdrop ? 24 : 28}
            fill={`url(#beam-${uid})`}
            opacity="0.82"
          />
          <circle cx={cx + 58} cy={cy - 22} r="4.5" fill="#ffffff" opacity="0.85" />
        </g>
      )}

      {item.posterMotif === 'neon' && (
        <g opacity="0.88">
          <line
            x1="0"
            y1={height * 0.62}
            x2={width}
            y2={height * 0.62}
            stroke={secondaryStop}
            strokeOpacity="0.45"
            strokeWidth="1.2"
          />
          <rect
            x={width * 0.18}
            y={height * 0.2}
            width={width * 0.22}
            height={height * 0.42}
            rx="4"
            fill={primaryStop}
            fillOpacity="0.22"
            stroke={primaryStop}
            strokeOpacity="0.65"
            strokeWidth="1.2"
          />
          <rect
            x={width * 0.48}
            y={height * 0.14}
            width={width * 0.28}
            height={height * 0.48}
            rx="4"
            fill={secondaryStop}
            fillOpacity="0.18"
            stroke={secondaryStop}
            strokeOpacity="0.7"
            strokeWidth="1.2"
          />
          <line
            x1={width * 0.12}
            y1={height * 0.34}
            x2={width * 0.88}
            y2={height * 0.24}
            stroke={`url(#beam-${uid})`}
            strokeWidth="2.5"
            opacity="0.78"
          />
        </g>
      )}

      {item.posterMotif === 'prism' && (
        <g opacity="0.88">
          <polygon
            points={`${cx},${cy - 54} ${cx + 54},${cy + 40} ${cx - 54},${cy + 40}`}
            fill={primaryStop}
            fillOpacity="0.18"
            stroke={`url(#beam-${uid})`}
            strokeWidth="2"
          />
          <polygon
            points={`${cx},${cy - 28} ${cx + 28},${cy + 22} ${cx - 28},${cy + 22}`}
            fill={secondaryStop}
            fillOpacity="0.32"
            stroke="#ffffff"
            strokeOpacity="0.35"
            strokeWidth="1"
          />
          <line
            x1="0"
            y1={cy + 8}
            x2={cx - 18}
            y2={cy - 4}
            stroke="#ffffff"
            strokeOpacity="0.45"
            strokeWidth="1.4"
          />
          <line
            x1={cx + 18}
            y1={cy - 4}
            x2={width}
            y2={cy - 24}
            stroke={secondaryStop}
            strokeOpacity="0.75"
            strokeWidth="2"
          />
        </g>
      )}

      {item.posterMotif === 'vinyl' && (
        <g opacity="0.88">
          <circle
            cx={cx}
            cy={cy}
            r={isBackdrop ? 56 : 64}
            fill="#0b0c14"
            fillOpacity="0.68"
            stroke={primaryStop}
            strokeOpacity="0.55"
            strokeWidth="1.5"
          />
          <circle
            cx={cx}
            cy={cy}
            r={isBackdrop ? 42 : 48}
            fill="none"
            stroke={secondaryStop}
            strokeOpacity="0.38"
            strokeWidth="1"
          />
          <circle
            cx={cx}
            cy={cy}
            r={isBackdrop ? 28 : 32}
            fill="none"
            stroke="#ffffff"
            strokeOpacity="0.22"
            strokeWidth="1"
          />
          <circle cx={cx} cy={cy} r={isBackdrop ? 16 : 19} fill={`url(#beam-${uid})`} />
          <circle cx={cx} cy={cy} r="4.5" fill="#0b0c12" />
        </g>
      )}

      {item.posterMotif === 'horizon' && (
        <g opacity="0.85">
          <circle
            cx={cx}
            cy={cy - 8}
            r={isBackdrop ? 32 : 36}
            fill={`url(#beam-${uid})`}
            opacity="0.72"
          />
          <path
            d={`M 0 ${height * 0.62} Q ${width * 0.28} ${height * 0.45} ${width * 0.56} ${height * 0.58} T ${width} ${height * 0.5} L ${width} ${height} L 0 ${height} Z`}
            fill={darkStop}
            fillOpacity="0.85"
          />
          <path
            d={`M 0 ${height * 0.68} Q ${width * 0.35} ${height * 0.56} ${width * 0.7} ${height * 0.65} T ${width} ${height * 0.6} L ${width} ${height} L 0 ${height} Z`}
            fill="#080910"
            fillOpacity="0.9"
          />
        </g>
      )}

      {item.posterMotif === 'noir' && (
        <g opacity="0.86">
          {[0, 1, 2, 3, 4, 5].map((stripe) => (
            <line
              key={stripe}
              x1={width * (0.08 + stripe * 0.16)}
              y1="0"
              x2={width * (0.32 + stripe * 0.16)}
              y2={height}
              stroke={stripe % 2 === 0 ? primaryStop : secondaryStop}
              strokeOpacity="0.26"
              strokeWidth="14"
            />
          ))}
          <circle
            cx={cx}
            cy={cy}
            r={isBackdrop ? 36 : 42}
            fill="none"
            stroke={`url(#beam-${uid})`}
            strokeWidth="2.2"
          />
        </g>
      )}

      {/* Subtle cinema letterbox / vignette overlay */}
      <rect width={width} height={height} fill={`url(#vignette-${uid})`} />
      <rect
        x="0.5"
        y="0.5"
        width={width - 1}
        height={height - 1}
        fill="none"
        stroke="rgba(255,255,255,0.08)"
      />
    </svg>
  );
};
