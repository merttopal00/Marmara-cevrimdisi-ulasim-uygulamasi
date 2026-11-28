import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { MODE_META, Route, RouteDetail, TransitMode } from '@marmara/routing-core';
import { getTransitServices } from '../services/database';
import { ModeBadge } from '../components/ModeBadge';
import { TransitMap } from '../components/TransitMap';

interface LinesScreenProps {
  hasOfflineMapPack: boolean;
  selectedRouteId: string | null;
  onSelectRouteId: (routeId: string | null) => void;
}

const MODE_FILTERS: Array<{ id: TransitMode | 'all'; label: string }> = [
  { id: 'all', label: 'Tümü' },
  { id: 'bus', label: 'Otobüs' },
  { id: 'metrobus', label: 'Metrobüs' },
  { id: 'metro', label: 'Metro' },
  { id: 'marmaray', label: 'Marmaray' },
  { id: 'tram', label: 'Tramvay' },
  { id: 'ferry', label: 'Vapur' },
  { id: 'funicular', label: 'Füniküler' },
];

export const LinesScreen: React.FC<LinesScreenProps> = ({
  hasOfflineMapPack,
  selectedRouteId,
  onSelectRouteId,
}) => {
  const [query, setQuery] = useState('');
  const [modeFilter, setModeFilter] = useState<TransitMode | 'all'>('all');
  const [routes, setRoutes] = useState<Route[]>([]);
  const [detail, setDetail] = useState<RouteDetail | null>(null);
  const [dirIdx, setDirIdx] = useState(0);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      try {
        const { store } = await getTransitServices();
        const res = query.trim()
          ? (await store.search(query, modeFilter, 60)).routes
          : await store.getAllRoutes(modeFilter, 'all', 120);
        if (active) setRoutes(res);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [query, modeFilter]);

  useEffect(() => {
    if (!selectedRouteId) {
      setDetail(null);
      return;
    }
    let active = true;
    (async () => {
      const { store } = await getTransitServices();
      const d = await store.getRouteDetail(selectedRouteId);
      if (active) {
        setDetail(d);
        setDirIdx(0);
      }
    })();
    return () => {
      active = false;
    };
  }, [selectedRouteId]);

  if (detail) {
    const activePattern = detail.patterns[dirIdx] ?? detail.patterns[0];
    return (
      <ScrollView style={styles.page} contentContainerStyle={styles.content}>
        <TouchableOpacity style={styles.backBtn} onPress={() => onSelectRouteId(null)}>
          <Text style={styles.backText}>← Tüm Hatlara Dön</Text>
        </TouchableOpacity>

        <View style={styles.detailHeader}>
          <ModeBadge
            mode={detail.route.mode}
            shortName={detail.route.shortName}
            color={detail.route.color}
          />
          <View style={{ flex: 1, marginLeft: 10 }}>
            <Text style={styles.detailTitle}>{detail.route.longName}</Text>
            <Text style={styles.detailSub}>
              {MODE_META[detail.route.mode].label} •{' '}
              {detail.route.city === 'kocaeli' ? 'Kocaeli' : 'İstanbul'}
            </Text>
          </View>
        </View>

        {detail.patterns.length > 1 && (
          <View style={styles.dirRow}>
            {detail.patterns.map((p, idx) => (
              <TouchableOpacity
                key={p.id}
                style={[styles.dirBtn, idx === dirIdx && styles.dirBtnActive]}
                onPress={() => setDirIdx(idx)}
              >
                <Text
                  style={[styles.dirBtnText, idx === dirIdx && styles.dirBtnTextActive]}
                  numberOfLines={1}
                >
                  Yön: {p.headsign}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        )}

        {activePattern && (
          <>
            <TransitMap
              height={220}
              hasOfflineMapPack={hasOfflineMapPack}
              polylines={[
                {
                  id: activePattern.id,
                  coordinates: activePattern.coordinates,
                  color: `#${detail.route.color}`,
                },
              ]}
              stops={activePattern.stops.map((s) => ({
                stop: s,
                primaryMode: detail.route.mode,
              }))}
            />

            <Text style={styles.sectionTitle}>
              Güzergâh Durakları ({activePattern.stops.length})
            </Text>
            <View style={styles.stopsList}>
              {activePattern.stops.map((stop, idx) => (
                <View key={`${stop.id}-${idx}`} style={styles.stopItem}>
                  <View
                    style={[
                      styles.stopBullet,
                      { backgroundColor: `#${detail.route.color}` },
                    ]}
                  />
                  <Text style={styles.stopSeq}>{idx + 1}.</Text>
                  <Text style={styles.stopItemName}>{stop.name}</Text>
                </View>
              ))}
            </View>
          </>
        )}
      </ScrollView>
    );
  }

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <Text style={styles.title}>Hatlar & Güzergâhlar</Text>
      <TextInput
        style={styles.searchInput}
        placeholder="Hat ara (500T, 200, M4, Marmaray, Akçaray, Vapur...)"
        value={query}
        onChangeText={setQuery}
      />

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
        {MODE_FILTERS.map((f) => (
          <TouchableOpacity
            key={f.id}
            style={[styles.filterChip, modeFilter === f.id && styles.filterChipActive]}
            onPress={() => setModeFilter(f.id)}
          >
            <Text style={[styles.filterText, modeFilter === f.id && styles.filterTextActive]}>
              {f.label}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {loading ? (
        <ActivityIndicator size="large" color="#2563EB" style={{ marginTop: 20 }} />
      ) : (
        routes.map((route) => (
          <TouchableOpacity
            key={route.id}
            style={styles.routeCard}
            onPress={() => onSelectRouteId(route.id)}
          >
            <ModeBadge mode={route.mode} shortName={route.shortName} color={route.color} />
            <View style={{ flex: 1, marginLeft: 10 }}>
              <Text style={styles.routeLong} numberOfLines={1}>
                {route.longName}
              </Text>
              <Text style={styles.routeMeta}>
                {MODE_META[route.mode].label} •{' '}
                {route.city === 'kocaeli' ? 'Kocaeli' : 'İstanbul'}
              </Text>
            </View>
            <Text style={styles.chevron}>›</Text>
          </TouchableOpacity>
        ))
      )}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#F8FAFC' },
  content: { padding: 14, paddingBottom: 32 },
  title: { fontSize: 19, fontWeight: '800', color: '#0F172A', marginBottom: 10 },
  searchInput: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 14,
    marginBottom: 10,
  },
  filterChip: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 6,
    marginRight: 8,
  },
  filterChipActive: { backgroundColor: '#0F172A', borderColor: '#0F172A' },
  filterText: { fontSize: 12, fontWeight: '700', color: '#334155' },
  filterTextActive: { color: '#FFFFFF' },
  routeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    padding: 12,
    borderRadius: 12,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  routeLong: { fontSize: 14, fontWeight: '700', color: '#0F172A' },
  routeMeta: { fontSize: 11, color: '#64748B', marginTop: 2 },
  chevron: { fontSize: 20, color: '#94A3B8', paddingLeft: 6 },
  backBtn: { marginBottom: 10 },
  backText: { fontSize: 14, fontWeight: '700', color: '#2563EB' },
  detailHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 12 },
  detailTitle: { fontSize: 16, fontWeight: '800', color: '#0F172A' },
  detailSub: { fontSize: 12, color: '#64748B', marginTop: 2 },
  dirRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  dirBtn: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    padding: 9,
    borderRadius: 10,
  },
  dirBtnActive: { backgroundColor: '#0F172A', borderColor: '#0F172A' },
  dirBtnText: { fontSize: 12, fontWeight: '700', color: '#334155', textAlign: 'center' },
  dirBtnTextActive: { color: '#FFFFFF' },
  sectionTitle: { fontSize: 15, fontWeight: '800', color: '#0F172A', marginTop: 14, marginBottom: 8 },
  stopsList: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  stopItem: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8 },
  stopBullet: { width: 10, height: 10, borderRadius: 5, marginRight: 8 },
  stopSeq: { width: 24, fontSize: 12, fontWeight: '700', color: '#64748B' },
  stopItemName: { flex: 1, fontSize: 14, fontWeight: '600', color: '#0F172A' },
});
