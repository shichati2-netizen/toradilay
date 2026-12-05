// Look for a nearly full-width, thin scanner edge followed by a blank strip.
export function findScanBottomEdge(pixels: Uint8ClampedArray, width: number, height: number): number {
  if (width < 100 || height < 100) return height;
  const luminance = (x: number, y: number) => {
    const i = (y * width + x) * 4;
    return (3 * pixels[i] + 6 * pixels[i + 1] + pixels[i + 2]) / 10;
  };
  const left = Math.floor(width * 0.035);
  const right = Math.ceil(width * 0.965);
  const firstRow = Math.floor(height * 0.74);
  const lastRow = Math.floor(height * 0.94);
  const radius = Math.max(2, Math.round(height * 0.004));
  const margin = Math.max(5, radius * 3);
  const sideMargin = Math.max(1, Math.floor(width * 0.01));

  for (let y = lastRow; y >= firstRow; y--) {
    const matches = Array<number>(8).fill(0);
    const samples = Array<number>(8).fill(0);
    for (let x = left; x < right; x += 2) {
      const segment = Math.floor((x - left) * 8 / (right - left));
      const above = luminance(x, y - margin);
      const below = luminance(x, y + margin);
      samples[segment]++;
      if (above < 225 || below < 235) continue;
      let darkest = 255;
      for (let line = y - radius; line <= y + radius; line++) {
        darkest = Math.min(darkest, luminance(x, line));
      }
      if (darkest >= 150 && darkest <= Math.min(above, below) - 19) matches[segment]++;
    }
    if (matches.some((count, segment) => count < samples[segment] * 0.78)) continue;

    for (let line = y + margin; line < height; line++) {
      for (let x = sideMargin; x < width - sideMargin; x++) {
        if (luminance(x, line) < 224) return height;
      }
    }
    return y - 2 * radius - 1;
  }
  return height;
}

// An exposed strip can be above the page when the scanner feeds it in reverse.
export function findScanTopEdge(pixels: Uint8ClampedArray, width: number, height: number): number {
  if (width < 100 || height < 100) return 0;
  const left = Math.ceil(width * 0.05);
  const right = width - left;
  const span = right - left;
  const brightness = (x: number, y: number) => {
    const i = (y * width + x) * 4;
    return (3 * pixels[i] + 6 * pixels[i + 1] + pixels[i + 2]) / 10;
  };
  const fractionBelow = (row: number, threshold: number) => {
    let count = 0;
    for (let x = left; x < right; x++) {
      if (brightness(x, row) < threshold) count++;
    }
    return count / span;
  };
  const seamRadius = Math.max(2, Math.round(height * 0.006));
  let seam = -1;
  for (let row = 0; row < height * 0.21; row++) {
    if (fractionBelow(row, 244) < 0.025) continue;
    // Actual content near the top can be text, a logo, or a ruled line. Require
    // both a predominantly white lead-in and a thin, nearly full-width seam.
    if (row < height * 0.035) return 0;
    const center = row + seamRadius;
    let matched = 0;
    for (let x = left; x < right; x++) {
      let darkest = 255;
      for (let y = row; y <= center + seamRadius; y++) darkest = Math.min(darkest, brightness(x, y));
      if (darkest < 230) matched++;
    }
    if (matched / span > 0.8 && fractionBelow(center + seamRadius + 2, 244) < 0.08) seam = center;
    break;
  }
  if (seam < 0) return 0;

  const last = Math.min(Math.floor(height * 0.23), seam + Math.ceil(height * 0.07));
  const run = Math.max(6, Math.round(height * 0.018));
  for (let row = seam + seamRadius + 2; row < last; row++) {
    if (fractionBelow(row, 245) < 0.65) continue;
    let paperRows = 0;
    for (let y = row; y < row + run; y++) {
      if (fractionBelow(y, 244) >= 0.75) paperRows++;
    }
    if (paperRows >= run * 0.8) return Math.max(seam + seamRadius + 1, row - seamRadius);
  }
  return 0;
}

export function scanPreviewBounds(image: HTMLImageElement): { start: number; end: number } {
  const full = { start: 0, end: 1 };
  const { naturalWidth, naturalHeight } = image;
  const scale = Math.min(1, 360 / naturalWidth, 800 / naturalHeight);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(naturalWidth * scale);
  canvas.height = Math.round(naturalHeight * scale);
  if (canvas.width < 100 || canvas.height < 100) return full;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return full;

  try {
    const { width, height } = canvas;
    context.drawImage(image, 0, 0, width, height);
    const pixels = context.getImageData(0, 0, width, height).data;
    const top = findScanTopEdge(pixels, width, height);
    const bottom = findScanBottomEdge(pixels, width, height);
    if ((bottom - top) / height < 0.7) return full;
    return { start: top / height, end: bottom / height };
  } catch {
    return full;
  }
}
