// The comparison that says whether files are available. `found`: S3 name to SHA-256 of what is there now.
export function compare(manifest, found) {
  const missing = [], different = [], known = new Set();
  for (const d of manifest) {
    known.add(d.name);
    if (!found.has(d.name)) missing.push(d.id);
    else if (found.get(d.name) !== d.sha256) different.push(d.id);
  }
  const extra = [...found.keys()].filter((n) => !known.has(n)).length;
  return { missing, different, extra, available: manifest.length > 0 && missing.length + different.length + extra === 0 };
}
