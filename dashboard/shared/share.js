// Share row and GoatCounter view count, on both home pages. Needs nothing else on the page.
(function () {
  "use strict";

  // Site code from https://www.goatcounter.com -- must match the
  // data-goatcounter URL in dashboard/index.html and dashboard/th/index.html.
  const GOATCOUNTER_CODE = "psitthirat";

  const TH = document.documentElement.lang === "th";

  function wireShareAndViews() {
    const copyBtn = document.getElementById("share-copy");
    const shareX = document.getElementById("share-x");
    const shareLinkedin = document.getElementById("share-linkedin");
    const shareEmail = document.getElementById("share-email");
    const viewCount = document.getElementById("view-count");
    if (!copyBtn && !shareX && !shareLinkedin && !shareEmail && !viewCount) return;

    // The address changes while the page is open (the chosen list, the open panel), so read it when a button is pressed.
    const pageUrl = () => window.location.href.replace("#earlier", "");
    const text = encodeURIComponent(document.title);
    const links = [
      [shareX, (u) => `https://twitter.com/intent/tweet?url=${u}&text=${text}`],
      [shareLinkedin, (u) => `https://www.linkedin.com/sharing/share-offsite/?url=${u}`],
      [shareEmail, (u) => `mailto:?subject=${text}&body=${u}`],
    ];
    links.forEach(([a, to]) => {
      if (!a) return;
      const set = () => { a.href = to(encodeURIComponent(pageUrl())); };
      set();
      ["pointerdown", "focus"].forEach((e) => a.addEventListener(e, set));
    });
    if (copyBtn) {
      copyBtn.addEventListener("click", () => {
        navigator.clipboard.writeText(pageUrl()).then(() => {
          copyBtn.classList.add("copied"); // style.css swaps the icon for a tick
          copyBtn.setAttribute("aria-label", TH ? "คัดลอกแล้ว" : "Link copied");
          setTimeout(() => {
            copyBtn.classList.remove("copied");
            copyBtn.setAttribute("aria-label", TH ? "คัดลอกลิงก์" : "Copy link");
          }, 1500);
        });
      });
    }
    if (viewCount) {
      fetch(`https://${GOATCOUNTER_CODE}.goatcounter.com/counter/TOTAL.json`)
        .then((r) => r.json())
        .then((d) => { viewCount.textContent = Number(d.count).toLocaleString(); })
        .catch(() => {});
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", wireShareAndViews);
  else wireShareAndViews();
})();
