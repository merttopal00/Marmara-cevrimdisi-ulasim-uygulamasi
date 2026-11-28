import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { LatLon, NearbyStop, Stop } from '@marmara/routing-core';
import { getTransitServices } from '../services/database';
import { getOfflineGpsLocation, QUICK_PRESET_LOCATIONS } from '../services/location';
import { ModeBadge } from '../components/ModeBadge';
import { TransitMap } from '../components/TransitMap';

interface ExploreScreenProps {
  hasOfflineMapPack: boolean;
  onOpenRouteDetail: (routeId: string) => void;
  onPlanToStop: (stop: Stop) => void;
}

export const ExploreScreen: React.FC<ExploreScreenProps> = ({
  hasOfflineMapPack,
  onOpenRouteDetail,
  onPlanToStop,
}) => {
  const [coords, setCoords] = useState<LatLon>(QUICK_PRESET_LOCATIONS[1].coords);
  const [locationLabel, setLocationLabel] = useState<string>(QUICK_PRESET_LOCATIONS[1].label);
  const [nearby, setNearby] = useState<NearbyStop[]>([]);
  const [selectedStopId, setSelectedStopId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadNearby = useCallback(async (pt: LatLon) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const { store } = await getTransitServices();
      const stops = await store.findNearbyStops(pt.lat, pt.lon, 2500, 10);
      setNearby(stops);
      if (stops.length > 0) {
        setSelectedStopId((prev) =>
          prev && stops.some((s) => s.stop.id === prev) ? prev : stops[0].stop.id,
        );
      } else {
        setSelectedStopId(null);
      }
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Yakındaki duraklar yüklenemedi.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadNearby(coords);
  }, [coords, loadNearby]);

  const handleUseGps = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await getOfflineGpsLocation();
      setLocationLabel(res.label);
      setCoords(res.coords);
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'GPS konumu alınamadı.');
      setLoading(false);
    }
  };

  const selectedEntry = nearby.find((n) => n.stop.id === selectedStopId) ?? null;

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Olduğum Durak & Yakınımda</Text>
          <Text style={styles.subtitle}>Konum: {locationLabel} (İnternetsiz Çalışır)</Text>
        </View>
        <TouchableOpacity style={styles.gpsBtn} onPress={handleUseGps}>
          <Text style={styles.gpsBtnText}>GPS Bul</Text>
        </TouchableOpacity>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.presetsScroll}>
        {QUICK_PRESET_LOCATIONS.map((preset) => (
          <TouchableOpacity
            key={preset.label}
            style={[
              styles.presetChip,
              locationLabel === preset.label && styles.presetChipActive,
            ]}
            onPress={() => {
              setLocationLabel(preset.label);
              setCoords(preset.coords);
            }}
          >
            <Text
              style={[
                styles.presetChipText,
                locationLabel === preset.label && styles.presetChipTextActive,
              ]}
            >
              {preset.label}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      <TransitMap
        height={230}
        userLocation={coords}
        hasOfflineMapPack={hasOfflineMapPack}
        stops={nearby.map((n) => ({
          stop: n.stop,
          highlighted: n.stop.id === selectedStopId,
          primaryMode: n.routes[0]?.mode,
        }))}
        onSelectStop={(stop) => setSelectedStopId(stop.id)}
      />

      {errorMsg && <Text style={styles.errorText}>{errorMsg}</Text>}

      {loading ? (
        <ActivityIndicator size="large" color="#2563EB" style={{ marginTop: 20 }} />
      ) : (
        <>
          <Text style={styles.sectionTitle}>Yakındaki Duraklar ({nearby.length})</Text>
          {nearby.map((item) => {
            const isSelected = item.stop.id === selectedStopId;
            return (
              <TouchableOpacity
                key={item.stop.id}
                style={[styles.stopCard, isSelected && styles.stopCardSelected]}
                onPress={() => setSelectedStopId(item.stop.id)}
              >
                <View style={styles.stopCardHeader}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.stopName}>{item.stop.name}</Text>
                    <Text style={styles.stopMeta}>
                      {item.stop.city === 'kocaeli' ? 'Kocaeli' : 'İstanbul'} • {item.distanceM} m (
                      ~{Math.max(1, Math.round(item.walkSec / 60))} dk yürüme)
                    </Text>
                  </View>
                  <TouchableOpacity
                    style={styles.goHereBtn}
                    onPress={() => onPlanToStop(item.stop)}
                  >
                    <Text style={styles.goHereText}>Buraya Git</Text>
                  </TouchableOpacity>
                </View>

                <View style={styles.badgeWrap}>
                  {item.routes.slice(0, 6).map((r) => (
                    <TouchableOpacity
                      key={r.patternId}
                      onPress={() => onOpenRouteDetail(r.routeId)}
                    >
                      <ModeBadge mode={r.mode} shortName={r.shortName} color={r.color} compact />
                    </TouchableOpacity>
                  ))}
                </View>
              </TouchableOpacity>
            );
          })}

          {selectedEntry && (
            <View style={styles.passingBox}>
              <Text style={styles.passingTitle}>
                {selectedEntry.stop.name} — Geçen Hatlar
              </Text>
              {selectedEntry.routes.map((r) => (
                <TouchableOpacity
                  key={r.patternId}
                  style={styles.passingRow}
                  onPress={() => onOpenRouteDetail(r.routeId)}
                >
                  <ModeBadge mode={r.mode} shortName={r.shortName} color={r.color} />
                  <View style={{ flex: 1, marginLeft: 10 }}>
                    <Text style={styles.passingHeadsign} numberOfLines={1}>
                      Yön: {r.headsign}
                    </Text>
                    <Text style={styles.passingLong} numberOfLines={1}>
                      {r.longName}
                    </Text>
                  </View>
                  <Text style={styles.chevron}>›</Text>
                </TouchableOpacity>
              ))}
            </View>
          )}
        </>
      )}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#F8FAFC' },
  content: { padding: 14, paddingBottom: 32 },
  headerRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 10, gap: 8 },
  title: { fontSize: 19, fontWeight: '800', color: '#0F172A' },
  subtitle: { fontSize: 12, color: '#475569', marginTop: 2 },
  gpsBtn: {
    backgroundColor: '#2563EB',
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 10,
  },
  gpsBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 13 },
  presetsScroll: { marginBottom: 12 },
  presetChip: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 16,
    marginRight: 8,
  },
  presetChipActive: { backgroundColor: '#0F172A', borderColor: '#0F172A' },
  presetChipText: { fontSize: 12, color: '#334155', fontWeight: '600' },
  presetChipTextActive: { color: '#FFFFFF' },
  errorText: { color: '#DC2626', marginTop: 8, fontSize: 13 },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0F172A',
    marginTop: 14,
    marginBottom: 8,
  },
  stopCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 12,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  stopCardSelected: { borderColor: '#2563EB', backgroundColor: '#EFF6FF' },
  stopCardHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  stopName: { fontSize: 15, fontWeight: '700', color: '#0F172A' },
  stopMeta: { fontSize: 12, color: '#64748B', marginTop: 2 },
  goHereBtn: {
    backgroundColor: '#E0F2FE',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  goHereText: { color: '#0369A1', fontWeight: '700', fontSize: 12 },
  badgeWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  passingBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 12,
    marginTop: 10,
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  passingTitle: { fontSize: 15, fontWeight: '800', color: '#0F172A', marginBottom: 8 },
  passingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  passingHeadsign: { fontSize: 13, fontWeight: '700', color: '#1E293B' },
  passingLong: { fontSize: 11, color: '#64748B' },
  chevron: { fontSize: 20, color: '#94A3B8', paddingLeft: 6 },
});
