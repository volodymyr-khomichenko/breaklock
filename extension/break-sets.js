import { formatRemaining } from "./cycle.js";

export const CONTENT = [{"id": 1, "slogan": "Rest is part of high performance.", "subtitle": "Give your mind a break. Come back with better focus.", "activities": [{"icon": "eye", "title": "Rest your eyes", "description": "Look into the distance"}, {"icon": "walk", "title": "Move your body", "description": "Take a short walk"}, {"icon": "water", "title": "Stay hydrated", "description": "Drink a glass of water"}]}, {"id": 2, "slogan": "A little movement goes a long way.", "subtitle": "Step away from your desk and reset your body.", "activities": [{"icon": "stretch", "title": "Stretch your arms", "description": "Reach gently overhead"}, {"icon": "walk", "title": "Change your scenery", "description": "Walk into another room"}, {"icon": "air", "title": "Get fresh air", "description": "Open a window"}]}, {"id": 3, "slogan": "Give your attention room to recover.", "subtitle": "You do not need to fill every minute with information.", "activities": [{"icon": "quiet", "title": "Enjoy silence", "description": "Sit without your phone"}, {"icon": "eye", "title": "Rest your vision", "description": "Close your eyes briefly"}, {"icon": "air", "title": "Slow down", "description": "Take a few slow breaths"}]}, {"id": 4, "slogan": "Protect your energy, not just your time.", "subtitle": "Small recovery habits support a sustainable workday.", "activities": [{"icon": "water", "title": "Refill your glass", "description": "Have some water"}, {"icon": "stretch", "title": "Release tension", "description": "Relax your shoulders"}, {"icon": "walk", "title": "Stand up", "description": "Leave your workstation"}]}, {"id": 5, "slogan": "Your next great idea may need some space.", "subtitle": "Step away from the task and let your thoughts settle.", "activities": [{"icon": "note", "title": "Write on paper", "description": "Jot down one thought"}, {"icon": "walk", "title": "Take a stroll", "description": "Walk without your phone"}, {"icon": "quiet", "title": "Do nothing", "description": "Enjoy a quiet moment"}]}, {"id": 6, "slogan": "Your eyes deserve a real break.", "subtitle": "Switch from close-up work to looking farther away.", "activities": [{"icon": "eye", "title": "Look outside", "description": "Find a distant object"}, {"icon": "eye", "title": "Blink gently", "description": "Relax your gaze"}, {"icon": "air", "title": "Leave the screen", "description": "Step into another room"}]}, {"id": 7, "slogan": "Recovery is a productive habit.", "subtitle": "Use this time to take care of yourself.", "activities": [{"icon": "water", "title": "Make a drink", "description": "Prepare tea or water"}, {"icon": "stretch", "title": "Relax your hands", "description": "Open and close your fingers"}, {"icon": "quiet", "title": "Pause the input", "description": "Put your phone aside"}]}, {"id": 8, "slogan": "Move now. Return refreshed.", "subtitle": "A few minutes away from your chair can feel good.", "activities": [{"icon": "walk", "title": "Walk a little", "description": "Take a lap around the room"}, {"icon": "stretch", "title": "Stretch your legs", "description": "Move gently"}, {"icon": "water", "title": "Hydrate", "description": "Take a few sips"}]}, {"id": 9, "slogan": "A calmer mind starts with a pause.", "subtitle": "Give yourself a moment without demands.", "activities": [{"icon": "air", "title": "Breathe slowly", "description": "Keep it comfortable"}, {"icon": "quiet", "title": "Notice your surroundings", "description": "Listen to nearby sounds"}, {"icon": "eye", "title": "Soften your gaze", "description": "Look away from screens"}]}, {"id": 10, "slogan": "Make space for better focus.", "subtitle": "Reset your surroundings before the next session.", "activities": [{"icon": "note", "title": "Clear your desk", "description": "Put away one unused item"}, {"icon": "walk", "title": "Stand and move", "description": "Walk for a few minutes"}, {"icon": "water", "title": "Refill your bottle", "description": "Keep water nearby"}]}, {"id": 11, "slogan": "Break the sitting cycle.", "subtitle": "Change position instead of staying at your desk.", "activities": [{"icon": "stretch", "title": "Stretch your calves", "description": "Hold gently if comfortable"}, {"icon": "walk", "title": "Take a few steps", "description": "Move at your own pace"}, {"icon": "stretch", "title": "Relax your shoulders", "description": "Let your arms hang loose"}]}, {"id": 12, "slogan": "Less screen time. More real life.", "subtitle": "Reconnect with the world beyond your monitor.", "activities": [{"icon": "air", "title": "Step outdoors", "description": "If you have a safe space"}, {"icon": "quiet", "title": "Talk to someone", "description": "Have a short conversation"}, {"icon": "eye", "title": "Notice nature", "description": "Look at a tree or the sky"}]}, {"id": 13, "slogan": "Rest is not wasted time.", "subtitle": "A break does not have to be another task.", "activities": [{"icon": "quiet", "title": "Sit somewhere else", "description": "Choose a comfortable spot"}, {"icon": "air", "title": "Breathe naturally", "description": "Let your pace slow"}, {"icon": "eye", "title": "Close your eyes", "description": "Rest for a moment"}]}, {"id": 14, "slogan": "Give your hands a break, too.", "subtitle": "Pause repetitive keyboard and mouse movements.", "activities": [{"icon": "stretch", "title": "Relax your fingers", "description": "Gently open your hands"}, {"icon": "stretch", "title": "Rest your wrists", "description": "Let your hands hang loose"}, {"icon": "walk", "title": "Leave your keyboard", "description": "Take a short walk"}]}, {"id": 15, "slogan": "A fresh start begins away from the screen.", "subtitle": "Change your environment before returning to work.", "activities": [{"icon": "air", "title": "Air out the room", "description": "Open a window if safe"}, {"icon": "note", "title": "Water a plant", "description": "Enjoy a simple offline task"}, {"icon": "water", "title": "Have a drink", "description": "Take a moment to hydrate"}]}, {"id": 16, "slogan": "Good work needs good recovery.", "subtitle": "Listen to what your body needs right now.", "activities": [{"icon": "food", "title": "Have a light snack", "description": "If you are hungry"}, {"icon": "water", "title": "Drink some water", "description": "Take a comfortable pause"}, {"icon": "stretch", "title": "Change your posture", "description": "Stand or sit differently"}]}, {"id": 17, "slogan": "Let your thoughts settle.", "subtitle": "Take a break from constant decisions and notifications.", "activities": [{"icon": "quiet", "title": "Enjoy a phone-free pause", "description": "Leave notifications alone"}, {"icon": "note", "title": "Read a printed page", "description": "Choose something enjoyable"}, {"icon": "air", "title": "Listen to the room", "description": "Notice the sounds around you"}]}, {"id": 18, "slogan": "Small pauses build better habits.", "subtitle": "Use the break to reset without rushing.", "activities": [{"icon": "walk", "title": "Walk to the kitchen", "description": "Leave your usual workspace"}, {"icon": "stretch", "title": "Relax your jaw", "description": "Release any clenching"}, {"icon": "eye", "title": "Look into the distance", "description": "Rest from close-up work"}]}, {"id": 19, "slogan": "Step back to move forward.", "subtitle": "A change of pace can help you approach work differently.", "activities": [{"icon": "note", "title": "Sketch on paper", "description": "Draw something simple"}, {"icon": "air", "title": "Find fresh air", "description": "Step outside if possible"}, {"icon": "quiet", "title": "Enjoy your own company", "description": "Spend a moment in silence"}]}, {"id": 20, "slogan": "Finish the break feeling refreshed.", "subtitle": "Choose something restorative, not another obligation.", "activities": [{"icon": "walk", "title": "Move comfortably", "description": "Take a gentle walk"}, {"icon": "water", "title": "Enjoy a drink", "description": "Water or your favorite tea"}, {"icon": "eye", "title": "Rest your eyes", "description": "Stay away from screens"}]}];
export const ICONS = {"eye": "<path d=\"M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z\"/><circle cx=\"12\" cy=\"12\" r=\"3\"/>", "walk": "<circle cx=\"13\" cy=\"4\" r=\"2\"/><path d=\"m7 21 4-7 4 3 2 4M11 14l2-6 4 4 4 1M13 8l-5 3-3 4\"/>", "water": "<path d=\"M5 3h14l-2 18H7L5 3ZM6 10c4-3 8 3 12 0\"/>", "stretch": "<circle cx=\"12\" cy=\"4\" r=\"2\"/><path d=\"M3 5l9 5 9-5M12 10v5m0 0-6 7m6-7 6 7\"/>", "air": "<path d=\"M3 8h13a3 3 0 1 0-3-3M3 12h17a2 2 0 1 1-2 2M3 16h10a3 3 0 1 1-3 3\"/>", "quiet": "<path d=\"M5 9h4l5-4v14l-5-4H5zM18 9l4 6m0-6-4 6\"/>", "note": "<rect x=\"5\" y=\"3\" width=\"14\" height=\"18\" rx=\"2\"/><path d=\"M9 8h6M9 12h6M9 16h4\"/>", "food": "<path d=\"M5 3v7m3-7v7m3-7v7M5 10c0 4 6 4 6 0M8 13v8M19 3c-4 3-4 9 0 10v8\"/>"};

