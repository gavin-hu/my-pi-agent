/**
 * Input modality, shared by every browser surface: whether the reader's last input was the
 * keyboard or a pointer.
 *
 * The page's ring rule reads this attribute, because `:focus-visible` alone cannot tell a
 * script focus after a keyboard shortcut from one after a click; the head bootstrap sets it
 * before the first paint so no first key sees a missing value.
 *
 * Value-only: the attribute name and the one bootstrap body the pages compose into
 * `THEME_JS`, served at the theme route.
 */

/** The attribute on `<html>`: `"keyboard"` or `"pointer"`. */
export const MODALITY_ATTR = "data-modality";

/**
 * Sets `data-modality="pointer"` at load, then follows the reader's input: a `keydown` makes
 * the page a keyboard one, and a pointer, mouse or touch down makes it a pointer one.
 */
export const INPUT_MODALITY_JS = String.raw`(function(){var root=document.documentElement;root.setAttribute("${MODALITY_ATTR}","pointer");function set(mode){if(root.getAttribute("${MODALITY_ATTR}")!==mode)root.setAttribute("${MODALITY_ATTR}",mode);}document.addEventListener("keydown",function(){set("keyboard");},true);function pointer(){set("pointer");}document.addEventListener("pointerdown",pointer,true);document.addEventListener("mousedown",pointer,true);document.addEventListener("touchstart",pointer,true);})();`;
