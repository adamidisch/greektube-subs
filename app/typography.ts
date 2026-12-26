import type { CSSProperties } from "react";

export const uiFonts = ["System UI", "Inter", "Roboto", "Open Sans", "Noto Sans"] as const;
export const captionFonts = [...uiFonts, "Arial", "Noto Serif"] as const;
export type Typography = {
  appFont?: typeof uiFonts[number];
  subtitleFont?: typeof captionFonts[number];
  subtitleWeight?: 400 | 500 | 600 | 700;
  subtitleColor?: "white" | "yellow" | "mint" | "sky";
  subtitleBackground?: "black" | "navy" | "plum";
  subtitleShadow?: boolean;
  subtitleLeading?: number;
};

const system = 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
const families = {
  "System UI": system, Inter: "var(--gt-inter, sans-serif)", Roboto: "var(--gt-roboto, sans-serif)",
  "Open Sans": "var(--gt-open, sans-serif)", "Noto Sans": "var(--gt-noto, sans-serif)",
  Arial: "Arial, Helvetica, sans-serif", "Noto Serif": "var(--gt-serif, serif)"
};
const colors = { white: "#fff", yellow: "#ffe38a", mint: "#a9f6d2", sky: "#bce4ff" };
const backgrounds = { black: "0,0,0", navy: "8,22,47", plum: "39,17,48" };

export function applyAppFont(font: Typography["appFont"]) {
  const style = document.body.style;
  style.setProperty("--font-ui", font && uiFonts.includes(font) ? families[font] : system);
  return () => { style.removeProperty("--font-ui"); };
}

// Both surfaces use the browser's actual glyph widths, including after a font swap.
export function captionStyle(s: Typography & {subtitleSize:number;opacity:number}) {
  const font = s.subtitleFont;
  return {
    "--subtitle-size": s.subtitleSize + "px",
    "--gt-face": font && captionFonts.includes(font) ? families[font] : system,
    "--gt-weight": s.subtitleWeight ?? 600,
    "--gt-leading": Math.min(1.6, Math.max(1.1, s.subtitleLeading ?? 1.25)),
    "--gt-ink": colors[s.subtitleColor ?? "white"],
    "--gt-bg": `rgba(${backgrounds[s.subtitleBackground ?? "black"]},${s.opacity})`,
    "--gt-shadow": s.subtitleShadow === false ? "none" : "0 1px 3px #000b",
  } as CSSProperties;
}
