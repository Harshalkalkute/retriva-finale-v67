import React from 'react';
import { motion, useReducedMotion } from 'motion/react';

interface AnimatedCheckmarkProps {
  size?: 'sm' | 'md' | 'lg';
  tone?: 'emerald' | 'sky';
  className?: string;
}

const SIZE_MAP = {
  sm: { box: 'w-5 h-5', svg: 16, stroke: 2.2 },
  md: { box: 'w-8 h-8', svg: 24, stroke: 2.2 },
  lg: { box: 'w-14 h-14', svg: 34, stroke: 2.4 },
};

const TONE_MAP = {
  emerald: {
    ring: 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400',
    pulse: 'bg-emerald-400/25',
    stroke: '#34d399',
  },
  sky: {
    ring: 'bg-sky-500/15 border-sky-500/30 text-sky-400',
    pulse: 'bg-sky-400/25',
    stroke: '#38bdf8',
  },
};

export const AnimatedCheckmark: React.FC<AnimatedCheckmarkProps> = ({
  size = 'lg',
  tone = 'emerald',
  className = '',
}) => {
  const prefersReducedMotion = useReducedMotion();
  const dims = SIZE_MAP[size];
  const palette = TONE_MAP[tone];

  if (size === 'sm') {
    return (
      <motion.span
        initial={prefersReducedMotion ? false : { scale: 0.7, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ type: 'spring', stiffness: 420, damping: 24 }}
        className={`relative inline-flex items-center justify-center shrink-0 ${dims.box} ${className}`}
        aria-hidden="true"
      >
        <svg
          width={dims.svg}
          height={dims.svg}
          viewBox="0 0 24 24"
          fill="none"
          className="overflow-visible"
        >
          <motion.circle
            cx="12"
            cy="12"
            r="9.5"
            stroke={palette.stroke}
            strokeWidth={1.8}
            strokeLinecap="round"
            initial={prefersReducedMotion ? false : { pathLength: 0, opacity: 0.3 }}
            animate={{ pathLength: 1, opacity: 1 }}
            transition={{ duration: 0.32, ease: 'easeOut' }}
          />
          <motion.path
            d="M8.5 12.4L10.9 14.8L15.8 9.6"
            stroke={palette.stroke}
            strokeWidth={dims.stroke}
            strokeLinecap="round"
            strokeLinejoin="round"
            initial={prefersReducedMotion ? false : { pathLength: 0, opacity: 0 }}
            animate={{ pathLength: 1, opacity: 1 }}
            transition={{ duration: 0.28, delay: 0.16, ease: [0.22, 1, 0.36, 1] }}
          />
        </svg>
      </motion.span>
    );
  }

  return (
    <div
      className={`relative inline-flex items-center justify-center ${dims.box} ${className}`}
      aria-hidden="true"
    >
      {!prefersReducedMotion && (
        <motion.span
          initial={{ scale: 0.75, opacity: 0.65 }}
          animate={{ scale: 1.55, opacity: 0 }}
          transition={{ duration: 0.75, ease: 'easeOut' }}
          className={`absolute inset-0 rounded-full ${palette.pulse}`}
        />
      )}

      <motion.div
        initial={prefersReducedMotion ? false : { scale: 0.55, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ type: 'spring', stiffness: 360, damping: 20 }}
        className={`relative w-full h-full rounded-full border flex items-center justify-center shadow-lg ${palette.ring}`}
      >
        <svg
          width={dims.svg}
          height={dims.svg}
          viewBox="0 0 24 24"
          fill="none"
          className="overflow-visible"
        >
          <motion.circle
            cx="12"
            cy="12"
            r="9.5"
            stroke={palette.stroke}
            strokeWidth={1.6}
            strokeOpacity={0.35}
            initial={prefersReducedMotion ? false : { pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={{ duration: 0.38, ease: 'easeOut' }}
          />
          <motion.path
            d="M7.5 12.5L10.6 15.6L16.8 9.2"
            stroke={palette.stroke}
            strokeWidth={dims.stroke}
            strokeLinecap="round"
            strokeLinejoin="round"
            initial={prefersReducedMotion ? false : { pathLength: 0, opacity: 0 }}
            animate={{ pathLength: 1, opacity: 1 }}
            transition={{ duration: 0.36, delay: 0.18, ease: [0.22, 1, 0.36, 1] }}
          />
        </svg>
      </motion.div>
    </div>
  );
};
