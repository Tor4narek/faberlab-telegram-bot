// Web Mercator coordinates, shared by the map editor and its tests.
export const MAX_LATITUDE = 85.05112878;
export const TILE_SIZE = 256;
const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
const wrap = (n, size) => ((n % size) + size) % size;

export function mapPoint(latitude, longitude, zoom) {
  const size = TILE_SIZE * 2 ** zoom;
  const sin = Math.sin(clamp(latitude, -MAX_LATITUDE, MAX_LATITUDE) * Math.PI / 180);
  return { x: (longitude + 180) / 360 * size, y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * size };
}

export function mapCoordinates(x, y, zoom) {
  const size = TILE_SIZE * 2 ** zoom;
  const longitude = wrap(x, size) / size * 360 - 180;
  const latitude = Math.atan(Math.sinh(Math.PI * (1 - 2 * clamp(y, 0, size) / size))) * 180 / Math.PI;
  return { latitude: +latitude.toFixed(5), longitude: +longitude.toFixed(5) };
}

export function mapTiles(latitude, longitude, zoom, width, height) {
  if (![latitude, longitude, zoom, width, height].every(Number.isFinite) || width <= 0 || height <= 0) return [];
  const tileZoom = clamp(Math.floor(zoom), 0, 19), scale = 2 ** (zoom - tileZoom);
  const size = TILE_SIZE * scale, n = 2 ** tileZoom;
  const point = mapPoint(latitude, longitude, zoom), left = point.x - width / 2, top = point.y - height / 2;
  const tiles = [];
  for (let y = Math.floor(top / size); y <= Math.floor((top + height) / size); y++) {
    if (y < 0 || y >= n) continue;
    for (let x = Math.floor(left / size); x <= Math.floor((left + width) / size); x++) {
      tiles.push({ key: `${tileZoom}/${x}/${y}`, z: tileZoom, x: wrap(x, n), y, left: x * size - left, top: y * size - top, size });
    }
  }
  return tiles;
}