export function formatBreak(ms) {
  return formatRemaining(ms);
}

export function progressPercent(breakMinutes, endsAt, now) {
  const duration = Math.max(1, Number(breakMinutes) * 60000);
  if (typeof endsAt !== "number") return 0;
  const remaining = Math.min(duration, Math.max(0, endsAt - now));
  return Math.min(100, Math.max(0, ((duration - remaining) / duration) * 100));
}

export function unlockLabel(endsAt, now) {
  const end = new Date(endsAt);
  const current = new Date(now);
  const time = `${String(end.getHours()).padStart(2, "0")}:${String(end.getMinutes()).padStart(2, "0")}`;
  const sameDay =
    end.getFullYear() === current.getFullYear() &&
    end.getMonth() === current.getMonth() &&
    end.getDate() === current.getDate();
  if (sameDay) return time;
  const date = new Intl.DateTimeFormat("en", { month: "short", day: "numeric" }).format(end);
  return `${date} ${time}`;
}

export function snapshotSet(id) {
  const set = CONTENT.find((item) => item.id === id);
  if (!set) return null;
  return {
    id: set.id,
    slogan: set.slogan,
    subtitle: set.subtitle,
    activities: set.activities.map((item) => ({
      title: item.title,
      description: item.description,
      svg: ICONS[item.icon] || "",
    })),
  };
}

