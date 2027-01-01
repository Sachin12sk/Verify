import React, { useEffect, useMemo, useState } from 'react';
import { Leaf } from 'lucide-react';
import { resolveAssetUrl } from '../services/apiClient';
import { ImageFocalCrop } from '../types/store';

interface FreshImageProps {
  image: ImageFocalCrop;
  className?: string;
  imgClassName?: string;
  loading?: 'eager' | 'lazy';
}

/**
 * Renders studio produce photography with clamped focal-zoom framing
 * and a clean cream botanical fallback if an asset ever fails to load.
 */
export const FreshImage: React.FC<FreshImageProps> = ({
  image,
  className = '',
  imgClassName = '',
  loading = 'lazy',
}) => {
  const resolvedSrc = resolveAssetUrl(image.src);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [resolvedSrc]);

  const transformStyle = useMemo<React.CSSProperties>(() => {
    const s = Math.max(1, image.zoom);
    if (s <= 1.01) {
      return {
        objectPosition: `${image.x}% ${image.y}%`,
      };
    }
    const maxShift = 50 * (1 - 1 / s);
    const rawTx = 50 - image.x;
    const rawTy = 50 - image.y;
    const tx = Math.max(-maxShift, Math.min(maxShift, rawTx));
    const ty = Math.max(-maxShift, Math.min(maxShift, rawTy));
    return {
      transformOrigin: 'center center',
      transform: `scale(${s.toFixed(2)}) translate(${tx.toFixed(2)}%, ${ty.toFixed(2)}%)`,
    };
  }, [image.x, image.y, image.zoom]);

  if (failed || !resolvedSrc) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-[#F5F3EB] text-[#157A45]/60 ${className}`}
        role="img"
        aria-label={image.alt}
      >
        <Leaf className="h-7 w-7 mb-1.5" strokeWidth={1.6} />
        <span className="text-[11px] font-medium text-[#526058] px-2 text-center line-clamp-1">
          {image.alt}
        </span>
      </div>
    );
  }

  return (
    <div className={`relative overflow-hidden bg-[#F5F3EB] ${className}`}>
      <img
        src={resolvedSrc}
        alt={image.alt}
        loading={loading}
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        style={transformStyle}
        className={`h-full w-full object-cover transition-transform duration-300 ease-out will-change-transform ${imgClassName}`}
      />
    </div>
  );
};
