/** Tout passe par textContent : rien de ce que renvoie le service n'est interprété. */
export function element(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}
