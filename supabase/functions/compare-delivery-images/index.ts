import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import jpeg from 'npm:jpeg-js@0.4.4';
import { decode as decodePng } from 'npm:fast-png@6.2.0';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const GRID_SIZE = 32;

interface RgbaImage {
  width: number;
  height: number;
  data: Uint8Array;
}

function decodeImageBytes(bytes: Uint8Array): RgbaImage {
  // JPEG magic bytes: FF D8 FF
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    const decoded = jpeg.decode(bytes, { useTArray: true });
    return {
      width: decoded.width,
      height: decoded.height,
      data: new Uint8Array(decoded.data),
    };
  }

  // PNG magic bytes: 89 50 4E 47
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    const decoded = decodePng(bytes);
    const totalPixels = decoded.width * decoded.height;
    const rgba = new Uint8Array(totalPixels * 4);
    const channels = decoded.channels;
    const src = decoded.data;

    for (let i = 0; i < totalPixels; i++) {
      if (channels === 4) {
        rgba[i * 4] = src[i * 4];
        rgba[i * 4 + 1] = src[i * 4 + 1];
        rgba[i * 4 + 2] = src[i * 4 + 2];
        rgba[i * 4 + 3] = src[i * 4 + 3];
      } else if (channels === 3) {
        rgba[i * 4] = src[i * 3];
        rgba[i * 4 + 1] = src[i * 3 + 1];
        rgba[i * 4 + 2] = src[i * 3 + 2];
        rgba[i * 4 + 3] = 255;
      } else {
        const v = src[i * channels];
        rgba[i * 4] = v;
        rgba[i * 4 + 1] = v;
        rgba[i * 4 + 2] = v;
        rgba[i * 4 + 3] = 255;
      }
    }

    return {
      width: decoded.width,
      height: decoded.height,
      data: rgba,
    };
  }

  throw new Error('Unsupported image format for comparison. Upload JPEG or PNG images.');
}

function resizeRgbaBilinear(src: RgbaImage, targetW: number, targetH: number): Uint8Array {
  const dst = new Uint8Array(targetW * targetH * 4);
  const xRatio = src.width / targetW;
  const yRatio = src.height / targetH;

  for (let y = 0; y < targetH; y++) {
    const srcY = Math.min(src.height - 1, (y + 0.5) * yRatio - 0.5);
    const y0 = Math.max(0, Math.floor(srcY));
    const y1 = Math.min(src.height - 1, y0 + 1);
    const dy = Math.max(0, srcY - y0);

    for (let x = 0; x < targetW; x++) {
      const srcX = Math.min(src.width - 1, (x + 0.5) * xRatio - 0.5);
      const x0 = Math.max(0, Math.floor(srcX));
      const x1 = Math.min(src.width - 1, x0 + 1);
      const dx = Math.max(0, srcX - x0);

      const idx00 = (y0 * src.width + x0) * 4;
      const idx10 = (y0 * src.width + x1) * 4;
      const idx01 = (y1 * src.width + x0) * 4;
      const idx11 = (y1 * src.width + x1) * 4;
      const outIdx = (y * targetW + x) * 4;

      for (let c = 0; c < 4; c++) {
        const top = src.data[idx00 + c] * (1 - dx) + src.data[idx10 + c] * dx;
        const bottom = src.data[idx01 + c] * (1 - dx) + src.data[idx11 + c] * dx;
        dst[outIdx + c] = Math.round(top * (1 - dy) + bottom * dy);
      }
    }
  }
  return dst;
}

