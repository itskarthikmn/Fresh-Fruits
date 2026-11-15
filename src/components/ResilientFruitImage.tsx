import React, { useEffect, useId, useState } from 'react';
import { productImagePath, SEED_PRODUCTS } from '../data/seedProducts';

interface ResilientFruitImageProps {
  src: string;
  alt: string;
  productId?: string;
  className?: string;
  /** Load eagerly with high priority (above-the-fold hero). Defaults to lazy loading. */
  priority?: boolean;
}

const SEED_IDS = new Set(SEED_PRODUCTS.map((p) => p.id));

/**
 * Older builds stored "/src/assets/..." (not present in a production build) or "fruit://<id>"
 * placeholders. Map those to the product's own photo so stale Firestore data still renders the
 * right fruit.
 */
function resolveImageSrc(src: string, productId: string): string {
  const legacy = !src || src.startsWith('/src/assets/') || src.startsWith('fruit://');
  if (!legacy) return src;
  const id = productId || (src.startsWith('fruit://') ? src.slice('fruit://'.length) : '');
  return SEED_IDS.has(id) ? productImagePath(id) : '';
}

type FruitKind =
  | 'apple'
  | 'banana'
  | 'orange'
  | 'green-grape'
  | 'red-grape'
  | 'strawberry'
  | 'mango'
  | 'watermelon'
  | 'pomegranate'
  | 'kiwi'
  | 'pineapple'
  | 'papaya'
  | 'generic';

function detectFruit(key: string): FruitKind {
  const k = key.toLowerCase();
  if (k.includes('green') && k.includes('grape')) return 'green-grape';
  if (k.includes('grape')) return 'red-grape';
  if (k.includes('apple') && !k.includes('pineapple')) return 'apple';
  if (k.includes('pineapple')) return 'pineapple';
  if (k.includes('banana')) return 'banana';
  if (k.includes('orange') || k.includes('mandarin') || k.includes('citrus')) return 'orange';
  if (k.includes('strawberr') || k.includes('berry')) return 'strawberry';
  if (k.includes('mango')) return 'mango';
  if (k.includes('watermelon') || k.includes('melon')) return 'watermelon';
  if (k.includes('pomegranate')) return 'pomegranate';
  if (k.includes('kiwi')) return 'kiwi';
  if (k.includes('papaya')) return 'papaya';
  return 'generic';
}

const Shadow = () => <ellipse cx="200" cy="242" rx="115" ry="16" fill="#D5CBB8" opacity="0.55" />;

const GRAPE_POSITIONS = [
  [165, 115], [195, 112], [225, 116], [150, 140], [180, 138],
  [210, 140], [240, 142], [165, 166], [195, 165], [225, 166],
  [180, 192], [210, 192], [195, 216],
];

