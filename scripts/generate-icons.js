// Render the approved ordered-video artwork for the toolbar and store.
// Run from the repository root: node scripts/generate-icons.js
import { createCanvas, loadImage } from 'canvas';
import { copyFile, writeFile } from 'node:fs/promises';

const sizes = [16, 48, 128];

async function render(source, destination, size) {
  const image = await loadImage(source);
  const canvas = createCanvas(size, size);
  canvas.getContext('2d').drawImage(image, 0, 0, size, size);
  await writeFile(destination, canvas.toBuffer('image/png'));
}

for (const size of sizes) {
  await render('icons/icon.svg', `icons/icon${size}.png`, size);
  await render('icons/active/icon.svg', `icons/active/icon${size}.png`, size);
}
await copyFile('icons/icon128.png', 'icons/store128.png');
await copyFile('icons/icon128.png', 'docs/store/store-icon-128.png');
console.log('Generated toolbar and store icons.');
