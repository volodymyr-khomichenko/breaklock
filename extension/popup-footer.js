import { AUTHOR_CONTACT_URL, REVIEW_URL } from "./reviews.js";

const CHANGELOG_URL = "https://khomichenko.com/breaklock/changelog/";
const icons = {
  sparkles: '<path d="M12 2l1.8 6.2L20 10l-6.2 1.8L12 18l-1.8-6.2L4 10l6.2-1.8L12 2ZM19 14v7m-3.5-3.5h7"/>',
  external: '<path d="M13 5h6v6m0-6-9 9m9 0v5H5V5h5"/>',
  close: '<path d="m7 7 10 10M17 7 7 17"/>',
  history: '<path d="M3 12a9 9 0 1 0 2.6-6.4L3 8m0-5v5h5m4-2v6l4 2"/>',
  star: '<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-2.9-5.6 2.9 1.1-6.2L3 9.6l6.2-.9L12 3Z"/>',
  message: '<path d="M4 5h16v12H9l-5 3V5Zm4 4h8m-8 4h5"/>',
};

/** @param {keyof typeof icons} name */
function icon(name) {
  return `<svg viewBox="0 0 24 24" aria-hidden="true" class="popup-footer-${name}">${icons[name]}</svg>`;
}

/** @param {string} version */
export function popupFooterMarkup(version) {
  const navigation = [
    { name: "What's New / Changelog", href: CHANGELOG_URL, image: icon("history") },
    { name: "Rate Breaklock", href: REVIEW_URL, image: icon("star") },
    { name: "Contact the author", href: AUTHOR_CONTACT_URL, image: icon("message") },
  ];
  return `
    <div class="popup-whats-new" hidden>
      <a href="${CHANGELOG_URL}" target="_blank" rel="noopener">
        ${icon("sparkles")}<span>What's new in v${version}?</span>${icon("external")}
      </a>
      <button type="button" class="popup-whats-new-dismiss" aria-label="Dismiss what's new" title="Dismiss what's new">${icon("close")}</button>
    </div>
    <div class="popup-footer-row">
      <span aria-label="Breaklock version ${version}">v${version}</span>
      <nav aria-label="Breaklock links">
        ${navigation.map(({ name, href, image }) => `<a href="${href}" target="_blank" rel="noopener" title="${name}" aria-label="${name}">${image}</a>`).join("")}
      </nav>
    </div>`;
}

/**
 * @param {HTMLElement} root
 * @param {string} version
 * @param {{ read: (key: string) => Promise<boolean>, write: (key: string) => Promise<unknown> }} storage
 */
export function bindPopupFooter(root, version, storage) {
  const banner = /** @type {HTMLElement} */ (root.querySelector(".popup-whats-new"));
  const dismiss = /** @type {HTMLButtonElement} */ (root.querySelector(".popup-whats-new-dismiss"));
  const changelog = /** @type {HTMLAnchorElement} */ (root.querySelector(".popup-footer-row a"));
  const key = `whatsNewDismissed:${version}`;
  let active = true;
  void storage.read(key).catch(() => false).then((dismissed) => {
    if (active) banner.hidden = dismissed;
  });

  function hideBanner() {
    banner.hidden = true;
    changelog.focus({ preventScroll: true });
    void storage.write(key).catch(() => {});
  }

  dismiss.addEventListener("click", hideBanner);
  return () => {
    active = false;
    dismiss.removeEventListener("click", hideBanner);
  };
}
