import { LatLon } from './types';

export function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const phi1 = toRad(lat1);
  const phi2 = toRad(lat2);
  const dPhi = toRad(lat2 - lat1);
  const dLambda = toRad(lon2 - lon1);
  const a =
    Math.sin(dPhi / 2) * Math.sin(dPhi / 2) +
    Math.cos(phi1) * Math.cos(phi2) * Math.sin(dLambda / 2) * Math.sin(dLambda / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function estimateWalkSeconds(distanceM: number, speedMps = 1.25): number {
  return Math.max(15, Math.round(distanceM / speedMps));
}

export function boundingBox(lat: number, lon: number, radiusM: number) {
  const dLat = radiusM / 111320;
  const cosLat = Math.max(0.2, Math.cos((lat * Math.PI) / 180));
  const dLon = radiusM / (111320 * cosLat);
  return {
    minLat: lat - dLat,
    maxLat: lat + dLat,
    minLon: lon - dLon,
    maxLon: lon + dLon,
  };
}

export function foldTurkish(input: string): string {
  const map: Record<string, string> = {
    ç: 'c', Ç: 'c',
    ğ: 'g', Ğ: 'g',
    ı: 'i', I: 'i',
    İ: 'i', i: 'i',
    ö: 'o', Ö: 'o',
    ş: 's', Ş: 's',
    ü: 'u', Ü: 'u',
  };
  return input
    .split('')
    .map((ch) => map[ch] ?? ch)
    .join('')
    .toLowerCase();
}

export function decodePolyline(encoded: string): LatLon[] {
  if (!encoded) return [];
  const points: LatLon[] = [];
  let index = 0;
  let lat = 0;
  let lon = 0;

  while (index < encoded.length) {
    let shift = 0;
    let result = 0;
    let byte: number;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < encoded.length);
    const dLat = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
    lat += dLat;

    shift = 0;
    result = 0;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < encoded.length);
    const dLon = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
    lon += dLon;

    points.push({ lat: lat / 1e5, lon: lon / 1e5 });
  }
  return points;
}

export function slicePolylineBetween(
  shapeCoords: LatLon[],
  fallbackStops: LatLon[],
  from: LatLon,
  to: LatLon,
): LatLon[] {
  if (shapeCoords.length < 2) {
    return fallbackStops;
  }
  let bestStartIdx = 0;
  let bestStartDist = Infinity;
  for (let i = 0; i < shapeCoords.length; i++) {
    const d = haversineMeters(shapeCoords[i].lat, shapeCoords[i].lon, from.lat, from.lon);
    if (d < bestStartDist) {
      bestStartDist = d;
      bestStartIdx = i;
    }
  }

  let bestEndIdx = bestStartIdx;
  let bestEndDist = Infinity;
  for (let i = bestStartIdx; i < shapeCoords.length; i++) {
    const d = haversineMeters(shapeCoords[i].lat, shapeCoords[i].lon, to.lat, to.lon);
    if (d < bestEndDist) {
      bestEndDist = d;
      bestEndIdx = i;
    }
  }

  if (bestEndIdx <= bestStartIdx || bestStartDist > 600 || bestEndDist > 600) {
    return fallbackStops;
  }
  return shapeCoords.slice(bestStartIdx, bestEndIdx + 1);
}
