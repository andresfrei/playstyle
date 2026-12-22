// A stand-in for the canvas's runtime, which is not ours to commit. It imitates only what the
// renderer relies on: holes, imports, a logic class, and how it reports each failure, and what
// it keeps quiet about (holes in attributes, `sc-if` and `sc-for`).
class DCLogic {}

addEventListener('DOMContentLoaded', async () => {
  const source = document.querySelector('x-dc');
  const script = document.querySelector('script[data-dc-script]');
  const name = location.pathname.split('/').pop().replace('.dc.html', '');
  const root = document.createElement('div');
  root.append(...source.childNodes);
  let values = {};
  let logic;
  try {
    const Component = new Function('DCLogic', `${script?.textContent}; return Component;`)(DCLogic);
    logic = new Component();
    values = logic.renderVals?.() ?? {};
  } catch (error) {
    console.error(error);
    const box = document.createElement('div');
    box.className = 'sc-logic-error';
    box.textContent = `${name}.renderVals(): ${error.message}`;
    root.prepend(box);
  }
  for (const block of root.querySelectorAll('sc-if, sc-for')) {
    const hole = block.getAttribute(block.matches('sc-if') ? 'value' : 'list');
    if (values[hole.replace(/[{}\s]/g, '')]) block.replaceWith(...block.childNodes);
    else block.remove();
  }
  const fill = (text, unresolved) =>
    text.replace(/\{\{\s*(.*?)\s*\}\}/g, (_, hole) => {
      if (hole in values) return values[hole];
      unresolved?.(hole);
      return '';
    });
  const warn = (hole) =>
    console.warn(`[dc-runtime] ${name}: {{ ${hole} }} never resolved — rendered as empty`);
  const texts = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) texts.currentNode.data = fill(texts.currentNode.data, warn);
  for (const element of root.querySelectorAll('*')) {
    for (const { name: attribute, value } of [...element.attributes]) {
      if (value.includes('{{')) element.setAttribute(attribute, fill(value));
    }
  }
  source.replaceWith(root);
  try {
    logic?.componentDidMount?.();
  } catch (error) {
    console.error(error);
  }
  for (const tag of root.querySelectorAll('dc-import')) {
    const child = tag.getAttribute('name');
    const response = await fetch(`./${child}.dc.html`);
    if (response.ok) {
      const parsed = new DOMParser().parseFromString(await response.text(), 'text/html');
      tag.append(...parsed.querySelector('x-dc').childNodes);
    } else {
      console.error(`[dc-runtime] sibling fetch for "${child}" failed: ${response.status}`);
      tag.innerHTML = `<div class="sc-placeholder" title="${child}"></div>`;
    }
  }
});
