export const REVIEW_URL = "https://chromewebstore.google.com/detail/mjjidmlampekflkmmdamechmpkidpngf/reviews";

// Keep approved messages in alternating humorous and neutral order.
const REVIEW_MESSAGES = [];

export function rotateReview(previous, state) {
  const prior = Number.isInteger(previous?.index) && previous.index >= 0 ? previous.index : -1;
  if (state.phase !== "break") return { index: prior, breakId: null };
  if (previous?.breakId === state.endsAt && prior >= 0) return { index: prior, breakId: state.endsAt };
  return { index: (prior + 1) % Math.max(1, REVIEW_MESSAGES.length), breakId: state.endsAt };
}

export function reviewMessage(rotation) {
  return rotation?.breakId == null ? null : REVIEW_MESSAGES[rotation.index] ?? null;
}
