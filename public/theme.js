(() => {
  const root = document.documentElement;
  const KEY = "joudtube-theme";
  let theme = "dark";
  try {
    theme = localStorage.getItem(KEY) === "light" ? "light" : "dark";
  } catch {}
  root.dataset.theme = theme;

  window.addEventListener("DOMContentLoaded", () => {
    const button = document.querySelector("#theme-toggle");
    if (!button) return;
    const render = () => {
      const light = root.dataset.theme === "light";
      button.textContent = light ? "☾ Mode sombre" : "☀ Mode clair";
      button.setAttribute("aria-label", light ? "Passer en mode sombre" : "Passer en mode clair");
    };
    button.addEventListener("click", () => {
      root.dataset.theme = root.dataset.theme === "light" ? "dark" : "light";
      try {
        localStorage.setItem(KEY, root.dataset.theme);
      } catch {}
      render();
    });
    render();
  });
})();
