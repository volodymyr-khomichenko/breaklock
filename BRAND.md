# Breaklock brand

Permanent source of truth. Do not redraw, regenerate, or replace the approved graphic files without explicit approval.

## Identity

- Name: Breaklock
- Full name: Breaklock – Pomodoro & Deep Work Timer
- Tagline: Deep Work. Real Breaks.
- Message: Protect your focus. Break with discipline.
- Concept: Protected Focus
- Mark: Deep Focus — a blue rounded square, a white padlock, and a blue focus mark inside the lock
- Values: Focus, Discipline, Productivity
- Voice: professional, direct, calm. English on every product surface.

## Color

Aligned with the corporate system used for Page to PDF and with khomichenko.com. Light mode only. One accent. No gradients, no decorative shadows.

| Token | Hex | Use |
| --- | --- | --- |
| paper | `#FFFFFF` | Cards, popup |
| mist | `#F4F6FA` | Page background, quiet controls |
| ink | `#111827` | Primary text, break badge |
| muted | `#526071` | Secondary text |
| line | `#DCE1EA` | Borders |
| accent | `#2449D8` | Buttons, links, progress, focus label, work badge |

Type is Roboto, the interface face on khomichenko.com. Countdown numbers are tabular. Corners on cards are 12px. The primary button is 4px.

## Approved files

Copied as supplied. Do not edit the pixels or the SVG source.

| File | Use |
| --- | --- |
| `public/brand/icon16.png` | Chrome toolbar |
| `public/brand/icon32.png` | Small application icon |
| `public/brand/icon48.png` | Extension management |
| `public/brand/icon128.png` | Chrome Web Store |
| `public/brand/logo-mark.svg` and `.png` | Product logo. Also `public/favicon.svg` |
| `public/brand/promo-440x280.png` | Chrome Web Store banner |
| `public/brand/product-preview.png` | Landing illustration |
| `public/brand/break-screen-preview.png` | Reference for the break lock, not a substitute for it |
| Matching `.svg` files | Scalable originals |

The extension copies of the four PNG icons live in `extension/icons/` and must stay byte-identical to `public/brand/`.

## Interface

The approved visual reference is the audited Breaklock 1.3.24 Store popup (commit `6124fac32cb9c7931d7e2f1e0d5af4271e2374db`). The web timer and the extension popup share `extension/popup.css` so the timer hierarchy and proportions match at the same width. New controls follow that design. Changes to approved typography, colors, spacing, layout, or components require Product Owner approval.

- The 320 px popup uses the Clean Focus interface with the approved logo, phase heading, countdown, session copy, and full-width Open App button. While idle, Session Settings keeps the Work and Rest steppers, followed by the compact Focus Presets selector. Settings and Statistics open in separate tabs from their header icons.
- The standalone window is 420×760 and uses the same interface. It shows the next break time during a focus session, and says clearly when the extension is not connected and website blocking is not active.
- Off state button: Start session. Stopping a focus session asks Start break or Just stop.
- Break lock is the Clean Focus screen: white background, the approved logo and Breaklock wordmark, “BREAK IN PROGRESS”, a large countdown, an elapsed progress bar, the local unlock time, one slogan with a supporting sentence, three non-interactive activity cards, and the footer “DEEP WORK. REAL BREAKS.” The same content set stays up for the whole break and rotates through all 20 sets before repeating.
- The website is one column on `#F4F6FA`: the product name, the tagline, the H1, Add to Chrome, the live timer, then the approved product preview. Explanatory sections sit under that. The timer itself is unchanged.

## SEO

Canonical site: `https://breaklock-two.vercel.app/`. The standalone timer at `/?app=1` is `noindex` and is not in the sitemap.

- Store name: Breaklock – Pomodoro & Deep Work Timer
- Store short description: A free Pomodoro timer with customizable focus sessions, mandatory breaks, and automatic website blocking.
- Title: Breaklock – Free Pomodoro & Deep Work Timer
- Description: Free Pomodoro timer for Chrome with customizable focus sessions, mandatory breaks, and automatic website blocking. Build better deep work habits with Breaklock.
- H1: Pomodoro Timer for Deep Work
- Supporting line: Protect your focus. Break with discipline.
- Positioning: a customizable Pomodoro-inspired timer. Defaults are 30 minutes of work and 15 minutes of rest. Breaks are mandatory. The extension blocks websites during the break.

Primary keywords, used naturally: Pomodoro Timer, Pomodoro Chrome Extension, Free Pomodoro Timer, Focus Timer, Deep Work Timer.

Secondary keywords, used naturally: Productivity Timer, Pomodoro Technique, Work and Break Timer, Study Timer, Website Blocker, Focus and Break Timer, Custom Pomodoro Timer, Chrome Focus Timer, Break Reminder.

### Chrome Web Store listing

Name: Breaklock – Pomodoro & Deep Work Timer

Short description: A free Pomodoro timer with customizable focus sessions, mandatory breaks, and automatic website blocking.

Detailed description:

Breaklock is a free Pomodoro and deep work timer for Chrome. Run a customizable focus session, then take a mandatory break. During the break, distracting websites are blocked.

The default rhythm is 30 minutes of work and 15 minutes of rest. Change either interval before the next session. Allow up to five websites to stay open during a break.

Deep Work. Real Breaks.

### Technical

- Unique title and meta description on the landing page.
- Canonical URL on the landing page and on `/?app=1`.
- Open Graph title is “Breaklock – Free Pomodoro & Deep Work Timer”, matching the page title. Open Graph description matches the meta description. The share image is the existing `public/og.jpg`. Twitter uses the large-image card and falls back to that Open Graph title. Do not add `og:*` or `twitter:*` tags in the page head; the site injector owns those. The installed app name stays Breaklock, and it still opens `/?app=1`.
- SoftwareApplication structured data on the landing page only.
- `public/sitemap.xml` lists the landing page. `public/robots.txt` points at that sitemap and does not block `/?app=1`, so Google can crawl the page and see its `noindex` tag.
- `/?app=1` sends `noindex, nofollow` so the timer window is not a second search result.
- Privacy policy: `https://breaklock-two.vercel.app/privacy`. Support: `https://breaklock-two.vercel.app/support`.
- During a break the extension covers ordinary http and https websites. It does not redirect or cover the Chrome Web Store, New Tab, Chrome Search, or other browser pages.
- Google Search Console is not verified in the repo. Add the HTML tag or DNS record from Search Console when the property token exists. Do not invent one.
- Product images that carry meaning have a written alt. The logo files are unchanged.
