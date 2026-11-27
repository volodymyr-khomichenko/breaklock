const WORK = [
  {
    text: "To produce at your peak level you need to work for extended periods with full concentration on a single task free from distraction.",
    by: "Cal Newport",
  },
  {
    text: "Clarity about what matters provides clarity about what does not.",
    by: "Cal Newport",
  },
  {
    text: "Concentrate all your thoughts upon the work in hand. The sun’s rays do not burn until brought to a focus.",
    by: "Alexander Graham Bell",
  },
  {
    text: "It is not enough to be busy; so are the ants. The question is: What are we busy about?",
    by: "Henry David Thoreau",
  },
  {
    text: "Two brief breaks held attention for a full hour. Without them, it dropped.",
    by: "Ariga & Lleras, Cognition, 2011",
  },
];

const REST = [
  {
    text: "When you work, work hard. When you’re done, be done.",
    by: "Cal Newport",
  },
  {
    text: "Idleness is not just a vacation. It is as indispensable to the brain as vitamin D is to the body.",
    by: "Tim Kreider",
  },
  {
    text: "Brief mental breaks will actually help you stay focused on your task.",
    by: "Alejandro Lleras",
  },
  {
    text: "The most productive 10% worked about 52 minutes, then rested 17.",
    by: "DeskTime, 2014",
  },
  {
    text: "The most productive users later worked about 75 minutes, then rested 33.",
    by: "DeskTime, 2024",
  },
];

function line(item) {
  return `${item.text} — ${item.by}`;
}

export const CUES = WORK.map(line);
export const RESTS = REST.map(line);

function pick(list, previous = "", roll = Math.random()) {
  const start = Math.floor(roll * list.length) % list.length;
  if (list[start] !== previous) return list[start];
  return list[(start + 1) % list.length];
}

/** @param {string} [previous] @param {number} [roll] */
export function pickCue(previous = "", roll = Math.random()) {
  return pick(CUES, previous, roll);
}

/** @param {string} [previous] @param {number} [roll] */
export function pickRest(previous = "", roll = Math.random()) {
  return pick(RESTS, previous, roll);
}
