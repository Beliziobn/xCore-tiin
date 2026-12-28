import React from 'react';

export interface BrandFlameIconProps extends Omit<React.SVGProps<SVGSVGElement>, 'color'> {
  size?: number | string;
  flameColor?: string;
  /** Optional explicit fill for the inner heart. When omitted, the heart is genuinely hollowed out (evenodd cutout). */
  heartColor?: string;
  title?: string;
}

/**
 * Exact faceted geometric flame silhouette (45°/90° chamfered geometry with softly rounded corners).
 */
const FLAME_OUTER_PATH =
  'M11 20.5Q11 19 12.06 20.06L20.43 28.43Q21 29 21 28.2L21 4.5Q21 3 22.06 4.06L49.34 31.34Q53 35 53 40.17L53 41.33Q53 46.5 49.34 50.16L42.39 57.11Q38.5 61 33 61L31 61Q25.5 61 21.61 57.11L14.89 50.39Q11 46.5 11 41Z';

/**
 * Centered chamfered heart cutout aligned with the inner vertical spine of the flame (x=21).
 */
const HEART_INNER_PATH =
  'M21 37.5Q21 35.5 22.41 34.09L23.88 32.62Q24.8 31.7 26.11 31.7L26.39 31.7Q27.7 31.7 28.62 32.62L30.86 34.86Q31.5 35.5 32.14 34.86L34.38 32.62Q35.3 31.7 36.6 31.7L36.9 31.7Q38.2 31.7 39.12 32.62L40.59 34.09Q42 35.5 42 37.5L42 38.5Q42 40.5 40.59 41.91L33.06 49.44Q31.5 51 29.94 49.44L22.41 41.91Q21 40.5 21 38.5Z';

/**
 * Official scalable brand icon: geometric coral flame (#E05A4F) with a centered heart cutout.
 */
export const BrandFlameIcon: React.FC<BrandFlameIconProps> = ({
  size = 28,
  flameColor = '#E05A4F',
  heartColor,
  title,
  className,
  ...props
}) => {
  const isDecorative = !title && props['aria-label'] === undefined && props['aria-labelledby'] === undefined;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      width={size}
      height={size}
      fill="none"
      role={isDecorative ? undefined : 'img'}
      aria-hidden={isDecorative ? true : props['aria-hidden']}
      className={className}
      {...props}
    >
      {title ? <title>{title}</title> : null}
      {heartColor ? (
        <>
          <path d={FLAME_OUTER_PATH} fill={flameColor} />
          <path d={HEART_INNER_PATH} fill={heartColor} />
        </>
      ) : (
        <path
          d={`${FLAME_OUTER_PATH} ${HEART_INNER_PATH}`}
          fill={flameColor}
          fillRule="evenodd"
          clipRule="evenodd"
        />
      )}
    </svg>
  );
};

export default BrandFlameIcon;
