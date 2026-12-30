"use client";

export const CART_LANDED_EVENT = "cl:cart-landed";

/**
 * Animates a food thumbnail (or gold orb) flying from a tapped button into the visible Cart target
 * (mobile CartBar / Cart tab or desktop CartButton). Respects prefers-reduced-motion.
 */
export function flyToCart(sourceEl: HTMLElement | null, imageUrl?: string | null) {
  if (typeof window === "undefined" || !sourceEl) return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    window.dispatchEvent(new Event(CART_LANDED_EVENT));
    return;
  }

  const start = sourceEl.getBoundingClientRect();
  if (start.width === 0 && start.height === 0) return;

  const targetEl =
    document.querySelector<HTMLElement>('[data-cart-target="mobile"]:not([hidden])') ??
    document.querySelector<HTMLElement>('[data-cart-target="desktop"]:not([hidden])');

  const endRect = targetEl?.getBoundingClientRect();
  const hasVisibleTarget = Boolean(endRect && endRect.width > 0 && endRect.height > 0);
  const targetX = hasVisibleTarget
    ? endRect!.left + endRect!.width / 2
    : window.innerWidth / 2;
  const targetY = hasVisibleTarget
    ? endRect!.top + endRect!.height / 2
    : window.innerHeight - 84;

  const startX = start.left + start.width / 2;
  const startY = start.top + start.height / 2;

  const size = 44;
  const node = document.createElement("div");
  node.setAttribute("aria-hidden", "true");
  Object.assign(node.style, {
    position: "fixed",
    left: `${startX - size / 2}px`,
    top: `${startY - size / 2}px`,
    width: `${size}px`,
    height: `${size}px`,
    borderRadius: "9999px",
    overflow: "hidden",
    pointerEvents: "none",
    zIndex: "90",
    border: "2px solid #ddaf36",
    backgroundColor: "#102d59",
    boxShadow: "0 10px 26px rgba(16, 45, 89, 0.35)",
    willChange: "transform, opacity",
  });

  if (imageUrl) {
    const img = document.createElement("img");
    img.src = imageUrl;
    img.alt = "";
    Object.assign(img.style, {
      width: "100%",
      height: "100%",
      objectFit: "cover",
      display: "block",
    });
    node.appendChild(img);
  } else {
    node.innerHTML =
      '<div style="width:100%;height:100%;display:grid;place-items:center;color:#ddaf36;font-weight:800;font-size:18px">+1</div>';
  }

  document.body.appendChild(node);

  const dx = targetX - startX;
  const dy = targetY - startY;
  const arcY = Math.min(-42, dy * 0.35 - 36);

  const anim = node.animate(
    [
      { transform: "translate3d(0, 0, 0) scale(1)", opacity: 1 },
      {
        transform: `translate3d(${dx * 0.45}px, ${arcY}px, 0) scale(0.88)`,
        opacity: 0.96,
        offset: 0.45,
      },
      { transform: `translate3d(${dx}px, ${dy}px, 0) scale(0.32)`, opacity: 0.2 },
    ],
    {
      duration: 460,
      easing: "cubic-bezier(0.22, 1, 0.36, 1)",
      fill: "forwards",
    },
  );

  const cleanup = () => {
    node.remove();
    window.dispatchEvent(new Event(CART_LANDED_EVENT));
  };
  anim.onfinish = cleanup;
  anim.oncancel = cleanup;
}