/** Distinct, self-contained illustration per fruit, used only when the photo cannot load. */
const FruitIllustration: React.FC<{ kind: FruitKind; title: string }> = ({ kind, title }) => {
  const uid = useId().replace(/:/g, '');
  const g = (name: string) => `${name}-${uid}`;
  const frame = (bg: string, children: React.ReactNode, defs?: React.ReactNode) => (
    <svg viewBox="0 0 400 300" className="w-full h-full" role="img" aria-label={title}>
      {defs && <defs>{defs}</defs>}
      <rect width="400" height="300" fill={bg} />
      <Shadow />
      {children}
    </svg>
  );

  switch (kind) {
    case 'apple':
      return frame(
        '#FAF3EE',
        <>
          <path d="M200,95 C175,70 120,80 115,140 C110,200 160,240 200,225 C240,240 290,200 285,140 C280,80 225,70 200,95 Z" fill={`url(#${g('apple')})`} />
          <path d="M200,95 Q205,70 220,58" stroke="#6B4A2B" strokeWidth="6" fill="none" strokeLinecap="round" />
          <path d="M208,78 C230,55 262,62 268,72 C245,88 222,88 208,78 Z" fill="#4F8A3B" />
          <ellipse cx="160" cy="135" rx="14" ry="26" fill="#FFFFFF" opacity="0.3" transform="rotate(-20 160 135)" />
        </>,
        <radialGradient id={g('apple')} cx="40%" cy="35%" r="70%">
          <stop offset="0%" stopColor="#F2675A" />
          <stop offset="60%" stopColor="#C21D2B" />
          <stop offset="100%" stopColor="#7A0F1A" />
        </radialGradient>
      );
    case 'banana':
      return frame(
        '#FBF6E6',
        <>
          <path d="M115,95 C130,185 215,225 300,165 C285,205 190,235 120,165 C100,145 102,112 115,95 Z" fill={`url(#${g('peel')})`} stroke="#B77904" strokeWidth="2" />
          <path d="M122,88 C150,175 235,205 312,140 C300,182 215,215 135,148 C115,130 112,102 122,88 Z" fill={`url(#${g('peel')})`} stroke="#C58606" strokeWidth="2" />
          <path d="M132,82 C168,158 250,182 320,115 C312,155 235,190 150,130 C130,115 125,94 132,82 Z" fill="#FFE869" stroke="#D6960B" strokeWidth="2" />
          <path d="M108,82 L138,76 L132,96 L112,98 Z" fill="#5B7A34" />
        </>,
        <linearGradient id={g('peel')} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#FFE14D" />
          <stop offset="65%" stopColor="#F4B41A" />
          <stop offset="100%" stopColor="#C98A09" />
        </linearGradient>
      );
    case 'orange':
      return frame(
        '#FBF4EA',
        <>
          <circle cx="170" cy="155" r="70" fill={`url(#${g('orange')})`} />
          <path d="M170,85 Q178,70 192,66" stroke="#5B4326" strokeWidth="5" fill="none" strokeLinecap="round" />
          <path d="M178,76 C198,60 226,66 230,76 C210,88 192,88 178,76 Z" fill="#3F7D3A" />
          <circle cx="255" cy="185" r="48" fill="#F08A12" />
          <circle cx="255" cy="185" r="42" fill="#FFC36B" />
          {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => (
            <line key={deg} x1="255" y1="185" x2={255 + Math.cos((deg * Math.PI) / 180) * 40} y2={185 + Math.sin((deg * Math.PI) / 180) * 40} stroke="#F5A23A" strokeWidth="3" />
          ))}
        </>,
        <radialGradient id={g('orange')} cx="38%" cy="35%" r="70%">
          <stop offset="0%" stopColor="#FFB547" />
          <stop offset="65%" stopColor="#F07E0B" />
          <stop offset="100%" stopColor="#B85407" />
        </radialGradient>
      );
    case 'green-grape':
    case 'red-grape': {
      const green = kind === 'green-grape';
      return frame(
        green ? '#F3F8EE' : '#FAF2F4',
        <>
          <path d="M195,55 Q215,75 205,98" stroke="#6B5328" strokeWidth="5" fill="none" strokeLinecap="round" />
          {GRAPE_POSITIONS.map(([cx, cy], idx) => (
            <g key={idx}>
              <circle cx={cx} cy={cy} r="20" fill={`url(#${g('grape')})`} />
              <circle cx={cx - 6} cy={cy - 6} r="4" fill="#FFFFFF" opacity="0.5" />
            </g>
          ))}
        </>,
        <radialGradient id={g('grape')} cx="35%" cy="30%" r="65%">
          <stop offset="0%" stopColor={green ? '#E9F7CA' : '#E07A9B'} />
          <stop offset="55%" stopColor={green ? '#A7D154' : '#8E244D'} />
          <stop offset="100%" stopColor={green ? '#5F8D22' : '#4A0E26'} />
        </radialGradient>
      );
    }
    case 'strawberry':
      return frame(
        '#FBF1F0',
        <>
          {[[165, 150], [245, 165]].map(([x, y], i) => (
            <g key={i} transform={`translate(${x - 200} ${y - 150})`}>
              <path d="M200,105 C150,105 140,150 160,185 C175,212 192,228 200,232 C208,228 225,212 240,185 C260,150 250,105 200,105 Z" fill={`url(#${g('berry')})`} />
              <path d="M170,108 L185,92 L200,104 L215,92 L230,108 Q200,122 170,108 Z" fill="#3E8E41" />
              {[[180, 140], [200, 135], [220, 140], [175, 165], [200, 160], [225, 165], [188, 190], [212, 190], [200, 212]].map(([sx, sy], j) => (
                <ellipse key={j} cx={sx} cy={sy} rx="2.4" ry="3.6" fill="#FCE38A" />
              ))}
            </g>
          ))}
        </>,
        <radialGradient id={g('berry')} cx="40%" cy="35%" r="70%">
          <stop offset="0%" stopColor="#FF6B6B" />
          <stop offset="65%" stopColor="#D7263D" />
          <stop offset="100%" stopColor="#8E1022" />
        </radialGradient>
      );
    case 'mango':
      return frame(
        '#FCF5E6',
        <>
          <path d="M140,120 C150,70 250,60 285,115 C315,165 280,235 205,232 C140,230 125,170 140,120 Z" fill={`url(#${g('mango')})`} />
          <path d="M150,112 Q140,92 150,78" stroke="#5B4326" strokeWidth="5" fill="none" strokeLinecap="round" />
          <path d="M150,82 C130,62 105,66 100,76 C118,92 138,92 150,82 Z" fill="#3F7D3A" />
          <ellipse cx="190" cy="120" rx="30" ry="14" fill="#FFFFFF" opacity="0.25" transform="rotate(-15 190 120)" />
        </>,
        <linearGradient id={g('mango')} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#FFD23F" />
          <stop offset="55%" stopColor="#F9A620" />
          <stop offset="100%" stopColor="#E0601C" />
        </linearGradient>
      );
    case 'watermelon':
      return frame(
        '#F6F3EC',
        <>
          <ellipse cx="165" cy="155" rx="75" ry="62" fill="#1B4D2E" />
          <path d="M110,125 Q165,105 220,125" stroke="#367E4F" strokeWidth="6" fill="none" opacity="0.6" />
          <path d="M100,155 Q165,140 230,155" stroke="#367E4F" strokeWidth="6" fill="none" opacity="0.6" />
          <path d="M110,185 Q165,170 220,185" stroke="#367E4F" strokeWidth="6" fill="none" opacity="0.6" />
          <path d="M175,180 L315,180 A70,70 0 0,1 175,180 Z" fill="#2D6A4F" />
          <path d="M182,180 L308,180 A63,63 0 0,1 182,180 Z" fill="#E9F5DB" />
          <path d="M188,180 L302,180 A57,57 0 0,1 188,180 Z" fill="#E63946" />
          {[[225, 200], [245, 208], [265, 200], [235, 220], [255, 220]].map(([sx, sy], i) => (
            <circle key={i} cx={sx} cy={sy} r="2.5" fill="#1D1E18" />
          ))}
        </>
      );
    case 'pomegranate':
      return frame(
        '#F7F3EB',
        <>
          <path d="M155,82 L163,66 L172,78 L182,66 L190,82 Z" fill="#9E1920" />
          <circle cx="172" cy="155" r="68" fill={`url(#${g('pom')})`} />
          <circle cx="245" cy="175" r="54" fill="#B81D24" />
          <circle cx="245" cy="175" r="47" fill="#FFF3E0" />
          {[[228, 158], [245, 155], [262, 160], [225, 175], [245, 175], [265, 176], [232, 192], [250, 194], [262, 189]].map(([ax, ay], i) => (
            <circle key={i} cx={ax} cy={ay} r="8" fill="#9E0B22" stroke="#F8BBD0" strokeWidth="1" />
          ))}
        </>,
        <radialGradient id={g('pom')} cx="35%" cy="30%" r="65%">
          <stop offset="0%" stopColor="#F26A6A" />
          <stop offset="60%" stopColor="#B81D24" />
          <stop offset="100%" stopColor="#6E0D14" />
        </radialGradient>
      );
    case 'kiwi':
      return frame(
        '#F5F3EB',
        <>
          <ellipse cx="160" cy="155" rx="68" ry="52" fill="#7D5A38" />
          <circle cx="245" cy="172" r="52" fill="#8D6742" />
          <circle cx="245" cy="172" r="47" fill="#8AC926" />
          <circle cx="245" cy="172" r="18" fill="#F2F9D8" />
          {[0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330].map((deg) => (
            <circle key={deg} cx={245 + Math.cos((deg * Math.PI) / 180) * 24} cy={172 + Math.sin((deg * Math.PI) / 180) * 24} r="2.2" fill="#1F2418" />
          ))}
        </>
      );
    case 'pineapple':
      return frame(
        '#F8F4EC',
        <>
          <path d="M200,105 C180,55 155,45 145,55 C165,75 180,95 190,110 Z" fill="#2D6A4F" />
          <path d="M200,105 C220,55 245,45 255,55 C235,75 220,95 210,110 Z" fill="#2D6A4F" />
          <path d="M200,108 C195,45 200,32 205,45 C208,68 205,92 200,108 Z" fill="#1B4332" />
          <ellipse cx="200" cy="172" rx="56" ry="68" fill="#F4A21A" stroke="#C87A08" strokeWidth="2.5" />
          <path d="M160,135 L240,210 M150,165 L225,230 M175,115 L250,185" stroke="#C87A08" strokeWidth="2" opacity="0.65" />
          <path d="M240,135 L160,210 M250,165 L175,230 M225,115 L150,185" stroke="#C87A08" strokeWidth="2" opacity="0.65" />
        </>
      );
    case 'papaya':
      return frame(
        '#F8F4EB',
        <>
          <ellipse cx="165" cy="150" rx="72" ry="48" transform="rotate(-12 165 150)" fill="#528238" />
          <ellipse cx="235" cy="175" rx="68" ry="44" fill="#F4A261" />
          <ellipse cx="235" cy="175" rx="58" ry="36" fill="#E76F51" />
          <ellipse cx="235" cy="175" rx="28" ry="16" fill="#4A2C2A" />
          {[[218, 172], [226, 178], [235, 171], [244, 177], [250, 173], [232, 180]].map(([px, py], i) => (
            <circle key={i} cx={px} cy={py} r="3.5" fill="#1D1A18" />
          ))}
        </>
      );
    default:
      return frame(
        '#F4F1EA',
        <>
          <path d="M110,150 L290,150 L270,225 Q200,240 130,225 Z" fill="#B08452" />
          <path d="M110,150 L290,150" stroke="#8A6236" strokeWidth="6" strokeLinecap="round" />
          <circle cx="160" cy="135" r="28" fill="#C21D2B" />
          <circle cx="205" cy="125" r="30" fill="#F08A12" />
          <circle cx="248" cy="137" r="25" fill="#8AC926" />
        </>
      );
  }
};

export const ResilientFruitImage: React.FC<ResilientFruitImageProps> = ({
  src,
  alt,
  productId = '',
  className = '',
  priority = false,
}) => {
  const resolvedSrc = resolveImageSrc(src, productId);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [resolvedSrc]);

  if (failed || !resolvedSrc) {
    return (
      <div className={`relative overflow-hidden bg-[#F4F1EA] flex items-center justify-center ${className}`}>
        <FruitIllustration kind={detectFruit(`${productId} ${alt}`)} title={alt} />
      </div>
    );
  }

  return (
    <img
      src={resolvedSrc}
      alt={alt}
      width={800}
      height={600}
      loading={priority ? 'eager' : 'lazy'}
      decoding="async"
      fetchPriority={priority ? 'high' : 'auto'}
      onError={() => setFailed(true)}
      className={`object-cover bg-[#F4F1EA] ${className}`}
    />
  );
};
