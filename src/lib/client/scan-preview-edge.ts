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

export function scanPreviewHeight(image: HTMLImageElement): number {
  const { naturalWidth, naturalHeight } = image;
  const scale = Math.min(1, 360 / naturalWidth, 800 / naturalHeight);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(naturalWidth * scale);
  canvas.height = Math.round(naturalHeight * scale);
  if (canvas.width < 100 || canvas.height < 100) return naturalHeight;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return naturalHeight;

  try {
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    const edge = findScanBottomEdge(pixels, canvas.width, canvas.height);
    return edge === canvas.height ? naturalHeight : Math.floor(edge * naturalHeight / canvas.height);
  } catch {
    return naturalHeight;
  }
}
