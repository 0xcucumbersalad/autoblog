// Owner: appearance-ui agent. Thin, client-safe bridge to the theme engine (server/theme) for the
// Blog appearance page: everything here is pure, no I/O.
import type { BlogTheme } from "../../shared/theme";
import { GOOGLE_FONTS, MAX_FOOTER, MAX_NAV, buildGoogleFontsUrl, fontStack, resolveTheme, themeToCssVars as themeToCssText, validateOverrides } from "../theme";

export { GOOGLE_FONTS, MAX_FOOTER, MAX_NAV, fontStack, resolveTheme, validateOverrides };
export type { ValidateResult } from "../theme";
export { MAX_LABEL, MAX_LOGO_TEXT } from "../theme/sanitize";

/** Value stored in ThemeOverrides.headingFont/bodyFont for "System". Omit the field for "Same as my site". */
export const SYSTEM_FONT = "system-ui";

export function isCuratedFont(name: string | null | undefined): name is string {
  return !!name && GOOGLE_FONTS.includes(name);
}

/** Stylesheet URL for the curated Google Fonts among `families`, or null when none is curated. */
export function googleFontsHref(families: Array<string | null | undefined>): string | null {
  return buildGoogleFontsUrl(families.filter(isCuratedFont));
}

/** "--ab-bg:#fff;--ab-text:#111" -> { "--ab-bg": "#fff", ... } (splits on the first ":" so values may contain colons). */
export function parseCssVars(css: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const decl of css.split(";")) {
    const i = decl.indexOf(":");
    if (i < 0) continue;
    const k = decl.slice(0, i).trim();
    const v = decl.slice(i + 1).trim();
    if (k.startsWith("--") && v) out[k] = v;
  }
  return out;
}

/** The theme's CSS custom properties as a React `style`-compatible object. */
export function themeToCssVars(t: BlogTheme): Record<string, string> {
  return parseCssVars(themeToCssText(t));
}

/** Turns the engine's field-level validation messages into copy an owner can act on. */
export function friendlyThemeError(msg: string): string {
  const link = /^(nav|footer)(?:\[(\d+)\])?/.exec(msg);
  const where = link ? `${link[1] === "nav" ? "Header" : "Footer"} link${link[2] !== undefined ? ` ${Number(link[2]) + 1}` : "s"}` : "";
  if (link && /href/.test(msg)) return `${where} needs a full address starting with https://.`;
  if (link && /label is empty/.test(msg)) return `${where} needs a label.`;
  if (link && /label is longer than (\d+)/.test(msg)) return `${where}: labels can be up to ${/longer than (\d+)/.exec(msg)![1]} characters.`;
  if (link && /at most (\d+)/.test(msg)) return `You can add up to ${/at most (\d+)/.exec(msg)![1]} ${link[1] === "nav" ? "header" : "footer"} links.`;
  if (/^logoUrl/.test(msg)) return "The logo image needs a full address starting with https://.";
  if (/^logoText/.test(msg)) return "The text logo is too long.";
  if (/^(accent|background|text) /.test(msg)) return "Colors need to be hex values like #1f4fd1.";
  if (/^(headingFont|bodyFont)/.test(msg)) return "Pick a font from the list.";
  if (/^radius/.test(msg)) return "Pick square, soft or round corners.";
  if (/^layout/.test(msg)) return "Pick one of the templates.";
  if (/^template/.test(msg)) return "Pick one of the templates.";
  if (/^headerTone/.test(msg)) return "Pick a light, dark or brand color header.";
  if (/^logoPosition/.test(msg)) return "Pick a left or centered logo.";
  if (/^buttonVariant/.test(msg)) return "Pick filled, outline or pill buttons.";
  if (/^headingWeight/.test(msg)) return "Pick a heading weight between 400 and 800.";
  if (/^headingUppercase/.test(msg)) return "Turn uppercase headings on or off.";
  if (/^pageWidth/.test(msg)) return "Pick a narrow, normal or wide page.";
  if (/^density/.test(msg)) return "Pick compact, comfortable or airy spacing.";
  return "Some settings aren't valid. Check the form and try again.";
}
