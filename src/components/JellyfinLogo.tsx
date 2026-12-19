import React, { useId } from 'react';

interface JellyfinLogoProps {
  readonly size?: number;
  readonly className?: string;
}

/**
 * Authentic Jellyfin violet-to-cyan crystalline ribbon crest from upstream branding.
 */
export const JellyfinLogo: React.FC<JellyfinLogoProps> = ({
  size = 28,
  className = '',
}) => {
  const uid = useId().replace(/:/g, '');
  const gradId = `jf-crest-grad-${uid}`;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 72 72"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient
          id={gradId}
          x1="8"
          y1="20"
          x2="70"
          y2="64"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#aa5cc3" />
          <stop offset="100%" stopColor="#00a4dc" />
        </linearGradient>
      </defs>
      <path
        fill={`url(#${gradId})`}
        d="M24.212 49.158C22.66 46.042 32.838 27.588 36 27.588c3.167.002 13.323 18.488 11.788 21.57-1.534 3.082-22.025 3.116-23.576 0Z"
      />
      <path
        fill={`url(#${gradId})`}
        fillRule="evenodd"
        clipRule="evenodd"
        d="M.482 64.995C-4.195 55.605 26.477 0 36 0c9.533 0 40.153 55.713 35.527 64.995s-66.368 9.39-71.045 0Zm12.254-8.148c3.064 6.152 43.518 6.084 46.548 0 3.03-6.086-17.032-42.586-23.275-42.586S9.671 50.694 12.736 56.847Z"
      />
    </svg>
  );
};
