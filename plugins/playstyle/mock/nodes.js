// Parsed value nodes (checker/static/lib/value.js) back to text.
export function nodeText(node) {
  if (node.type === 'word') return node.value;
  if (node.type === 'string') return `"${node.value}"`;
  if (node.type === 'comma') return ',';
  if (node.type === 'div') return '/';
  if (node.type === 'unresolved') return `var(--${node.name})`;
  return `${node.name}(${nodesText(node.args)})`;
}

export const nodesText = (nodes) =>
  nodes.map(nodeText).join(' ').replace(/ ,/g, ',');
