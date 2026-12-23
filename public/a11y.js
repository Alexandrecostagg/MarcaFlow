// public/a11y.js — Acessibilidade (WCAG 2.1 AA)

const A11y = {
  init() {
    this.setupKeyboardNavigation();
    this.setupAnnouncements();
    this.log("Acessibilidade inicializada");
  },

  setupKeyboardNavigation() {
    document.addEventListener("keydown", (e) => {
      if (e.key === "Tab") {
        document.activeElement?.setAttribute("data-focused", "true");
      }
      if (e.key === "Escape") {
        this.closeModals();
      }
    });
  },

  setupAnnouncements() {
    this.announcer = document.createElement("div");
    this.announcer.setAttribute("aria-live", "polite");
    this.announcer.setAttribute("aria-atomic", "true");
    this.announcer.className = "sr-only";
    this.announcer.style.cssText = "position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0);";
    document.body.appendChild(this.announcer);
  },

  announce(message, priority = "polite") {
    if (this.announcer) {
      this.announcer.setAttribute("aria-live", priority);
      this.announcer.textContent = message;
      const timer = setTimeout(() => {
        this.announcer.textContent = "";
      }, 1000);
      timer.unref?.();
    }
  },

  closeModals() {
    document.querySelectorAll("dialog[open]").forEach((modal) => modal.close?.());
    this.announce("Modal fechado");
  },

  addAriaLabels() {
    document.querySelectorAll("button").forEach((button) => {
      if (!button.getAttribute("aria-label")) {
        const text = button.textContent.trim();
        if (text) button.setAttribute("aria-label", text);
      }
    });

    document.querySelectorAll("a").forEach((link) => {
      if (!link.getAttribute("aria-label")) {
        const text = link.textContent.trim();
        if (text) link.setAttribute("aria-label", text);
      }
    });

    document.querySelectorAll("input, select, textarea").forEach((input) => {
      if (!input.getAttribute("aria-label") && !input.getAttribute("aria-labelledby")) {
        const placeholder = input.getAttribute("placeholder");
        if (placeholder) input.setAttribute("aria-label", placeholder);
      }
    });
  },

  enableKeyboardShortcuts() {
    document.addEventListener("keydown", (e) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      if (e.key === "b") {
        e.preventDefault();
        this.toggleSidebar();
      } else if (e.key === "s") {
        e.preventDefault();
        this.announce("Salvando...");
        if (typeof window.save === "function") {
          try { window.save(); } catch { /* erro recuperável já tratado pelo store */ }
        }
      }
    });
  },

  toggleSidebar() {
    const sidebar = document.querySelector(".sidebar");
    if (sidebar) {
      sidebar.classList.toggle("open");
      const isOpen = sidebar.classList.contains("open");
      document.getElementById("mobile-menu-toggle")?.setAttribute("aria-expanded", String(isOpen));
      this.announce(isOpen ? "Menu expandido" : "Menu recolhido");
    }
  },

  log(message) {
    console.log(`[A11y] ${message}`);
  }
};

export default A11y;
