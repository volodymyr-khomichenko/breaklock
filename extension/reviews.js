export const REVIEW_URL = "https://chromewebstore.google.com/detail/mjjidmlampekflkmmdamechmpkidpngf/reviews";
export const AUTHOR_CONTACT_URL = "https://khomichenko.com/contact-me/";

// Keep approved messages in alternating humorous and neutral order.
const REVIEW_MESSAGES = [
  "Plot twist: Breaklock doesn’t block its own Chrome Web Store page.",
  "Got a spare minute? Share your honest experience with Breaklock.",
  "Breaklock blocks websites, not constructive criticism.",
  "Is Breaklock helping you take real breaks? Share your thoughts.",
  "Annoyed by the break screen? There’s a review section for that.",
  "Something you like? Something you’d change? Every opinion matters.",
  "Breaking news: the Chrome Web Store survived the Breaklock blockade.",
  "Taking a break? Feel free to share some feedback.",
  "Strict about breaks. Surprisingly open to criticism.",
  "A few honest words can help make Breaklock better.",
  "Even a productivity timer needs a performance review.",
  "How’s your Breaklock experience so far?",
  "Your work tab may be blocked. The reviews page isn’t. Just saying.",
  "Have a moment? Tell others about your experience with Breaklock.",
  "A little feedback between breaks? Completely optional.",
  "What works well? What could be better? Share your feedback.",
  "Breaklock takes breaks seriously. Reviews, too.",
  "Good, bad, or somewhere in between — honest feedback is always welcome.",
  "The Chrome Web Store is still open. Suspicious, isn’t it?",
  "Help make Breaklock better, one honest review at a time.",
];

export function rotateReview(previous, state) {
  const prior = Number.isInteger(previous?.index) && previous.index >= 0 ? previous.index : -1;
  if (state.phase !== "break") return { index: prior, breakId: null };
  if (previous?.breakId === state.endsAt && prior >= 0) return { index: prior, breakId: state.endsAt };
  return { index: (prior + 1) % REVIEW_MESSAGES.length, breakId: state.endsAt };
}

export function reviewMessage(rotation) {
  return rotation?.breakId == null ? null : REVIEW_MESSAGES[rotation.index] ?? null;
}
