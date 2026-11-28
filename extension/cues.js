const THEME = {
  "Eye Health": "shore",
  "Productivity & Focus": "sage",
  "Physical Activity": "dune",
  "Mental Recovery": "dusk",
  "Digital Detox": "lagoon",
  "Healthy Habits": "dawn",
};

/**
 * @param {string} category
 * @param {string} slug
 * @param {Array<[string, string]>} pairs
 */
function group(category, slug, pairs) {
  return pairs.map(([headline, description], index) => ({
    id: `${slug}-${String(index + 1).padStart(2, "0")}`,
    category,
    headline,
    description,
  }));
}

export const MESSAGES = [
  ...group("Eye Health", "eye", [
    ["Give your eyes a break.", "Regular pauses help reduce eye strain."],
    ["Look into the distance.", "Give your eyes a break from close-up focus."],
    ["Blink more often.", "Screens reduce blinking, leaving your eyes dry and tired."],
    ["Look 20 feet (6 meters) away for 20 seconds.", "A simple habit to reduce eye strain."],
    ["Close your eyes for a moment.", "Let them relax away from visual stimulation."],
    ["Rest before your eyes feel tired.", "Don't let discomfort build up."],
    ["Look out the window.", "Your eyes need a change of focus."],
    ["Put your phone down, too.", "Switching screens isn't an eye break."],
    ["Give your eyes some screen-free time.", "Regular breaks support visual comfort."],
    ["Check your screen distance.", "An arm's length can make working more comfortable."],
  ]),
  ...group("Productivity & Focus", "focus", [
    ["Rest is productive.", "Short breaks help reduce mental fatigue."],
    ["Recharge your brain.", "Better energy supports better focus."],
    ["Work smarter, not longer.", "Quality of attention matters more than hours worked."],
    ["Pause before you burn out.", "Recovery is part of sustainable performance."],
    ["Give your brain a reset.", "Return with fresh energy and perspective."],
    ["Protect your focus.", "Don't let fatigue take over your workday."],
    ["Take a step away.", "A fresh perspective may reveal new solutions."],
    ["Don't push through exhaustion.", "Give your mind time to recover."],
    ["Invest in your next work session.", "A short break can restore your energy."],
    ["Breaks aren't wasted time.", "They're part of a sustainable work routine."],
  ]),
  ...group("Physical Activity", "move", [
    ["Stand up and stretch.", "Your muscles need a break from sitting."],
    ["Take a short walk.", "Regular movement helps counteract prolonged sitting."],
    ["Roll your shoulders.", "Release tension from hours at your desk."],
    ["Stretch your hands.", "Give tired fingers a break from typing."],
    ["Change your posture.", "Even a comfortable position needs variety."],
    ["Move your legs.", "Gentle movement supports healthy circulation."],
    ["Give your back a break.", "Stand up and move around."],
    ["Stretch your arms.", "Release tension built up during computer work."],
    ["Take a movement break.", "Small bursts of activity add up."],
    ["Walk away from your desk.", "Give both your body and mind a reset."],
  ]),
  ...group("Mental Recovery", "mind", [
    ["Take three slow breaths.", "Give your mind a moment to relax."],
    ["Enjoy the silence.", "Your brain doesn't need constant stimulation."],
    ["Relax your shoulders and jaw.", "Let go of accumulated tension."],
    ["Do nothing for a moment.", "Recovery doesn't need a checklist."],
    ["Pause your thoughts about work.", "Mental recovery matters, too."],
    ["Focus on your breathing.", "A simple way to ease everyday stress."],
    ["Rest without guilt.", "Taking care of yourself is time well spent."],
    ["Check in with yourself.", "Notice fatigue before it becomes overwhelming."],
    ["Forget your to-do list for a moment.", "Give your mind some breathing room."],
    ["Slow down for a few minutes.", "You don't have to be constantly productive."],
  ]),
  ...group("Digital Detox", "detox", [
    ["Don't swap your computer for your phone.", "Make this a real screen break."],
    ["Skip the scrolling.", "Your brain needs recovery, not more information."],
    ["Leave your notifications behind.", "Most messages can wait a few minutes."],
    ["Look around, not down.", "Give your eyes a different visual experience."],
    ["Disconnect to recharge.", "Enjoy a few minutes without digital stimulation."],
    ["Social media can wait.", "Protect your time for recovery."],
    ["Put all your screens aside.", "Give your eyes and mind a break together."],
    ["Let yourself be bored.", "Not every moment needs entertainment."],
    ["Take an offline moment.", "Step away from the constant flow of information."],
    ["Resist the urge to check your phone.", "A break should feel like a break."],
  ]),
  ...group("Healthy Habits", "habit", [
    ["Drink a glass of water.", "Use regular breaks to stay hydrated."],
    ["Step outside for a moment.", "A change of scenery can feel refreshing."],
    ["Get some daylight.", "Give yourself a break from indoor surroundings."],
    ["Listen to your body.", "Don't ignore early signs of fatigue."],
    ["Build movement into your day.", "Small actions create lasting habits."],
    ["Take care of yourself now.", "Don't postpone your well-being until after work."],
    ["Make breaks a habit.", "Consistency matters more than occasional effort."],
    ["Check your sitting position.", "Small adjustments can improve your working comfort."],
    ["Think beyond today's deadline.", "Your long-term well-being matters more."],
    ["Make time for recovery.", "Healthy habits support sustainable performance."],
  ]),
];

const THEMES = ["shore", "sage", "dune", "dusk", "lagoon", "dawn"];

/** @param {unknown} stored */
export function parseRest(stored) {
  if (typeof stored !== "string" || !stored.startsWith("{")) return null;
  try {
    const data = JSON.parse(stored);
    const message = MESSAGES.find((item) => item.id === data?.id);
    if (!message) return null;
    const theme = THEME[message.category];
    if (!THEMES.includes(theme)) return null;
    return {
      id: message.id,
      category: message.category,
      headline: message.headline,
      description: message.description,
      theme,
    };
  } catch {
    return null;
  }
}

/** @param {string} [previous] @param {number} [roll] */
export function pickRest(previous = "", roll = Math.random()) {
  const previousId = parseRest(previous)?.id || "";
  const start = Math.floor(roll * MESSAGES.length) % MESSAGES.length;
  let message = MESSAGES[start];
  if (message.id === previousId) message = MESSAGES[(start + 1) % MESSAGES.length];
  return JSON.stringify({
    id: message.id,
    headline: message.headline,
    description: message.description,
    theme: THEME[message.category],
  });
}
