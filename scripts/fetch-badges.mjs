// One-time script. Downloads the Credly badge images, converts them to 240x240 WebP
// and writes them to assets/img/badges/. The build and CI never fetch from Credly.
import sharp from 'sharp';
import { mkdir, writeFile } from 'node:fs/promises';

const BADGES = [
  ['https://images.credly.com/images/0e284c3f-5164-4b21-8660-0d84737941bc/image.png', 'aws-solutions-architect-associate'],
  ['https://images.credly.com/images/4d4693bb-530e-4bca-9327-de07f3aa2348/image.png', 'aws-ai-practitioner'],
  ['https://images.credly.com/images/00634f82-b07f-4bbd-a6bb-53de397fc3a6/image.png', 'aws-cloud-practitioner'],
  ['https://images.credly.com/images/80d8a06a-c384-42bf-ad36-db81bce5adce/blob', 'comptia-security-plus-ce'],
  ['https://images.credly.com/images/a5e0f58e-77c2-452d-b81d-79981315f238/blob', 'aws-genai-technical-l200'],
  ['https://images.credly.com/images/97c269f6-c8d0-40bd-8cbc-5c7834dbbc91/blob', 'aws-ai-foundational-l100'],
];

await mkdir('assets/img/badges', { recursive: true });
let failed = 0;
for (const [url, name] of BADGES) {
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const input = Buffer.from(await res.arrayBuffer());
    // sharp detects the real format from the bytes, so extensionless /blob URLs work.
    const out = await sharp(input)
      .resize(240, 240, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .webp({ quality: 90 })
      .toBuffer();
    await writeFile(`assets/img/badges/${name}.webp`, out);
    console.log(`ok   ${name}.webp`);
  } catch (err) {
    failed++;
    console.error(`FAIL ${name}: ${err.message}`);
  }
}
process.exit(failed ? 1 : 0);
