import React, { useMemo, useState } from 'react';
import { LayoutChangeEvent, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Svg, {
  Circle,
  Image as SvgImage,
  Line,
  Polyline as SvgPolyline,
  Rect,
} from 'react-native-svg';
import { LatLon, MODE_META, Stop, TransitMode } from '@marmara/routing-core';
import { MAP_PMTILES_URI } from '../services/offlinePackages';
import {
  buildSatelliteMapLibreStyle,
  buildStreetMapLibreStyle,
  MapVisualMode,
  STREET_TILE_URL,
} from '../services/mapStyles';
import { getNativeMapLibre, getSatelliteTileUri } from '../services/offlineMapPacks';

export interface MapPolylineSegment {
  id: string;
  coordinates: LatLon[];
  color: string;
  dashed?: boolean;
}

export interface MapStopMarker {
  stop: Stop;
  highlighted?: boolean;
  primaryMode?: TransitMode;
}

interface TransitMapProps {
  height?: number;
  userLocation?: LatLon | null;
  stops?: MapStopMarker[];
  polylines?: MapPolylineSegment[];
  hasOfflineMapPack?: boolean;
  onSelectStop?: (stop: Stop) => void;
}

function lonToMercatorX(lon: number, z: number): number {
  return ((lon + 180) / 360) * Math.pow(2, z);
}

function latToMercatorY(lat: number, z: number): number {
  const clamped = Math.max(-85, Math.min(85, lat));
  const rad = (clamped * Math.PI) / 180;
  return (
    ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * Math.pow(2, z)
  );
}

export const TransitMap: React.FC<TransitMapProps> = ({
  height = 250,
  userLocation,
  stops = [],
  polylines = [],
  hasOfflineMapPack = false,
  onSelectStop,
}) => {
  const [visualMode, setVisualMode] = useState<MapVisualMode>('satellite');
  const [canvasWidth, setCanvasWidth] = useState(360);

  const mapLibre = useMemo(() => getNativeMapLibre(), []);

  const allPoints = useMemo(() => {
    const pts: LatLon[] = [];
    if (userLocation) pts.push(userLocation);
    for (const m of stops) pts.push({ lat: m.stop.lat, lon: m.stop.lon });
    for (const p of polylines) pts.push(...p.coordinates);
    if (pts.length === 0) {
      pts.push({ lat: 41.0082, lon: 28.9784 });
    }
    return pts;
  }, [userLocation, stops, polylines]);

  const bounds = useMemo(() => {
    let minLat = Infinity;
    let maxLat = -Infinity;
    let minLon = Infinity;
    let maxLon = -Infinity;
    for (const pt of allPoints) {
      if (pt.lat < minLat) minLat = pt.lat;
      if (pt.lat > maxLat) maxLat = pt.lat;
      if (pt.lon < minLon) minLon = pt.lon;
      if (pt.lon > maxLon) maxLon = pt.lon;
    }
    const latSpan = Math.max(0.012, maxLat - minLat);
    const lonSpan = Math.max(0.016, maxLon - minLon);
    const padLat = latSpan * 0.18;
    const padLon = lonSpan * 0.18;
    return {
      minLat: minLat - padLat,
      maxLat: maxLat + padLat,
      minLon: minLon - padLon,
      maxLon: maxLon + padLon,
      centerLat: (minLat + maxLat) / 2,
      centerLon: (minLon + maxLon) / 2,
    };
  }, [allPoints]);

  const handleLayout = (e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width;
    if (w > 50 && Math.abs(w - canvasWidth) > 2) {
      setCanvasWidth(w);
    }
  };

  const renderModeSwitcher = () => (
    <View style={styles.modeSwitchRow}>
      {(
        [
          { id: 'satellite', label: 'Uydu' },
          { id: 'street', label: 'Harita' },
          { id: 'schematic', label: 'Şematik' },
        ] as Array<{ id: MapVisualMode; label: string }>
      ).map((item) => {
        const active = visualMode === item.id;
        return (
          <TouchableOpacity
            key={item.id}
            style={[styles.modeBtn, active && styles.modeBtnActive]}
            onPress={() => setVisualMode(item.id)}
          >
            <Text style={[styles.modeBtnText, active && styles.modeBtnTextActive]}>
              {item.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );

  // 1. Standalone / Dev Build: full hardware-accelerated MapLibre GL with Satellite & Offline Packs
  if (mapLibre && visualMode !== 'schematic') {
    const MapView = mapLibre.MapView;
    const Camera = mapLibre.Camera;
    const ShapeSource = mapLibre.ShapeSource;
    const LineLayer = mapLibre.LineLayer;
    const CircleLayer = mapLibre.CircleLayer;

    const pmtilesUri = hasOfflineMapPack ? MAP_PMTILES_URI : undefined;
    const mapStyle =
      visualMode === 'satellite'
        ? buildSatelliteMapLibreStyle(pmtilesUri)
        : buildStreetMapLibreStyle(pmtilesUri);

    const spanLon = bounds.maxLon - bounds.minLon;
    const estZoom = Math.max(8, Math.min(15, Math.round(Math.log2(360 / Math.max(0.01, spanLon)) - 0.5)));

    const lineFeatureCollection = {
      type: 'FeatureCollection',
      features: polylines.map((seg) => ({
        type: 'Feature',
        properties: { color: seg.color },
        geometry: {
          type: 'LineString',
          coordinates: seg.coordinates.map((c) => [c.lon, c.lat]),
        },
      })),
    };

    const stopsFeatureCollection = {
      type: 'FeatureCollection',
      features: [
        ...stops.map((m) => ({
          type: 'Feature',
          properties: {
            id: m.stop.id,
            color: m.highlighted
              ? '#0F172A'
              : m.primaryMode
                ? MODE_META[m.primaryMode].color
                : '#2563EB',
            radius: m.highlighted ? 7 : 5.5,
          },
          geometry: {
            type: 'Point',
            coordinates: [m.stop.lon, m.stop.lat],
          },
        })),
        ...(userLocation
          ? [
              {
                type: 'Feature',
                properties: { id: '__user__', color: '#2563EB', radius: 7.5 },
                geometry: {
                  type: 'Point',
                  coordinates: [userLocation.lon, userLocation.lat],
                },
              },
            ]
          : []),
      ],
    };

    return (
      <View style={[styles.container, { height }]} onLayout={handleLayout}>
        <MapView style={styles.map} mapStyle={mapStyle}>
          <Camera
            centerCoordinate={[bounds.centerLon, bounds.centerLat]}
            zoomLevel={estZoom}
            animationDuration={350}
          />
          {polylines.length > 0 && (
            <ShapeSource id="route-lines" shape={lineFeatureCollection}>
              <LineLayer
                id="route-lines-layer"
                style={{
                  lineColor: ['get', 'color'],
                  lineWidth: 4.5,
                  lineCap: 'round',
                  lineJoin: 'round',
                }}
              />
            </ShapeSource>
          )}
          {stopsFeatureCollection.features.length > 0 && (
            <ShapeSource
              id="stop-points"
              shape={stopsFeatureCollection}
              onPress={(e: any) => {
                const sid = e?.features?.[0]?.properties?.id;
                const found = stops.find((s) => s.stop.id === sid);
                if (found && onSelectStop) onSelectStop(found.stop);
              }}
            >
              <CircleLayer
                id="stop-points-layer"
                style={{
                  circleRadius: ['get', 'radius'],
                  circleColor: ['get', 'color'],
                  circleStrokeColor: '#FFFFFF',
                  circleStrokeWidth: 2,
                }}
              />
            </ShapeSource>
          )}
        </MapView>
        {renderModeSwitcher()}
        <View style={styles.badge}>
          <Text style={styles.badgeText}>
            {visualMode === 'satellite' ? 'MapLibre Uydu' : 'MapLibre Harita'}
          </Text>
        </View>
      </View>
    );
  }

  // 2. Expo Go & Schematic Mode: Web Mercator projected Satellite / OSM / Schematic SVG canvas
  const width = canvasWidth;
  // Choose Mercator zoom level so viewport fits cleanly into ~2-4 tiles across
  const lonFraction = Math.max(0.005, (bounds.maxLon - bounds.minLon) / 360);
  const rawZoom = Math.floor(Math.log2((width / 256) / lonFraction));
  const tileZoom = Math.max(8, Math.min(15, rawZoom));

  const xMinTile = lonToMercatorX(bounds.minLon, tileZoom);
  const xMaxTile = lonToMercatorX(bounds.maxLon, tileZoom);
  const yMinTile = latToMercatorY(bounds.maxLat, tileZoom);
  const yMaxTile = latToMercatorY(bounds.minLat, tileZoom);

  // Preserve equal aspect ratio in Mercator pixel space
  const xSpan = Math.max(0.05, xMaxTile - xMinTile);
  const ySpan = Math.max(0.05, yMaxTile - yMinTile);
  const scale = Math.min(width / xSpan, height / ySpan);
  const xMid = (xMinTile + xMaxTile) / 2;
  const yMid = (yMinTile + yMaxTile) / 2;

  const project = (pt: LatLon) => {
    const tx = lonToMercatorX(pt.lon, tileZoom);
    const ty = latToMercatorY(pt.lat, tileZoom);
    return {
      x: width / 2 + (tx - xMid) * scale,
      y: height / 2 + (ty - yMid) * scale,
    };
  };

  // Determine visible XYZ tile grid covering the viewport
  const visibleLeftTile = Math.floor(xMid - width / 2 / scale);
  const visibleRightTile = Math.floor(xMid + width / 2 / scale);
  const visibleTopTile = Math.floor(yMid - height / 2 / scale);
  const visibleBottomTile = Math.floor(yMid + height / 2 / scale);
  const maxTileIdx = Math.pow(2, tileZoom) - 1;

  const tiles: Array<{ key: string; href: string; x: number; y: number; size: number }> = [];
  if (visualMode !== 'schematic') {
    for (let tx = visibleLeftTile; tx <= visibleRightTile; tx++) {
      for (let ty = visibleTopTile; ty <= visibleBottomTile; ty++) {
        if (tx < 0 || ty < 0 || tx > maxTileIdx || ty > maxTileIdx) continue;
        const px = width / 2 + (tx - xMid) * scale;
        const py = height / 2 + (ty - yMid) * scale;
        const href =
          visualMode === 'satellite'
            ? getSatelliteTileUri(tileZoom, tx, ty)
            : STREET_TILE_URL.replace('{z}', String(tileZoom))
                .replace('{x}', String(tx))
                .replace('{y}', String(ty));
        tiles.push({
          key: `${tileZoom}-${tx}-${ty}`,
          href,
          x: px,
          y: py,
          size: scale + 0.8,
        });
      }
    }
  }

  return (
    <View style={[styles.container, { height }]} onLayout={handleLayout}>
      <Svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`}>
        <Rect
          x={0}
          y={0}
          width={width}
          height={height}
          fill={visualMode === 'satellite' ? '#0F172A' : '#F1F5F9'}
        />

        {visualMode === 'schematic' &&
          [0.25, 0.5, 0.75].map((f) => (
            <React.Fragment key={f}>
              <Line
                x1={0}
                y1={height * f}
                x2={width}
                y2={height * f}
                stroke="#E2E8F0"
                strokeWidth={1}
              />
              <Line
                x1={width * f}
                y1={0}
                x2={width * f}
                y2={height}
                stroke="#E2E8F0"
                strokeWidth={1}
              />
            </React.Fragment>
          ))}

        {tiles.map((t) => (
          <SvgImage
            key={t.key}
            href={{ uri: t.href }}
            x={t.x}
            y={t.y}
            width={t.size}
            height={t.size}
            preserveAspectRatio="none"
          />
        ))}

        {polylines.map((seg) => {
          const pts = seg.coordinates
            .map((c) => {
              const p = project(c);
              return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
            })
            .join(' ');
          return (
            <React.Fragment key={seg.id}>
              {visualMode === 'satellite' && !seg.dashed && (
                <SvgPolyline
                  points={pts}
                  fill="none"
                  stroke="rgba(255,255,255,0.75)"
                  strokeWidth={6.5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}
              <SvgPolyline
                points={pts}
                fill="none"
                stroke={seg.dashed && visualMode === 'satellite' ? '#F8FAFC' : seg.color}
                strokeWidth={seg.dashed ? 3 : 4.2}
                strokeDasharray={seg.dashed ? '6,5' : undefined}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </React.Fragment>
          );
        })}

        {stops.map((m) => {
          const p = project({ lat: m.stop.lat, lon: m.stop.lon });
          const color = m.highlighted
            ? '#0F172A'
            : m.primaryMode
              ? MODE_META[m.primaryMode].color
              : '#2563EB';
          return (
            <Circle
              key={m.stop.id}
              cx={p.x}
              cy={p.y}
              r={m.highlighted ? 7 : 5}
              fill={color}
              stroke="#FFFFFF"
              strokeWidth={2}
            />
          );
        })}

        {userLocation &&
          (() => {
            const p = project(userLocation);
            return (
              <>
                <Circle cx={p.x} cy={p.y} r={11} fill="rgba(37, 99, 235, 0.3)" />
                <Circle
                  cx={p.x}
                  cy={p.y}
                  r={5.5}
                  fill="#2563EB"
                  stroke="#FFFFFF"
                  strokeWidth={2}
                />
              </>
            );
          })()}
      </Svg>

      {renderModeSwitcher()}

      {stops.length > 0 && onSelectStop && (
        <View style={styles.stopOverlayRow}>
          {stops.slice(0, 3).map((m) => (
            <TouchableOpacity
              key={m.stop.id}
              style={[styles.stopPill, m.highlighted && styles.stopPillActive]}
              onPress={() => onSelectStop(m.stop)}
            >
              <Text
                style={[styles.stopPillText, m.highlighted && styles.stopPillTextActive]}
                numberOfLines={1}
              >
                {m.stop.name}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      )}

      <View style={styles.badge}>
        <Text style={styles.badgeText}>
          {visualMode === 'satellite'
            ? `Uydu z${tileZoom}`
            : visualMode === 'street'
              ? `Harita z${tileZoom}`
              : 'Şematik Çevrimdışı'}
        </Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    width: '100%',
    borderRadius: 16,
    overflow: 'hidden',
    backgroundColor: '#0F172A',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    position: 'relative',
  },
  map: {
    flex: 1,
  },
  modeSwitchRow: {
    position: 'absolute',
    top: 10,
    left: 10,
    flexDirection: 'row',
    backgroundColor: 'rgba(15, 23, 42, 0.8)',
    borderRadius: 10,
    padding: 2,
    gap: 2,
  },
  modeBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  modeBtnActive: {
    backgroundColor: '#2563EB',
  },
  modeBtnText: {
    color: '#CBD5E1',
    fontSize: 10,
    fontWeight: '700',
  },
  modeBtnTextActive: {
    color: '#FFFFFF',
  },
  badge: {
    position: 'absolute',
    top: 10,
    right: 10,
    backgroundColor: 'rgba(15, 23, 42, 0.8)',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 10,
  },
  badgeText: {
    color: '#F8FAFC',
    fontSize: 10,
    fontWeight: '600',
  },
  stopOverlayRow: {
    position: 'absolute',
    bottom: 8,
    left: 8,
    right: 8,
    flexDirection: 'row',
    gap: 6,
  },
  stopPill: {
    flex: 1,
    backgroundColor: 'rgba(255,255,255,0.92)',
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  stopPillActive: {
    backgroundColor: '#0F172A',
    borderColor: '#0F172A',
  },
  stopPillText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#0F172A',
    textAlign: 'center',
  },
  stopPillTextActive: {
    color: '#FFFFFF',
  },
});
