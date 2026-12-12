const GRID_SIZE = 32;
export const MAX_VERIFICATION_IMAGE_BYTES = 5 * 1024 * 1024;
export const ALLOWED_VERIFICATION_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
];

export function validateVerificationImage(fileOrBlob) {
  if (!fileOrBlob) {
    throw new Error('Please capture a photograph before submitting.');
  }
  const type = fileOrBlob.type || 'image/jpeg';
  if (!ALLOWED_VERIFICATION_MIME_TYPES.includes(type)) {
    throw new Error('Only JPEG, PNG, or WebP photographs are allowed.');
  }
  if (fileOrBlob.size > MAX_VERIFICATION_IMAGE_BYTES) {
    throw new Error('Photograph must be 5 MB or smaller.');
  }
}

function loadScaledRgbaPixels(imageSrc) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = GRID_SIZE;
        canvas.height = GRID_SIZE;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, GRID_SIZE, GRID_SIZE);
        const { data } = ctx.getImageData(0, 0, GRID_SIZE, GRID_SIZE);
        resolve(new Uint8Array(data));
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = () => reject(new Error('Could not decode photograph for comparison.'));
    img.src = imageSrc;
  });
}

function rgbToHsv(r, g, b) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;

  let h = 0;
  if (d !== 0) {
    if (max === rn) h = ((gn - bn) / d) % 6;
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }

  const s = max === 0 ? 0 : d / max;
  const v = max;
  return [h, s, v];
}

function extractColorHistogram(pixels) {
  const bins = new Float64Array(72);
  const total = GRID_SIZE * GRID_SIZE;
  for (let i = 0; i < total; i++) {
    const [h, s, v] = rgbToHsv(pixels[i * 4], pixels[i * 4 + 1], pixels[i * 4 + 2]);
    const hBin = Math.min(7, Math.floor((h / 360) * 8));
    const sBin = Math.min(2, Math.floor(s * 3));
    const vBin = Math.min(2, Math.floor(v * 3));
    bins[hBin * 9 + sBin * 3 + vBin] += 1 / total;
  }
  return bins;
}

function computeBhattacharyyaSimilarity(h1, h2) {
  let bc = 0;
  for (let i = 0; i < h1.length; i++) {
    bc += Math.sqrt(h1[i] * h2[i]);
  }
  return Math.max(0, Math.min(1, bc));
}

function computePatchColorAndLayoutSimilarity(p1, p2) {
  const patches = 4;
  const patchSize = GRID_SIZE / patches;
  let totalSim = 0;

  for (let py = 0; py < patches; py++) {
    for (let px = 0; px < patches; px++) {
      let r1 = 0, g1 = 0, b1 = 0;
      let r2 = 0, g2 = 0, b2 = 0;
      const count = patchSize * patchSize;

      for (let y = py * patchSize; y < (py + 1) * patchSize; y++) {
        for (let x = px * patchSize; x < (px + 1) * patchSize; x++) {
          const idx = (y * GRID_SIZE + x) * 4;
          r1 += p1[idx];
          g1 += p1[idx + 1];
          b1 += p1[idx + 2];
          r2 += p2[idx];
          g2 += p2[idx + 1];
          b2 += p2[idx + 2];
        }
      }

      const dr = (r1 - r2) / (count * 255);
      const dg = (g1 - g2) / (count * 255);
      const db = (b1 - b2) / (count * 255);
      const dist = Math.sqrt((dr * dr + dg * dg + db * db) / 3);
      totalSim += Math.max(0, 1 - dist * 1.6);
    }
  }

  return totalSim / (patches * patches);
}

function toGrayscale(pixels) {
  const gray = new Float64Array(GRID_SIZE * GRID_SIZE);
  for (let i = 0; i < gray.length; i++) {
    const idx = i * 4;
    gray[i] = 0.299 * pixels[idx] + 0.587 * pixels[idx + 1] + 0.114 * pixels[idx + 2];
  }
  return gray;
}

function computeStructureSimilarity(g1, g2) {
  let mean1 = 0, mean2 = 0;
  for (let i = 0; i < g1.length; i++) {
    mean1 += g1[i];
    mean2 += g2[i];
  }
  mean1 /= g1.length;
  mean2 /= g2.length;

  let num = 0, den1 = 0, den2 = 0;
  for (let i = 0; i < g1.length; i++) {
    const d1 = g1[i] - mean1;
    const d2 = g2[i] - mean2;
    num += d1 * d2;
    den1 += d1 * d1;
    den2 += d2 * d2;
  }

  const corr = den1 > 0 && den2 > 0 ? num / Math.sqrt(den1 * den2) : 0;
  const normalizedCorr = Math.max(0, Math.min(1, (corr + 1) / 2));

  let edge1 = 0, edge2 = 0, edgeDiff = 0;
  for (let y = 0; y < GRID_SIZE - 1; y++) {
    for (let x = 0; x < GRID_SIZE - 1; x++) {
      const idx = y * GRID_SIZE + x;
      const gx1 = Math.abs(g1[idx + 1] - g1[idx]) + Math.abs(g1[idx + GRID_SIZE] - g1[idx]);
      const gx2 = Math.abs(g2[idx + 1] - g2[idx]) + Math.abs(g2[idx + GRID_SIZE] - g2[idx]);
      edge1 += gx1;
      edge2 += gx2;
      edgeDiff += Math.abs(gx1 - gx2);
    }
  }
  const edgeDenom = Math.max(1, edge1 + edge2);
  const edgeSim = Math.max(0, 1 - edgeDiff / edgeDenom);

  return 0.55 * normalizedCorr + 0.45 * edgeSim;
}

export async function compareDeliveryImagesClient(riderImageSrc, ngoImageSrc, threshold = 70) {
  const [riderPixels, ngoPixels] = await Promise.all([
    loadScaledRgbaPixels(riderImageSrc),
    loadScaledRgbaPixels(ngoImageSrc),
  ]);

  const colorHistogramScore = computeBhattacharyyaSimilarity(
    extractColorHistogram(riderPixels),
    extractColorHistogram(ngoPixels)
  );
  const spatialAppearanceScore = computePatchColorAndLayoutSimilarity(riderPixels, ngoPixels);
  const structureTextureScore = computeStructureSimilarity(
    toGrayscale(riderPixels),
    toGrayscale(ngoPixels)
  );

  const combined =
    0.4 * colorHistogramScore +
    0.35 * spatialAppearanceScore +
    0.25 * structureTextureScore;

  const similarityScore = Math.round(Math.max(0, Math.min(100, combined * 100)) * 100) / 100;
  const passed = similarityScore >= Number(threshold || 70);

  return {
    similarityScore,
    passed,
    details: {
      algorithm: 'foodbridge-cv-v1',
      color_appearance_score: Math.round(colorHistogramScore * 10000) / 100,
      spatial_container_score: Math.round(spatialAppearanceScore * 10000) / 100,
      structure_texture_score: Math.round(structureTextureScore * 10000) / 100,
      threshold_used: Number(threshold || 70),
    },
  };
}