function shuffleIds(random) {
  const ids = CONTENT.map((item) => item.id);
  for (let i = ids.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    const swap = ids[i];
    ids[i] = ids[j];
    ids[j] = swap;
  }
  return ids;
}

export function applyRotation(prev, next, random = Math.random) {
  const state = {
    bag: Array.isArray(prev?.bag) ? prev.bag.filter((id) => CONTENT.some((item) => item.id === id)) : [],
    lastId: CONTENT.some((item) => item.id === prev?.lastId) ? prev.lastId : null,
    breakId: typeof prev?.breakId === "number" ? prev.breakId : null,
    setId: CONTENT.some((item) => item.id === prev?.setId) ? prev.setId : null,
  };
  if (next?.phase !== "break" || typeof next.endsAt !== "number") {
    return { bag: state.bag, lastId: state.lastId, breakId: null, setId: null };
  }
  if (state.breakId === next.endsAt && state.setId) return state;
  let bag = state.bag.slice();
  if (!bag.length) {
    bag = shuffleIds(random);
    if (bag[0] === state.lastId && bag.length > 1) {
      const index = 1 + Math.floor(random() * (bag.length - 1));
      const first = bag[0];
      bag[0] = bag[index];
      bag[index] = first;
    }
  }
  const setId = bag.shift();
  return { bag, lastId: setId, breakId: next.endsAt, setId };
}

function completeSet(value) {
  return Boolean(
    value &&
      typeof value.slogan === "string" &&
      typeof value.subtitle === "string" &&
      Array.isArray(value.activities) &&
      value.activities.length === 3,
  );
}

export function breakSetFor(state, rotation, storedSet) {
  if (state?.phase !== "break") return null;
  return snapshotSet(rotation?.setId) || (completeSet(storedSet) ? storedSet : null);
}

export function breakSetNeedsPersist(state, rotation, storedSet) {
  if (state?.phase !== "break" || typeof rotation?.setId !== "number") return false;
  return !completeSet(storedSet) || storedSet.id !== rotation.setId;
}
