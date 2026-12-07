import React from 'react';

const SLOGAN_1_SRC = '/assets/aistudio/___1_7c79498a.jpg';
const SLOGAN_2_SRC = '/assets/aistudio/___2_11c8ff01.jpg';

// Normalized Slogan 2 dimensions inside viewBox="0 0 216 52" (k2 = 48 / 865)
const S2_IMG_W = 130.6821;
const S2_IMG_H = 48.0;

interface LogoPartSpec {
  id: string;
  className: string;
  imgX: number;
  imgY: number;
  clipX: number;
  clipY: number;
  clipW: number;
  clipH: number;
}

// Each part's ink top-left sits at local (0, 0); clip rects include pure-white padding (RGB 255)
const LOGO_PARTS: LogoPartSpec[] = [
  {
    id: 'suseong-clip-hieut',
    className: 'suseong-part-hieut',
    imgX: 0,
    imgY: -14.872,
    clipX: 0,
    clipY: -0.444,
    clipW: 21.087,
    clipH: 21.975,
  },
  {
    id: 'suseong-clip-bieup',
    className: 'suseong-part-bieup',
    imgX: -22.308,
    imgY: -19.644,
    clipX: -0.999,
    clipY: -1.332,
    clipW: 19.089,
    clipH: 18.09,
  },
  {
    id: 'suseong-clip-siot1',
    className: 'suseong-part-siot1',
    imgX: -2.775,
    imgY: -37.512,
    clipX: -1.665,
    clipY: -0.888,
    clipW: 19.866,
    clipH: 11.376,
  },
  {
    id: 'suseong-clip-siot2',
    className: 'suseong-part-siot2',
    imgX: -22.086,
    imgY: -37.512,
    clipX: -0.999,
    clipY: -0.888,
    clipW: 19.699,
    clipH: 11.376,
  },
  {
    id: 'suseong-clip-tag1',
    className: 'suseong-part-tag1',
    imgX: -27.468,
    imgY: 0,
    clipX: -1.11,
    clipY: 0,
    clipW: 52.994,
    clipH: 14.539,
  },
  {
    id: 'suseong-clip-tag2',
    className: 'suseong-part-tag2',
    imgX: -80.407,
    imgY: -1.387,
    clipX: -0.943,
    clipY: -1.387,
    clipW: 51.218,
    clipH: 13.873,
  },
  {
    id: 'suseong-clip-word',
    className: 'suseong-part-word',
    imgX: -43.061,
    imgY: -17.813,
    clipX: -1.72,
    clipY: -1.443,
    clipW: 89.341,
    clipH: 31.63,
  },
];

export const SuseongMorphLogo: React.FC = () => {
  return (
    <span className="relative block h-7 w-[116px] sm:h-[34px] sm:w-[141px] md:h-[38px] md:w-[158px] lg:h-11 lg:w-[183px] select-none">
      {/* Morphing SVG stage: glides & resizes each exact brand glyph from Slogan 1 to Slogan 2 */}
      <svg
        viewBox="0 0 216 52"
        width={216}
        height={52}
        role="img"
        aria-label="행복수성 — 품격있는 사람 배려하는 도시"
        className="suseong-logo-svg w-full h-full block overflow-visible"
      >
        <defs>
          {LOGO_PARTS.map((part) => (
            <clipPath key={part.id} id={part.id}>
              <rect
                x={part.clipX}
                y={part.clipY}
                width={part.clipW}
                height={part.clipH}
              />
            </clipPath>
          ))}
        </defs>
        {LOGO_PARTS.map((part) => (
          <g key={part.id} className={`suseong-logo-part ${part.className}`}>
            <image
              href={SLOGAN_2_SRC}
              x={part.imgX}
              y={part.imgY}
              width={S2_IMG_W}
              height={S2_IMG_H}
              preserveAspectRatio="none"
              clipPath={`url(#${part.id})`}
            />
          </g>
        ))}
      </svg>

      {/* Reduced-motion fallback: crisp crossfade using the exact original images */}
      <span
        className="suseong-logo-reduced-fallback absolute inset-0 items-center justify-center"
        aria-hidden="true"
      >
        <img
          src={SLOGAN_1_SRC}
          alt=""
          className="suseong-logo-fallback-1 h-full w-full object-contain mix-blend-multiply"
        />
        <img
          src={SLOGAN_2_SRC}
          alt=""
          className="suseong-logo-fallback-2 absolute inset-0 h-full w-full object-contain mix-blend-multiply py-0.5"
        />
      </span>
    </span>
  );
};