function rgbToHsv(r: number, g: number, b: number): [number, number, number] {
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

function extractColorHistogram(pixels: Uint8Array): Float64Array {
  // 8 hue bins x 3 sat bins x 3 value bins = 72 bins
  const bins = new Float64Array(72);
  const total = GRID_SIZE * GRID_SIZE;
  for (let i = 0; i < total; i++) {
    const r = pixels[i * 4];
    const g = pixels[i * 4 + 1];
    const b = pixels[i * 4 + 2];
    const [h, s, v] = rgbToHsv(r, g, b);
    const hBin = Math.min(7, Math.floor((h / 360) * 8));
    const sBin = Math.min(2, Math.floor(s * 3));
    const vBin = Math.min(2, Math.floor(v * 3));
    bins[hBin * 9 + sBin * 3 + vBin] += 1 / total;
  }
  return bins;
}

function computeBhattacharyyaSimilarity(h1: Float64Array, h2: Float64Array): number {
  let bc = 0;
  for (let i = 0; i < h1.length; i++) {
    bc += Math.sqrt(h1[i] * h2[i]);
  }
  return Math.max(0, Math.min(1, bc));
}

function computePatchColorAndLayoutSimilarity(p1: Uint8Array, p2: Uint8Array): number {
  // 4x4 spatial regions (8x8 pixels each) comparing mean RGB and luminance variance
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

function toGrayscale(pixels: Uint8Array): Float64Array {
  const gray = new Float64Array(GRID_SIZE * GRID_SIZE);
  for (let i = 0; i < gray.length; i++) {
    const idx = i * 4;
    gray[i] = 0.299 * pixels[idx] + 0.587 * pixels[idx + 1] + 0.114 * pixels[idx + 2];
  }
  return gray;
}

function computeStructureSimilarity(g1: Float64Array, g2: Float64Array): number {
  // Normalized luminance correlation + gradient energy similarity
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

  // Gradient magnitude distribution similarity (packaging & container edges)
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

function compareImages(riderBytes: Uint8Array, ngoBytes: Uint8Array) {
  const riderImg = decodeImageBytes(riderBytes);
  const ngoImg = decodeImageBytes(ngoBytes);

  const riderPixels = resizeRgbaBilinear(riderImg, GRID_SIZE, GRID_SIZE);
  const ngoPixels = resizeRgbaBilinear(ngoImg, GRID_SIZE, GRID_SIZE);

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

  return {
    similarityScore,
    details: {
      algorithm: 'foodbridge-cv-v1',
      color_appearance_score: Math.round(colorHistogramScore * 10000) / 100,
      spatial_container_score: Math.round(spatialAppearanceScore * 10000) / 100,
      structure_texture_score: Math.round(structureTextureScore * 10000) / 100,
    },
  };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const authHeader = req.headers.get('Authorization') || '';

    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const adminClient = createClient(supabaseUrl, serviceRoleKey);

    const {
      data: { user },
      error: authErr,
    } = await userClient.auth.getUser();

    if (authErr || !user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const body = await req.json();
    const deliveryId = body?.delivery_id;
    if (!deliveryId) {
      return new Response(JSON.stringify({ error: 'delivery_id is required.' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const { data: task, error: taskErr } = await adminClient
      .from('delivery_tasks')
      .select('*')
      .eq('id', deliveryId)
      .single();

    if (taskErr || !task) {
      return new Response(JSON.stringify({ error: 'Delivery task not found.' }), {
        status: 404,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const { data: callerProfile } = await adminClient
      .from('profiles')
      .select('role')
      .eq('id', user.id)
      .single();

    const isAdmin = callerProfile?.role === 'admin';
    if (!isAdmin && task.ngo_id !== user.id) {
      return new Response(
        JSON.stringify({ error: 'Only the assigned NGO or an Admin can trigger image comparison.' }),
        {
          status: 403,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }

    if (!task.rider_photo_path || !task.ngo_photo_path) {
      return new Response(
        JSON.stringify({ error: 'Both Riding Saviour and NGO photographs must be uploaded first.' }),
        {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }

    if (['Matched', 'Review Required', 'Manually Approved', 'Rejected'].includes(task.image_comparison_status)) {
      return new Response(JSON.stringify({ delivery: task, alreadyProcessed: true }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const [{ data: riderBlob, error: riderDlErr }, { data: ngoBlob, error: ngoDlErr }] =
      await Promise.all([
        adminClient.storage.from('delivery-verification').download(task.rider_photo_path),
        adminClient.storage.from('delivery-verification').download(task.ngo_photo_path),
      ]);

    if (riderDlErr || !riderBlob || ngoDlErr || !ngoBlob) {
      throw new Error('Could not download delivery verification images from private storage.');
    }

    const [riderBytes, ngoBytes] = await Promise.all([
      riderBlob.arrayBuffer().then((b) => new Uint8Array(b)),
      ngoBlob.arrayBuffer().then((b) => new Uint8Array(b)),
    ]);

    const { data: settingsRow } = await adminClient
      .from('verification_settings')
      .select('similarity_threshold')
      .eq('id', 1)
      .maybeSingle();

    const envThreshold = Number(Deno.env.get('SIMILARITY_THRESHOLD'));
    const threshold = Number.isFinite(envThreshold) && envThreshold > 0
      ? envThreshold
      : Number(settingsRow?.similarity_threshold ?? 70);

    const comparison = compareImages(riderBytes, ngoBytes);
    const reviewFloor = Math.max(25, threshold - 25);
    let outcome: 'Matched' | 'Review Required' | 'Not Matched' = 'Not Matched';
    if (comparison.similarityScore >= threshold) {
      outcome = 'Matched';
    } else if (comparison.similarityScore >= reviewFloor) {
      outcome = 'Review Required';
    }
    const passed = outcome === 'Matched';

    const { data: updatedTask, error: rpcErr } = await adminClient.rpc(
      'complete_delivery_image_comparison',
      {
        p_delivery_id: deliveryId,
        p_similarity_score: comparison.similarityScore,
        p_passed: passed,
        p_details: {
          ...comparison.details,
          threshold_used: threshold,
          review_floor_used: reviewFloor,
          outcome,
        },
        p_outcome: outcome,
      }
    );

    if (rpcErr) throw rpcErr;

    return new Response(JSON.stringify({ delivery: updatedTask, passed, outcome }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'Comparison failed.' }),
      {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    );
  }
});
