import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  MODE_META,
  RouteEndpoint,
  Stop,
  TransitItinerary,
} from '@marmara/routing-core';
import { getTransitServices } from '../services/database';
import { getOfflineGpsLocation, QUICK_PRESET_LOCATIONS } from '../services/location';
import { ModeBadge } from '../components/ModeBadge';
import { MapPolylineSegment, MapStopMarker, TransitMap } from '../components/TransitMap';

interface RoutePlannerScreenProps {
  hasOfflineMapPack: boolean;
  preselectedDestStop: Stop | null;
  onClearPreselectedDest: () => void;
  onOpenRouteDetail: (routeId: string) => void;
}

interface EndpointChoice {
  label: string;
  endpoint: RouteEndpoint;
}

export const RoutePlannerScreen: React.FC<RoutePlannerScreenProps> = ({
  hasOfflineMapPack,
  preselectedDestStop,
  onClearPreselectedDest,
  onOpenRouteDetail,
}) => {
  const [origin, setOrigin] = useState<EndpointChoice>({
    label: QUICK_PRESET_LOCATIONS[4].label, // İzmit Kent Meydanı or Taksim
    endpoint: {
      kind: 'coords',
      lat: QUICK_PRESET_LOCATIONS[4].coords.lat,
      lon: QUICK_PRESET_LOCATIONS[4].coords.lon,
      label: QUICK_PRESET_LOCATIONS[4].label,
    },
  });
  const [destination, setDestination] = useState<EndpointChoice>({
    label: 'Taksim',
    endpoint: { kind: 'stop', stopId: 'stop_taksim' },
  });

  const [itineraries, setItineraries] = useState<TransitItinerary[]>([]);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Stop picker modal state
  const [pickerTarget, setPickerTarget] = useState<'origin' | 'dest' | null>(null);
  const [searchText, setSearchText] = useState('');
  const [stopResults, setStopResults] = useState<Stop[]>([]);

  useEffect(() => {
    if (preselectedDestStop) {
      setDestination({
        label: preselectedDestStop.name,
        endpoint: { kind: 'stop', stopId: preselectedDestStop.id },
      });
      onClearPreselectedDest();
    }
  }, [preselectedDestStop, onClearPreselectedDest]);

  const runSearch = async (q: string) => {
    setSearchText(q);
    try {
      const { store } = await getTransitServices();
      if (!q.trim()) {
        const nearby = await store.findNearbyStops(41.0082, 29.02, 50000, 20);
        setStopResults(nearby.map((n) => n.stop));
      } else {
        const res = await store.search(q, 'all', 25);
        setStopResults(res.stops);
      }
    } catch {
      setStopResults([]);
    }
  };

  useEffect(() => {
    if (pickerTarget) {
      runSearch('');
    }
  }, [pickerTarget]);

  const computeRoutes = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const { router } = await getTransitServices();
      const plans = await router.planRoutes(origin.endpoint, destination.endpoint);
      setItineraries(plans);
      setSelectedIdx(0);
      if (plans.length === 0) {
        setErrorMsg('Bu iki nokta arasında çevrimdışı veri setinde rota bulunamadı.');
      }
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Rota hesaplanamadı.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    computeRoutes();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [origin, destination]);

  const handleUseGpsOrigin = async () => {
    try {
      const gps = await getOfflineGpsLocation();
      setOrigin({
        label: gps.label,
        endpoint: { kind: 'coords', lat: gps.coords.lat, lon: gps.coords.lon, label: gps.label },
      });
      setPickerTarget(null);
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'GPS alınamadı.');
    }
  };

  const activeItinerary = itineraries[selectedIdx] ?? null;

  const mapPolylines: MapPolylineSegment[] = useMemo(() => {
    if (!activeItinerary) return [];
    return activeItinerary.legs.map((leg, i) => ({
      id: `leg-${i}`,
      coordinates: leg.coordinates,
      color: leg.type === 'walk' ? '#64748B' : leg.color,
      dashed: leg.type === 'walk',
    }));
  }, [activeItinerary]);

  const mapStops: MapStopMarker[] = useMemo(() => {
    if (!activeItinerary) return [];
    const seen = new Map<string, MapStopMarker>();
    for (const leg of activeItinerary.legs) {
      if (leg.type === 'transit') {
        seen.set(leg.fromStop.id, { stop: leg.fromStop, highlighted: true, primaryMode: leg.mode });
        seen.set(leg.toStop.id, { stop: leg.toStop, highlighted: true, primaryMode: leg.mode });
      }
    }
    return Array.from(seen.values());
  }, [activeItinerary]);

  const swapEndpoints = () => {
    const prevOrigin = origin;
    setOrigin(destination);
    setDestination(prevOrigin);
  };

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <Text style={styles.title}>Çevrimdışı Rota Planlayıcı</Text>
      <Text style={styles.subtitle}>İstanbul & Kocaeli tüm hatlar (İnternetsiz)</Text>

      <View style={styles.card}>
        <View style={styles.endpointRow}>
          <Text style={styles.endpointTag}>NEREDEN</Text>
          <TouchableOpacity style={styles.endpointBtn} onPress={() => setPickerTarget('origin')}>
            <Text style={styles.endpointText} numberOfLines={1}>
              {origin.label}
            </Text>
          </TouchableOpacity>
        </View>

        <View style={styles.dividerRow}>
          <View style={styles.dividerLine} />
          <TouchableOpacity style={styles.swapBtn} onPress={swapEndpoints}>
            <Text style={styles.swapText}>⇅ Değiştir</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.endpointRow}>
          <Text style={[styles.endpointTag, { color: '#DC2626' }]}>NEREYE</Text>
          <TouchableOpacity style={styles.endpointBtn} onPress={() => setPickerTarget('dest')}>
            <Text style={styles.endpointText} numberOfLines={1}>
              {destination.label}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      <TransitMap
        height={220}
        hasOfflineMapPack={hasOfflineMapPack}
        polylines={mapPolylines}
        stops={mapStops}
      />

      {loading && <ActivityIndicator size="large" color="#2563EB" style={{ marginTop: 16 }} />}
      {errorMsg && <Text style={styles.errorText}>{errorMsg}</Text>}

      {itineraries.length > 0 && (
        <>
          <Text style={styles.sectionTitle}>Rota Seçenekleri ({itineraries.length})</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
            {itineraries.map((it, idx) => {
              const active = idx === selectedIdx;
              const mins = Math.max(1, Math.round(it.totalDurationSec / 60));
              return (
                <TouchableOpacity
                  key={it.id}
                  style={[styles.altCard, active && styles.altCardActive]}
                  onPress={() => setSelectedIdx(idx)}
                >
                  <Text style={[styles.altLabel, active && styles.altTextActive]}>
                    {it.profileLabel}
                  </Text>
                  <Text style={[styles.altDuration, active && styles.altTextActive]}>
                    ~{mins} dk
                  </Text>
                  <Text style={[styles.altMeta, active && { color: '#CBD5E1' }]}>
                    {it.transfers === 0 ? 'Aktarmasız' : `${it.transfers} aktarma`} •{' '}
                    {it.totalWalkM} m yürüyüş
                  </Text>
                  <View style={styles.altBadges}>
                    {it.legs.map((l, li) =>
                      l.type === 'transit' ? (
                        <ModeBadge
                          key={li}
                          mode={l.mode}
                          shortName={l.shortName}
                          color={l.color}
                          compact
                        />
                      ) : null,
                    )}
                  </View>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          {activeItinerary && (
            <View style={styles.stepsBox}>
              <Text style={styles.stepsTitle}>Adım Adım Yol Tarifi</Text>
              {activeItinerary.legs.map((leg, i) => {
                if (leg.type === 'walk') {
                  return (
                    <View key={i} style={styles.stepRow}>
                      <View style={[styles.stepDot, { backgroundColor: '#64748B' }]} />
                      <View style={styles.stepBody}>
                        <Text style={styles.stepMain}>
                          Yürü: {leg.fromName} → {leg.toName}
                        </Text>
                        <Text style={styles.stepSub}>
                          {leg.distanceM} m • ~{Math.max(1, Math.round(leg.durationSec / 60))} dk
                        </Text>
                      </View>
                    </View>
                  );
                }

                const modeLabel = MODE_META[leg.mode].label;
                return (
                  <TouchableOpacity
                    key={i}
                    style={styles.stepRow}
                    onPress={() => onOpenRouteDetail(leg.routeId)}
                  >
                    <View style={[styles.stepDot, { backgroundColor: leg.color }]} />
                    <View style={styles.stepBody}>
                      <View style={styles.stepTransitHeader}>
                        <ModeBadge mode={leg.mode} shortName={leg.shortName} color={leg.color} compact />
                        <Text style={styles.stepModeText}> {modeLabel}</Text>
                      </View>
                      <Text style={styles.stepMain}>
                        Biniş: {leg.fromStop.name} → İniş: {leg.toStop.name}
                      </Text>
                      <Text style={styles.stepSub}>
                        Yön: {leg.headsign} • {leg.stopCount} durak • ~
                        {Math.max(1, Math.round(leg.durationSec / 60))} dk
                      </Text>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}
        </>
      )}

      <Modal visible={pickerTarget !== null} animationType="slide" onRequestClose={() => setPickerTarget(null)}>
        <View style={styles.modalContainer}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>
              {pickerTarget === 'origin' ? 'Başlangıç Seç' : 'Hedef Durak Seç'}
            </Text>
            <TouchableOpacity onPress={() => setPickerTarget(null)}>
              <Text style={styles.modalClose}>Kapat</Text>
            </TouchableOpacity>
          </View>

          <TextInput
            style={styles.searchInput}
            placeholder="Durak veya ilçe ara (ör. kadikoy, izmit, taksim)..."
            value={searchText}
            onChangeText={runSearch}
            autoFocus
          />

          {pickerTarget === 'origin' && (
            <TouchableOpacity style={styles.gpsOption} onPress={handleUseGpsOrigin}>
              <Text style={styles.gpsOptionText}>📍 Mevcut GPS Konumumu Kullan</Text>
            </TouchableOpacity>
          )}

          <ScrollView>
            {pickerTarget === 'origin' &&
              !searchText.trim() &&
              QUICK_PRESET_LOCATIONS.map((p) => (
                <TouchableOpacity
                  key={p.label}
                  style={styles.pickRow}
                  onPress={() => {
                    setOrigin({
                      label: p.label,
                      endpoint: { kind: 'coords', lat: p.coords.lat, lon: p.coords.lon, label: p.label },
                    });
                    setPickerTarget(null);
                  }}
                >
                  <Text style={styles.pickName}>📌 {p.label}</Text>
                  <Text style={styles.pickMeta}>Hızlı konum noktası</Text>
                </TouchableOpacity>
              ))}

            {stopResults.map((stop) => (
              <TouchableOpacity
                key={stop.id}
                style={styles.pickRow}
                onPress={() => {
                  const chosen: EndpointChoice = {
                    label: stop.name,
                    endpoint: { kind: 'stop', stopId: stop.id },
                  };
                  if (pickerTarget === 'origin') setOrigin(chosen);
                  else setDestination(chosen);
                  setPickerTarget(null);
                }}
              >
                <Text style={styles.pickName}>{stop.name}</Text>
                <Text style={styles.pickMeta}>
                  {stop.city === 'kocaeli' ? 'Kocaeli' : 'İstanbul'}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      </Modal>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#F8FAFC' },
  content: { padding: 14, paddingBottom: 32 },
  title: { fontSize: 19, fontWeight: '800', color: '#0F172A' },
  subtitle: { fontSize: 12, color: '#475569', marginBottom: 10 },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 12,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  endpointRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  endpointTag: { fontSize: 10, fontWeight: '800', color: '#2563EB', width: 58 },
  endpointBtn: {
    flex: 1,
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
  },
  endpointText: { fontSize: 14, fontWeight: '700', color: '#0F172A' },
  dividerRow: { flexDirection: 'row', alignItems: 'center', marginVertical: 6 },
  dividerLine: { flex: 1, height: 1, backgroundColor: '#E2E8F0' },
  swapBtn: {
    marginLeft: 8,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: '#EFF6FF',
  },
  swapText: { fontSize: 11, fontWeight: '700', color: '#1D4ED8' },
  errorText: { color: '#DC2626', marginTop: 10, fontSize: 13 },
  sectionTitle: { fontSize: 15, fontWeight: '800', color: '#0F172A', marginTop: 14, marginBottom: 8 },
  altCard: {
    width: 215,
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 12,
    marginRight: 10,
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  altCardActive: { backgroundColor: '#0F172A', borderColor: '#0F172A' },
  altLabel: { fontSize: 12, fontWeight: '700', color: '#2563EB' },
  altDuration: { fontSize: 22, fontWeight: '800', color: '#0F172A', marginVertical: 2 },
  altMeta: { fontSize: 11, color: '#64748B', marginBottom: 8 },
  altTextActive: { color: '#FFFFFF' },
  altBadges: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  stepsBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  stepsTitle: { fontSize: 15, fontWeight: '800', color: '#0F172A', marginBottom: 10 },
  stepRow: { flexDirection: 'row', marginBottom: 12 },
  stepDot: { width: 12, height: 12, borderRadius: 6, marginTop: 5, marginRight: 10 },
  stepBody: { flex: 1 },
  stepTransitHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 4 },
  stepModeText: { fontSize: 12, fontWeight: '700', color: '#475569' },
  stepMain: { fontSize: 14, fontWeight: '700', color: '#0F172A' },
  stepSub: { fontSize: 12, color: '#64748B', marginTop: 2 },
  modalContainer: { flex: 1, backgroundColor: '#FFFFFF', padding: 16, paddingTop: 48 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  modalTitle: { fontSize: 18, fontWeight: '800', color: '#0F172A' },
  modalClose: { fontSize: 15, fontWeight: '700', color: '#2563EB' },
  searchInput: {
    backgroundColor: '#F1F5F9',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 15,
    marginBottom: 12,
  },
  gpsOption: {
    backgroundColor: '#EFF6FF',
    padding: 12,
    borderRadius: 10,
    marginBottom: 10,
  },
  gpsOptionText: { color: '#1D4ED8', fontWeight: '700', fontSize: 14 },
  pickRow: { paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#F1F5F9' },
  pickName: { fontSize: 15, fontWeight: '700', color: '#0F172A' },
  pickMeta: { fontSize: 12, color: '#64748B', marginTop: 2 },
});
