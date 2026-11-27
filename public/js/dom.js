/**
 * Small DOM helpers. All text goes through textContent, never innerHTML,
 * so model output and user input cannot inject markup.
 */

/**
 * @template {keyof HTMLElementTagNameMap} K
 * @param {K} tag
 * @param {string | null} [className]
 * @param {unknown} [text]
 * @returns {HTMLElementTagNameMap[K]}
 */
export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

/**
 * Look up an element that the page is known to contain.
 * @param {string} id
 * @returns {HTMLElement}
 */
export function byId(id) {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing element #${id}`);
  return node;
}

/** @param {string} id @returns {HTMLInputElement} */
export const inputById = (id) => /** @type {HTMLInputElement} */ (byId(id));
/** @param {string} id @returns {HTMLSelectElement} */
export const selectById = (id) => /** @type {HTMLSelectElement} */ (byId(id));
/** @param {string} id @returns {HTMLTextAreaElement} */
export const textareaById = (id) => /** @type {HTMLTextAreaElement} */ (byId(id));
/** @param {string} id @returns {HTMLButtonElement} */
export const buttonById = (id) => /** @type {HTMLButtonElement} */ (byId(id));

/** @param {number} n @param {number} [digits=0] */
export function fmt(n, digits = 0) {
  return Number(n).toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

/**
 * @param {HTMLSelectElement} select
 * @param {Readonly<Record<string, string>>} options  value → label
 * @param {string} selected
 */
export function fillSelect(select, options, selected) {
  select.replaceChildren(
    ...Object.entries(options).map(([value, label]) => {
      const option = el('option', null, label);
      option.value = value;
      option.selected = value === String(selected);
      return option;
    }),
  );
}

/**
 * Show or clear a message in an element that is hidden when empty.
 * @param {HTMLElement} node
 * @param {string} message
 */
export function setMessage(node, message) {
  node.textContent = message;
  node.hidden = !message;
}
