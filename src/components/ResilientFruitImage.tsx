import React, { useState } from 'react';

interface ResilientFruitImageProps {
  src: string;
  alt: string;
  productId?: string;
  className?: string;
}

const BotanicalIllustration: React.FC<{ fruitKey: string; title: string }> = ({
  fruitKey,
  title,
}) => {
  const key = fruitKey.toLowerCase();

  if (key.includes('banana')) {
    return (
      <svg viewBox="0 0 400 300" className="w-full h-full" role="img" aria-label={title}>
        <defs>
          <radialGradient id="bg-banana" cx="50%" cy="45%" r="60%">
            <stop offset="0%" stopColor="#FEF9E7" />
            <stop offset="100%" stopColor="#F3ECE0" />
          </radialGradient>
          <linearGradient id="peel-gold" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#FFE14D" />
            <stop offset="65%" stopColor="#F4B41A" />
            <stop offset="100%" stopColor="#C98A09" />
          </linearGradient>
        </defs>
        <rect width="400" height="300" fill="url(#bg-banana)" />
        <ellipse cx="205" cy="238" rx="115" ry="18" fill="#D5CBB8" opacity="0.55" />
        <path
          d="M115,95 C130,185 215,225 300,165 C285,205 190,235 120,165 C100,145 102,112 115,95 Z"
          fill="url(#peel-gold)"
          stroke="#B77904"
          strokeWidth="2"
        />
        <path
          d="M122,88 C150,175 235,205 312,140 C300,182 215,215 135,148 C115,130 112,102 122,88 Z"
          fill="url(#peel-gold)"
          stroke="#C58606"
          strokeWidth="2"
        />
        <path
          d="M132,82 C168,158 250,182 320,115 C312,155 235,190 150,130 C130,115 125,94 132,82 Z"
          fill="#FFE869"
          stroke="#D6960B"
          strokeWidth="2"
        />
        <path d="M108,82 L138,76 L132,96 L112,98 Z" fill="#5B7A34" />
      </svg>
    );
  }

  if (key.includes('green-grape')) {
    return (
      <svg viewBox="0 0 400 300" className="w-full h-full" role="img" aria-label={title}>
        <defs>
          <radialGradient id="bg-ggrape" cx="50%" cy="50%" r="60%">
            <stop offset="0%" stopColor="#F6FBF2" />
            <stop offset="100%" stopColor="#EAE6DC" />
          </radialGradient>
          <radialGradient id="grape-orb" cx="35%" cy="30%" r="65%">
            <stop offset="0%" stopColor="#E9F7CA" />
            <stop offset="55%" stopColor="#A7D154" />
            <stop offset="100%" stopColor="#5F8D22" />
          </radialGradient>
        </defs>
        <rect width="400" height="300" fill="url(#bg-ggrape)" />
        <ellipse cx="200" cy="242" rx="110" ry="16" fill="#CFC8B8" opacity="0.5" />
        <path d="M195,55 Q215,75 205,98" stroke="#6B5328" strokeWidth="5" fill="none" strokeLinecap="round" />
        {[
          [165, 115], [195, 112], [225, 116], [150, 140], [180, 138],
          [210, 140], [240, 142], [165, 166], [195, 165], [225, 166],
          [180, 192], [210, 192], [195, 216],
        ].map(([cx, cy], idx) => (
          <g key={idx}>
            <circle cx={cx} cy={cy} r="20" fill="url(#grape-orb)" />
            <circle cx={cx - 6} cy={cy - 6} r="4" fill="#FFFFFF" opacity="0.55" />
          </g>
        ))}
      </svg>
    );
  }

  if (key.includes('red-grape')) {
    return (
      <svg viewBox="0 0 400 300" className="w-full h-full" role="img" aria-label={title}>
        <defs>
          <radialGradient id="bg-rgrape" cx="50%" cy="50%" r="60%">
            <stop offset="0%" stopColor="#FBF5F6" />
            <stop offset="100%" stopColor="#EFECE4" />
          </radialGradient>
          <radialGradient id="rgrape-orb" cx="35%" cy="30%" r="65%">
            <stop offset="0%" stopColor="#E07A9B" />
            <stop offset="55%" stopColor="#8E244D" />
            <stop offset="100%" stopColor="#4A0E26" />
          </radialGradient>
        </defs>
        <rect width="400" height="300" fill="url(#bg-rgrape)" />
        <ellipse cx="200" cy="242" rx="110" ry="16" fill="#CFC8B8" opacity="0.5" />
        <path d="M198,55 Q218,75 206,98" stroke="#6B5328" strokeWidth="5" fill="none" strokeLinecap="round" />
        {[
          [165, 115], [195, 112], [225, 116], [150, 140], [180, 138],
          [210, 140], [240, 142], [165, 166], [195, 165], [225, 166],
          [180, 192], [210, 192], [195, 216],
        ].map(([cx, cy], idx) => (
          <g key={idx}>
            <circle cx={cx} cy={cy} r="20" fill="url(#rgrape-orb)" />
            <circle cx={cx - 6} cy={cy - 6} r="4" fill="#FFFFFF" opacity="0.45" />
          </g>
        ))}
      </svg>
    );
  }

  if (key.includes('watermelon')) {
    return (
      <svg viewBox="0 0 400 300" className="w-full h-full" role="img" aria-label={title}>
        <rect width="400" height="300" fill="#F6F3EC" />
        <ellipse cx="205" cy="242" rx="125" ry="18" fill="#D5CBB8" opacity="0.55" />
        <ellipse cx="165" cy="155" rx="75" ry="62" fill="#1B4D2E" />
        <path d="M110,125 Q165,105 220,125" stroke="#367E4F" strokeWidth="6" fill="none" opacity="0.6" />
        <path d="M100,155 Q165,140 230,155" stroke="#367E4F" strokeWidth="6" fill="none" opacity="0.6" />
        <path d="M110,185 Q165,170 220,185" stroke="#367E4F" strokeWidth="6" fill="none" opacity="0.6" />
        <path d="M175,180 L315,180 A70,70 0 0,1 175,180 Z" fill="#2D6A4F" />
        <path d="M182,180 L308,180 A63,63 0 0,1 182,180 Z" fill="#E9F5DB" />
        <path d="M188,180 L302,180 A57,57 0 0,1 188,180 Z" fill="#E63946" />
        {[
          [225, 200], [245, 208], [265, 200], [235, 220], [255, 220],
        ].map(([sx, sy], i) => (
          <circle key={i} cx={sx} cy={sy} r="2.5" fill="#1D1E18" />
        ))}
      </svg>
    );
  }

  if (key.includes('pomegranate')) {
    return (
      <svg viewBox="0 0 400 300" className="w-full h-full" role="img" aria-label={title}>
        <defs>
          <radialGradient id="pom-skin" cx="35%" cy="30%" r="65%">
            <stop offset="0%" stopColor="#F26A6A" />
            <stop offset="60%" stopColor="#B81D24" />
            <stop offset="100%" stopColor="#6E0D14" />
          </radialGradient>
        </defs>
        <rect width="400" height="300" fill="#F7F3EB" />
        <ellipse cx="205" cy="240" rx="115" ry="16" fill="#D5CBB8" opacity="0.55" />
        <path d="M155,82 L163,66 L172,78 L182,66 L190,82 Z" fill="#9E1920" />
        <circle cx="172" cy="155" r="68" fill="url(#pom-skin)" />
        <circle cx="245" cy="175" r="54" fill="#B81D24" />
        <circle cx="245" cy="175" r="47" fill="#FFF3E0" />
        {[
          [228, 158], [245, 155], [262, 160], [225, 175], [245, 175],
          [265, 176], [232, 192], [250, 194], [262, 189],
        ].map(([ax, ay], i) => (
          <circle key={i} cx={ax} cy={ay} r="8" fill="#9E0B22" stroke="#F8BBD0" strokeWidth="1" />
        ))}
      </svg>
    );
  }

  if (key.includes('kiwi')) {
    return (
      <svg viewBox="0 0 400 300" className="w-full h-full" role="img" aria-label={title}>
        <rect width="400" height="300" fill="#F5F3EB" />
        <ellipse cx="205" cy="240" rx="115" ry="16" fill="#D5CBB8" opacity="0.55" />
        <ellipse cx="160" cy="155" rx="68" ry="52" fill="#7D5A38" />
        <circle cx="245" cy="172" r="52" fill="#8D6742" />
        <circle cx="245" cy="172" r="47" fill="#8AC926" />
        <circle cx="245" cy="172" r="18" fill="#F2F9D8" />
        {[0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330].map((deg) => {
          const rad = (deg * Math.PI) / 180;
          const x = 245 + Math.cos(rad) * 24;
          const y = 172 + Math.sin(rad) * 24;
          return <circle key={deg} cx={x} cy={y} r="2.2" fill="#1F2418" />;
        })}
      </svg>
    );
  }

  if (key.includes('pineapple')) {
    return (
      <svg viewBox="0 0 400 300" className="w-full h-full" role="img" aria-label={title}>
        <rect width="400" height="300" fill="#F8F4EC" />
        <ellipse cx="200" cy="248" rx="95" ry="15" fill="#D5CBB8" opacity="0.55" />
        <path d="M200,105 C180,55 155,45 145,55 C165,75 180,95 190,110 Z" fill="#2D6A4F" />
        <path d="M200,105 C220,55 245,45 255,55 C235,75 220,95 210,110 Z" fill="#2D6A4F" />
        <path d="M200,108 C195,45 200,32 205,45 C208,68 205,92 200,108 Z" fill="#1B4332" />
        <ellipse cx="200" cy="172" rx="56" ry="68" fill="#F4A21A" stroke="#C87A08" strokeWidth="2.5" />
        <path d="M160,135 L240,210 M150,165 L225,230 M175,115 L250,185" stroke="#C87A08" strokeWidth="2" opacity="0.65" />
        <path d="M240,135 L160,210 M250,165 L175,230 M225,115 L150,185" stroke="#C87A08" strokeWidth="2" opacity="0.65" />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 400 300" className="w-full h-full" role="img" aria-label={title}>
      <rect width="400" height="300" fill="#F8F4EB" />
      <ellipse cx="205" cy="240" rx="115" ry="16" fill="#D5CBB8" opacity="0.55" />
      <ellipse cx="165" cy="150" rx="72" ry="48" transform="rotate(-12 165 150)" fill="#528238" />
      <ellipse cx="235" cy="175" rx="68" ry="44" fill="#F4A261" />
      <ellipse cx="235" cy="175" rx="58" ry="36" fill="#E76F51" />
      <ellipse cx="235" cy="175" rx="28" ry="16" fill="#4A2C2A" />
      {[
        [218, 172], [226, 178], [235, 171], [244, 177], [250, 173], [232, 180],
      ].map(([px, py], i) => (
        <circle key={i} cx={px} cy={py} r="3.5" fill="#1D1A18" />
      ))}
    </svg>
  );
};

export const ResilientFruitImage: React.FC<ResilientFruitImageProps> = ({
  src,
  alt,
  productId = '',
  className = '',
}) => {
  const [failed, setFailed] = useState(false);
  const isCustomFruitScheme = src.startsWith('fruit://');

  if (isCustomFruitScheme || failed || !src) {
    const key = isCustomFruitScheme ? src.replace('fruit://', '') : productId || alt;
    return (
      <div className={`relative overflow-hidden bg-[#F4F1EA] flex items-center justify-center ${className}`}>
        <BotanicalIllustration fruitKey={key} title={alt} />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`object-cover bg-[#F4F1EA] ${className}`}
    />
  );
};
