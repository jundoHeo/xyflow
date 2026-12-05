import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd(),
  dist = path.join(root, 'dist');
let html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
html = html.replace(/<script\b([^>]*)src="([^"]+)"([^>]*)><\/script>/g, (_, before, src, after) => {
  if (!src.startsWith('./assets/')) throw new Error(`Unexpected external script: ${src}`);
  const content = fs.readFileSync(path.join(dist, src), 'utf8').replace(/<\/script/gi, '<\\/script');
  return `<script ${before.replace(/crossorigin(?:="[^"]*")?/g, '')} ${after}>${content}</script>`;
});
html = html.replace(/<link\b[^>]*rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/g, (_, href) => {
  if (!href.startsWith('./assets/')) throw new Error(`Unexpected external stylesheet: ${href}`);
  return `<style>${fs.readFileSync(path.join(dist, href), 'utf8').replace(/<\/style/gi, '<\\/style')}</style>`;
});
const notices = fs.readFileSync(path.join(dist, 'THIRD_PARTY_NOTICES.txt'), 'utf8');
const escaped = notices.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
html = html.replace('</body>', `<template id="third-party-notices"><pre>${escaped}</pre></template></body>`);
if (/(?:src|href)="\.\/assets\//.test(html)) throw new Error('Unbundled local asset reference remains');
fs.writeFileSync(path.join(dist, 'code-flow-map.html'), html);
console.log(`Standalone viewer: dist/code-flow-map.html (${Math.round(Buffer.byteLength(html) / 1024)} KiB).`);
