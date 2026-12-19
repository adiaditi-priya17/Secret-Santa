import { useState } from 'react';
import { GIFT_IMAGES } from '../../shared/types.ts';

export interface GiftImageOption {
  value: string;
  label: string;
}

export const GIFT_IMAGE_OPTIONS: GiftImageOption[] = [
  { value: GIFT_IMAGES.photo_mug, label: 'Ceramic mug' },
  { value: GIFT_IMAGES.photo_scarf, label: 'Wool scarf' },
  { value: GIFT_IMAGES.photo_candle, label: 'Amber candle' },
  { value: GIFT_IMAGES.photo_teapot, label: 'Cast teapot' },
  { value: 'preset:art_book', label: 'Hardcover book' },
  { value: 'preset:art_journal', label: 'Leather journal' },
  { value: 'preset:art_cocoa', label: 'Spiced cocoa' },
  { value: 'preset:art_vinyl', label: 'Vinyl record' },
];

function PresetIllustration({ preset, alt }: { preset: string; alt: string }) {
  if (preset === 'preset:art_book') {
    return (
      <svg viewBox="0 0 320 240" role="img" aria-label={alt} className="h-full w-full">
        <defs>
          <linearGradient id="bg-book" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#132638" />
            <stop offset="100%" stopColor="#0a1622" />
          </linearGradient>
        </defs>
        <rect width="320" height="240" fill="url(#bg-book)" />
        <ellipse cx="160" cy="186" rx="76" ry="12" fill="#040910" opacity="0.65" />
        <rect x="98" y="54" width="124" height="132" rx="6" fill="#7d2530" />
        <rect x="98" y="54" width="18" height="132" rx="3" fill="#5b1821" />
        <rect x="128" y="72" width="78" height="96" rx="2" fill="none" stroke="#e8be6b" strokeWidth="1.5" opacity="0.85" />
        <path d="M167 96 l5 12 l13 1 l-10 8 l3 13 l-11 -7 l-11 7 l3 -13 l-10 -8 l13 -1 z" fill="#e8be6b" />
        <line x1="142" y1="146" x2="192" y2="146" stroke="#f4d38c" strokeWidth="2" opacity="0.7" />
        <rect x="180" y="182" width="8" height="16" fill="#e8be6b" />
      </svg>
    );
  }
  if (preset === 'preset:art_journal') {
    return (
      <svg viewBox="0 0 320 240" role="img" aria-label={alt} className="h-full w-full">
        <rect width="320" height="240" fill="#10202e" />
        <ellipse cx="160" cy="188" rx="82" ry="12" fill="#040910" opacity="0.65" />
        <rect x="102" y="58" width="116" height="128" rx="10" fill="#5c3d28" />
        <rect x="108" y="64" width="104" height="116" rx="7" fill="none" stroke="#c89a66" strokeDasharray="3 4" strokeWidth="1.2" opacity="0.7" />
        <rect x="192" y="58" width="7" height="128" fill="#1a120d" />
        <circle cx="160" cy="120" r="18" fill="none" stroke="#e8be6b" strokeWidth="1.5" opacity="0.85" />
        <circle cx="160" cy="120" r="4" fill="#e8be6b" />
        <line x1="230" y1="74" x2="230" y2="176" stroke="#e8be6b" strokeWidth="5" strokeLinecap="round" />
      </svg>
    );
  }
  if (preset === 'preset:art_cocoa') {
    return (
      <svg viewBox="0 0 320 240" role="img" aria-label={alt} className="h-full w-full">
        <rect width="320" height="240" fill="#0f222a" />
        <ellipse cx="160" cy="188" rx="68" ry="12" fill="#040910" opacity="0.65" />
        <rect x="114" y="76" width="92" height="110" rx="8" fill="#1d453b" />
        <rect x="108" y="64" width="104" height="18" rx="5" fill="#d4a756" />
        <rect x="128" y="102" width="64" height="58" rx="4" fill="#f4efe6" opacity="0.92" />
        <circle cx="160" cy="131" r="14" fill="none" stroke="#1d453b" strokeWidth="2" />
        <path d="M160 121 v20 M150 131 h20 M153 124 l14 14 M167 124 l-14 14" stroke="#9c2b38" strokeWidth="1.5" />
      </svg>
    );
  }
  // Default / vinyl record
  return (
    <svg viewBox="0 0 320 240" role="img" aria-label={alt} className="h-full w-full">
      <rect width="320" height="240" fill="#141e2e" />
      <ellipse cx="160" cy="190" rx="84" ry="11" fill="#040910" opacity="0.65" />
      <circle cx="188" cy="122" r="56" fill="#0c0f14" stroke="#2d3748" strokeWidth="1.5" />
      <circle cx="188" cy="122" r="42" fill="none" stroke="#242c38" strokeWidth="1" />
      <circle cx="188" cy="122" r="30" fill="none" stroke="#242c38" strokeWidth="1" />
      <circle cx="188" cy="122" r="17" fill="#c83e4d" />
      <circle cx="188" cy="122" r="3.5" fill="#f4efe6" />
      <rect x="76" y="64" width="112" height="116" rx="4" fill="#233b4d" />
      <circle cx="132" cy="122" r="28" fill="#e8be6b" opacity="0.9" />
      <path d="M76 146 q56 -22 112 0 v34 h-112 z" fill="#0d1b26" />
    </svg>
  );
}

interface GiftArtworkProps {
  image: string;
  alt: string;
  className?: string;
}

export function GiftArtwork({ image, alt, className = '' }: GiftArtworkProps) {
  const [failed, setFailed] = useState(false);

  if (!image || image.startsWith('preset:') || failed) {
    return (
      <div className={`overflow-hidden bg-[#0c1a29] ${className}`}>
        <PresetIllustration preset={image.startsWith('preset:') ? image : 'preset:art_book'} alt={alt} />
      </div>
    );
  }

  return (
    <div className={`overflow-hidden bg-[#0c1a29] ${className}`}>
      <img
        src={image}
        alt={alt}
        referrerPolicy="no-referrer"
        onLoad={(e) => {
          if (e.currentTarget.naturalWidth > 0 && e.currentTarget.naturalWidth < 20) {
            setFailed(true);
          }
        }}
        onError={() => setFailed(true)}
        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
      />
    </div>
  );
}
