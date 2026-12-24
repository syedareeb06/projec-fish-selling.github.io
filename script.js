document.addEventListener("DOMContentLoaded", () => {
  const loadingScreen = document.getElementById("loading-screen");
  if (!loadingScreen) return;

  let hidden = false;
  const hideLoader = () => {
    if (hidden) return;
    hidden = true;
    loadingScreen.classList.add("is-hidden");
    loadingScreen.setAttribute("aria-hidden", "true");
    window.setTimeout(() => {
      loadingScreen.style.display = "none";
    }, 450);
  };

  window.setTimeout(hideLoader, 800);
  window.addEventListener("load", hideLoader, { once: true });
});
