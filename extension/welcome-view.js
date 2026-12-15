const steps = [
  ["pin", "Pin Breaklock", "Click the Extensions icon in Chrome and pin Breaklock to your toolbar.", "The Breaklock entry and pushpin in Chrome’s Extensions menu"],
  ["open", "Open Breaklock", "Click the Breaklock icon in your browser toolbar to open the timer.", "The Breaklock toolbar icon and the timer popup beneath it"],
  ["rhythm", "Choose your rhythm", "Select a focus preset or customize your work and rest durations.", "The Work and Rest controls above the Focus presets dropdown"],
  ["reminders", "Customize reminders", "Open Settings to choose your preferred voice, sound reminders or turn reminders off. Eryn is enabled by default.", "Focus Reminders in Settings with Voice reminders and Eryn selected"],
  ["start", "Start your first session", "Click Start session and let Breaklock guide you through your focus and recovery cycles.", "The idle countdown and blue Start session button"],
];

export function welcomeMarkup({ images, logo = "break-icons/logo.svg", preview = false } = {}) {
  const picture = (name, alt) => `<img class="welcome-picture" src="${images?.[name] ?? `welcome-images/${name}.webp`}" alt="${alt}">`;
  return `<main class="welcome">
    <header class="welcome-header">
      <div class="welcome-brand"><img src="${logo}" alt="" width="34" height="34">Breaklock</div>
      <h1>Welcome to Breaklock!</h1>
      <p class="welcome-tagline">Deep Work. Real Breaks.</p>
      <p>${preview ? "Here’s how to get started in 5 simple steps." : "Your extension is ready. Here’s how to get started in 5 simple steps."}</p>
    </header>
    <ol class="welcome-steps" role="list" aria-label="Quick Start Guide">
      ${steps.map(([name, title, instruction, alt], index) => `<li class="welcome-step">
        <div class="welcome-shot">${picture(name, alt)}</div>
        <div class="welcome-caption">
          <span class="welcome-number" aria-hidden="true">${index + 1}</span>
          <div><h2>${title}</h2><p>${instruction}</p></div>
        </div>
      </li>`).join("")}
    </ol>
    <section class="welcome-break" aria-labelledby="welcome-break-title">
      <div class="welcome-shot">${picture("break", "Breaklock’s break countdown and recovery activity suggestions")}</div>
      <div>
        <h2 id="welcome-break-title">During breaks, Breaklock helps you disconnect.</h2>
        <p>Breaklock temporarily blocks websites during your recovery time. You can customize allowed websites in Settings.</p>
      </div>
    </section>
  </main>`;
}
