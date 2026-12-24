/**
 * Shared Framer Motion presets for DentVision surfaces.
 * Keep these timings aligned with --dv-ease and --dv-duration-* in global.css.
 */
export const DV_MOTION_EASE = [0.16, 1, 0.3, 1] as const;

export const DV_PAGE_ENTER_TRANSITION = {
  duration: 0.18,
  ease: DV_MOTION_EASE,
} as const;

export const DV_ROW_ENTER_TRANSITION = {
  duration: 0.12,
  ease: DV_MOTION_EASE,
} as const;

export const DV_INSTANT_TRANSITION = {
  duration: 0,
} as const;
