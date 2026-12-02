/**
 * Page-world guard. A content-script prototype change cannot see the page's
 * showModal, so this file is injected into the main world. It does not open
 * a policy or add a script tag.
 */
(function () {
  if (globalThis.__BREAKLOCK_TOP__) return;
  globalThis.__BREAKLOCK_TOP__ = true;

  function locked(element) {
    const root = document.documentElement;
    return Boolean(root && root.dataset.breaklockLock === "1" && (!element || element.id !== "breaklock-lock-host"));
  }

  const originalShowModal = HTMLDialogElement.prototype.showModal;
  HTMLDialogElement.prototype.showModal = function () {
    if (locked(this)) return;
    return originalShowModal.apply(this, arguments);
  };

  const originalShowPopover = HTMLElement.prototype.showPopover;
  if (typeof originalShowPopover === "function") {
    HTMLElement.prototype.showPopover = function () {
      if (locked(this)) return;
      return originalShowPopover.apply(this, arguments);
    };
  }

  const originalRequestFullscreen = Element.prototype.requestFullscreen;
  if (typeof originalRequestFullscreen === "function") {
    Element.prototype.requestFullscreen = function () {
      if (locked(null)) return Promise.reject(new DOMException("Breaklock", "NotAllowedError"));
      return originalRequestFullscreen.apply(this, arguments);
    };
  }
})();
