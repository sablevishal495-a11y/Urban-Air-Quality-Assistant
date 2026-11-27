/**
 * Small DOM helpers. All text goes through textContent, never innerHTML,
 * so model output and user input cannot inject markup.
 */

/**
 * @param {string} tag
 * @param {string | null} [className]
 * @param {unknown} [text]
 */
export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

/** @param {number} n @param {number} [digits=0] */
export function fmt(n, digits = 0) {
  return Number(n).toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

/**
 * @param {HTMLSelectElement} select
 * @param {Record<string, string>} options
 * @param {string} selected
 */
export function fillSelect(select, options, selected) {
  select.replaceChildren(
    ...Object.entries(options).map(([value, label]) => {
      const o = el('option', null, label);
      o.value = value;
      o.selected = value === String(selected);
      return o;
    }),
  );
}
