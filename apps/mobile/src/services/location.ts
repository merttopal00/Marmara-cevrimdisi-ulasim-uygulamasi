import * as Location from 'expo-location';
import { LatLon } from '@marmara/routing-core';

export interface UserLocationResult {
  coords: LatLon;
  source: 'gps' | 'preset';
  accuracyM?: number;
  label: string;
}

export const QUICK_PRESET_LOCATIONS: Array<{ label: string; coords: LatLon }> = [
  { label: 'Taksim Meydanı', coords: { lat: 41.0369, lon: 28.985 } },
  { label: 'Kadıköy Rıhtım', coords: { lat: 40.9909, lon: 29.0227 } },
  { label: 'Mecidiyeköy / Şişli', coords: { lat: 41.0645, lon: 28.9935 } },
  { label: 'Üsküdar Meydan', coords: { lat: 41.0257, lon: 29.0153 } },
  { label: 'İzmit Kent Meydanı (Kocaeli)', coords: { lat: 40.7654, lon: 29.9388 } },
  { label: 'Gebze Merkez (Kocaeli)', coords: { lat: 40.8027, lon: 29.4307 } },
];

export async function getOfflineGpsLocation(): Promise<UserLocationResult> {
  const { status } = await Location.requestForegroundPermissionsAsync();
  if (status !== 'granted') {
    throw new Error('Konum izni verilmedi. Yakındaki duraklar için konum izni gerekli.');
  }

  // Try last known position first for instant offline responsiveness
  const lastKnown = await Location.getLastKnownPositionAsync({
    maxAge: 1000 * 60 * 10,
  });

  try {
    const current = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Balanced,
    });
    return {
      coords: { lat: current.coords.latitude, lon: current.coords.longitude },
      source: 'gps',
      accuracyM: current.coords.accuracy ?? undefined,
      label: 'GPS Konumunuz',
    };
  } catch (err) {
    if (lastKnown) {
      return {
        coords: { lat: lastKnown.coords.latitude, lon: lastKnown.coords.longitude },
        source: 'gps',
        accuracyM: lastKnown.coords.accuracy ?? undefined,
        label: 'Son Bilinen GPS Konumu',
      };
    }
    throw err;
  }
}
