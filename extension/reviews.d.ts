import type { PhaseState } from "./cycle.js";

export interface ReviewRotation { index: number; breakId: number | null }
export const REVIEW_URL: string;
export const AUTHOR_CONTACT_URL: string;
export function rotateReview(previous: ReviewRotation | null, state: PhaseState): ReviewRotation;
export function reviewMessage(rotation: ReviewRotation | null): string | null;
