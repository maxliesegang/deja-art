export interface Position {
  lat: number;
  lon: number;
}

/**
 * Rounds to 0.1 degrees, i.e. a cell of about 7 by 11 km in Central Europe.
 * Only this value ever leaves the device.
 */
export function coarsen({ lat, lon }: Position): Position {
  const round = (n: number) => Math.round(n * 10) / 10;
  return { lat: round(lat), lon: round(lon) };
}

/** Upper bound for the error introduced by `coarsen` (half a cell diagonal at the equator). */
export const COARSENING_ERROR_KM = 8;

export function distanceKm(a: Position, b: Position): number {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}
