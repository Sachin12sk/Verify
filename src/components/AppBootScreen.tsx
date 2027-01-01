import React from 'react';
import { VegifyLogo } from './VegifyLogo';

export const AppBootScreen: React.FC = () => {
  return (
    <div
      className="min-h-dvh flex flex-col items-center justify-center bg-[#FCFCFA] px-6 text-center"
      role="status"
      aria-live="polite"
    >
      <div className="animate-pulse">
        <VegifyLogo />
      </div>
      <div className="mt-5 h-1.5 w-36 rounded-full bg-[#E6E1D3] overflow-hidden">
        <div className="h-full w-1/2 rounded-full bg-[#157A45] animate-[pulse_1s_ease-in-out_infinite]" />
      </div>
      <p className="mt-3 text-[12.5px] font-medium text-[#526058]">
        Loading fresh vegetables…
      </p>
    </div>
  );
};
