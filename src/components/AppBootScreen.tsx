import React from 'react';

export const AppBootScreen: React.FC = () => {
  return (
    <div
      className="min-h-dvh flex flex-col items-center justify-center bg-[#157A45] text-[#FCFCFA] px-6 text-center pt-safe pb-safe"
      role="status"
      aria-live="polite"
    >
      <div className="flex h-[68px] w-[68px] items-center justify-center rounded-[20px] bg-white/15 mb-3.5 shadow-sm">
        <svg
          width="42"
          height="42"
          viewBox="0 0 32 32"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
        >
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
      </div>
      <div className="font-display text-[28px] font-bold tracking-[-0.03em] leading-none">
        VEGIFY
      </div>
      <p className="mt-1.5 text-[13px] font-medium text-[#FCFCFA]/85">
        Farm-fresh vegetables, delivered fast
      </p>
      <div className="mt-5 h-1 w-28 rounded-full bg-white/20 overflow-hidden">
        <div className="h-full w-1/2 rounded-full bg-[#CBEAD7] animate-pulse" />
      </div>
    </div>
  );
};
