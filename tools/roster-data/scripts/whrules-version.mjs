// PatchesView references both 995-*.js and mfm-1.7-*.js. Only labels.app identifies the latter.
export function whrulesVersion(mod) {
  const versions = [...mod.matchAll(/\.\/(\d+)-[A-Za-z0-9_-]+\.js/g)].map((m) => Number(m[1]));
  for (const match of mod.matchAll(/["']?labels["']?\s*:\s*\{[^{}]*?\bapp["']?\s*:\s*["'`]?(\d+)/g)) versions.push(Number(match[1]));
  if (!versions.length) throw new Error('в истории обновлений нет версий');
  return String(Math.max(...versions));
}
