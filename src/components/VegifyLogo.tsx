import React from 'react';

interface VegifyLogoProps {
  compact?: boolean;
}

export const VegifyLogo: React.FC<VegifyLogoProps> = ({ compact = false }) => {
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 select-none">
      <svg
        width={compact ? 26 : 30}
        height={compact ? 26 : 30}
        viewBox="0 0 32 32"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect width="32" height="32" rx="9" fill="#157A45" />
        <path
          d="M9.5 11.2L15.4 22.8C15.7 23.3 16.3 23.3 16.6 22.8L22.5 11.2"
          stroke="#FCFCFA"
          strokeWidth="2.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M16 14.4C16 10.7 18.6 8.3 22.1 8.4C22 11.9 19.6 14.4 16 14.4Z"
          fill="#CBEAD7"
        />
      </svg>
      <span
        className={`font-display font-bold tracking-[-0.03em] text-[#132219] ${
          compact ? 'text-[19px]' : 'text-[22px]'
        }`}
      >
        VEGIFY
      </span>
    </span>
  );
};
