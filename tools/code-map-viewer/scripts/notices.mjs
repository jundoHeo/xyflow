import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'));
const packages = Object.entries(lock.packages).filter(([key, value]) => key && !value.dev && !value.optional);
const sections = [
  'THIRD-PARTY NOTICES\nCode Flow Map Viewer\n\nDependencies and accompanying type definitions for this local viewer. The original license texts follow.\n',
];
const manifest = [];
for (const [relative, entry] of packages) {
  const folder = path.join(root, relative);
  const pkg = JSON.parse(fs.readFileSync(path.join(folder, 'package.json'), 'utf8'));
  const candidates = fs
    .readdirSync(folder)
    .filter(
      (name) => /^(licen[cs]e|copying|notice)(\.|$)/i.test(name) && fs.statSync(path.join(folder, name)).isFile()
    );
  // This release omits LICENSE from its npm package but references its repository's root LICENSE.
  // Preserve the exact upstream file at npm's gitHead, rather than inventing a license notice.
  const fallback =
    pkg.name === 'react-compiler-runtime' && pkg.version === '1.0.0'
      ? {
          file: 'scripts/license-fallbacks/react-compiler-runtime-1.0.0.txt',
          source: 'https://github.com/facebook/react/blob/5c15c1cd3442f28044217703b5625f98c40042ee/LICENSE',
        }
      : null;
  if (!candidates.length && !fallback) throw new Error(`License text missing for ${pkg.name}@${pkg.version}`);
  sections.push(`\n${'='.repeat(72)}\n${pkg.name}@${pkg.version}\nDeclared license: ${pkg.license || 'See below'}\n`);
  for (const file of candidates.sort())
    sections.push(`\n[${file}]\n${fs.readFileSync(path.join(folder, file), 'utf8')}\n`);
  if (!candidates.length && fallback)
    sections.push(
      `\n[Original repository LICENSE at package gitHead]\n${fallback.source}\n${fs.readFileSync(path.join(root, fallback.file), 'utf8')}\n`
    );
  manifest.push({
    name: pkg.name,
    version: pkg.version,
    license: pkg.license,
    files: candidates,
    ...(!candidates.length && fallback ? { upstreamSource: fallback.source } : {}),
  });
}
fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
fs.writeFileSync(path.join(root, 'dist', 'THIRD_PARTY_NOTICES.txt'), sections.join('\n'));
fs.writeFileSync(path.join(root, 'dist', 'dependency-licenses.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(`Collected original license/notice texts for ${packages.length} runtime packages.`);
