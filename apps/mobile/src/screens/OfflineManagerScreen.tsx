import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { DatasetMetadata } from '@marmara/routing-core';
import { getTransitServices } from '../services/database';
import {
  deleteOfflineMapPack,
  downloadOfflineMapPack,
  downloadTransitDatabase,
  formatBytes,
  getOfflinePackStatus,
  OfflinePackStatus,
} from '../services/offlinePackages';
import { OFFLINE_REGION_PRESETS, OfflineRegionPreset } from '../services/mapStyles';
import {
  clearSatelliteTileCache,
  downloadSatelliteRegionPack,
  getNativeMapLibre,
  getSatelliteCacheStats,
  listNativeOfflinePacks,
  NativeOfflinePackSummary,
} from '../services/offlineMapPacks';

interface OfflineManagerScreenProps {
  onStatusChanged: () => void;
}

export const OfflineManagerScreen: React.FC<OfflineManagerScreenProps> = ({ onStatusChanged }) => {
  const [status, setStatus] = useState<OfflinePackStatus | null>(null);
  const [meta, setMeta] = useState<DatasetMetadata | null>(null);
  const [nativePacks, setNativePacks] = useState<NativeOfflinePackSummary[]>([]);
  const [cacheStats, setCacheStats] = useState<{ fileCount: number; totalBytes: number }>({
    fileCount: 0,
    totalBytes: 0,
  });
  const [dbUrl, setDbUrl] = useState('');
  const [mapUrl, setMapUrl] = useState('');
  const [progressText, setProgressText] = useState<string | null>(null);
  const [busyLabel, setBusyLabel] = useState<string | null>(null);

  const hasNativeMapLibre = !!getNativeMapLibre();

  const refresh = useCallback(async () => {
    const [st, { store }, nPacks] = await Promise.all([
      getOfflinePackStatus(),
      getTransitServices(),
      listNativeOfflinePacks(),
    ]);
    const md = await store.getMetadata();
    setStatus(st);
    setMeta(md);
    setNativePacks(nPacks);
    setCacheStats(getSatelliteCacheStats());
    onStatusChanged();
  }, [onStatusChanged]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const handleDownloadSatelliteRegion = async (preset: OfflineRegionPreset) => {
    setBusyLabel(`${preset.title} indiriliyor...`);
    setProgressText('Hazırlanıyor...');
    try {
      const mode = await downloadSatelliteRegionPack(preset, (_frac, detail) => {
        setProgressText(detail);
      });
      await refresh();
      Alert.alert(
        'Çevrimdışı Uydu Hazır',
        mode === 'native'
          ? `${preset.title} telefonunuzun MapLibre çevrimdışı deposuna kaydedildi.`
          : `${preset.title} önizleme karoları (${preset.minZoom}–12) cihaza kaydedildi.`,
      );
    } catch (e) {
      Alert.alert('Uydu İndirme Hatası', e instanceof Error ? e.message : 'Bilinmeyen hata');
    } finally {
      setBusyLabel(null);
      setProgressText(null);
    }
  };

  const handleClearSatellite = async () => {
    await clearSatelliteTileCache();
    await refresh();
    Alert.alert('Temizlendi', 'İndirilen çevrimdışı uydu karoları silindi.');
  };

  const handleDownloadDb = async () => {
    if (!dbUrl.startsWith('http')) {
      Alert.alert('Geçersiz URL', 'Lütfen geçerli bir HTTPS adresi girin.');
      return;
    }
    setBusyLabel('Ulaşım veritabanı indiriliyor...');
    setProgressText('%0');
    try {
      await downloadTransitDatabase(dbUrl.trim(), (p) =>
        setProgressText(`%${Math.round(p * 100)}`),
      );
      await refresh();
      Alert.alert('Başarılı', 'İstanbul & Kocaeli ulaşım paketi güncellendi.');
    } catch (e) {
      Alert.alert('İndirme Hatası', e instanceof Error ? e.message : 'Bilinmeyen hata');
    } finally {
      setBusyLabel(null);
      setProgressText(null);
    }
  };

  const handleDownloadMap = async () => {
    if (!mapUrl.startsWith('http')) {
      Alert.alert('Geçersiz URL', 'Lütfen geçerli bir HTTPS adresi girin.');
      return;
    }
    setBusyLabel('PMTiles vektör harita indiriliyor...');
    setProgressText('%0');
    try {
      await downloadOfflineMapPack(mapUrl.trim(), (p) =>
        setProgressText(`%${Math.round(p * 100)}`),
      );
      await refresh();
      Alert.alert('Başarılı', 'Çevrimdışı vektör harita indirildi.');
    } catch (e) {
      Alert.alert('İndirme Hatası', e instanceof Error ? e.message : 'Bilinmeyen hata');
    } finally {
      setBusyLabel(null);
      setProgressText(null);
    }
  };

  const handleDeleteMap = async () => {
    await deleteOfflineMapPack();
    await refresh();
  };

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <Text style={styles.title}>Çevrimdışı Paketler & Uydu</Text>
      <Text style={styles.subtitle}>
        Veritabanı ve uydu harita paketleri telefonuna indirilir; uçak modunda bile çalışır.
      </Text>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>1. İstanbul + Kocaeli Ulaşım Veritabanı</Text>
        <Text style={styles.statusOk}>
          {status?.transitDbExists ? '● Cihazda Gömülü (Çevrimdışı Hazır)' : '○ Yüklü Değil'}
        </Text>
        {meta && (
          <View style={styles.statsGrid}>
            <Text style={styles.statLine}>Durak Sayısı: {meta.stopCount}</Text>
            <Text style={styles.statLine}>Hat Sayısı: {meta.routeCount}</Text>
            <Text style={styles.statLine}>Güzergâh Deseni: {meta.patternCount}</Text>
            <Text style={styles.statLine}>Aktarma Bağlantısı: {meta.transferCount}</Text>
            <Text style={styles.statLine}>
              Boyut: {formatBytes(status?.transitDbBytes ?? 0)}
            </Text>
            <Text style={styles.statLine}>Derleme: {meta.builtAt.slice(0, 10)}</Text>
          </View>
        )}
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>2. Çevrimdışı Uydu Görüntüsü Paketleri</Text>
        <Text style={styles.infoNote}>
          {hasNativeMapLibre
            ? '● Tam MapLibre Native motoru aktif (.apk / .ipa). İndirdiğin bölgeler uçak modunda tam uydu görüntüsüyle çalışır.'
            : `● Expo Go önizleme modu: İndirme butonları başlangıç uydu karolarını (${cacheStats.fileCount} karo, ${formatBytes(cacheStats.totalBytes)}) cihaza kaydeder. Tam z15 çevrimdışı uydu için EAS .apk/.ipa derlemesi gerekir.`}
        </Text>

        {nativePacks.length > 0 && (
          <View style={styles.nativePacksBox}>
            {nativePacks.map((np) => (
              <Text key={np.name} style={styles.statLine}>
                ✓ {np.name}: %{np.percentage.toFixed(0)} ({np.completedTileCount} karo •{' '}
                {formatBytes(np.completedBytes)})
              </Text>
            ))}
          </View>
        )}

        {OFFLINE_REGION_PRESETS.map((preset) => (
          <View key={preset.id} style={styles.regionRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.regionTitle}>{preset.title}</Text>
              <Text style={styles.regionSub}>
                {preset.subtitle} • {preset.estSizeLabel}
              </Text>
            </View>
            <TouchableOpacity
              style={styles.regionBtn}
              onPress={() => handleDownloadSatelliteRegion(preset)}
              disabled={!!busyLabel}
            >
              <Text style={styles.regionBtnText}>İndir</Text>
            </TouchableOpacity>
          </View>
        ))}

        {(cacheStats.fileCount > 0 || nativePacks.length > 0) && (
          <TouchableOpacity
            style={[styles.btnDanger, { marginTop: 8 }]}
            onPress={handleClearSatellite}
            disabled={!!busyLabel}
          >
            <Text style={styles.btnText}>İndirilen Uydu Önbelleğini Temizle</Text>
          </TouchableOpacity>
        )}
      </View>

      {busyLabel && (
        <View style={styles.progressBox}>
          <ActivityIndicator color="#2563EB" />
          <Text style={styles.progressText}>
            {busyLabel} {progressText ?? ''}
          </Text>
        </View>
      )}

      <View style={styles.card}>
        <Text style={styles.cardTitle}>3. İsteğe Bağlı Sunucudan Güncelleme</Text>
        <TextInput
          style={styles.input}
          value={dbUrl}
          onChangeText={setDbUrl}
          autoCapitalize="none"
          placeholder="Özel marmara_transit.sqlite URL (isteğe bağlı)"
        />
        <TouchableOpacity style={styles.btnPrimary} onPress={handleDownloadDb} disabled={!!busyLabel}>
          <Text style={styles.btnText}>Özel Veritabanı URL İndir</Text>
        </TouchableOpacity>

        <TextInput
          style={[styles.input, { marginTop: 12 }]}
          value={mapUrl}
          onChangeText={setMapUrl}
          autoCapitalize="none"
          placeholder="Özel marmara_map.pmtiles URL (isteğe bağlı)"
        />
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <TouchableOpacity
            style={[styles.btnPrimary, { flex: 1 }]}
            onPress={handleDownloadMap}
            disabled={!!busyLabel}
          >
            <Text style={styles.btnText}>PMTiles İndir</Text>
          </TouchableOpacity>
          {status?.mapPackExists && (
            <TouchableOpacity style={styles.btnDanger} onPress={handleDeleteMap}>
              <Text style={styles.btnText}>Sil</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#F8FAFC' },
  content: { padding: 14, paddingBottom: 32 },
  title: { fontSize: 19, fontWeight: '800', color: '#0F172A' },
  subtitle: { fontSize: 12, color: '#475569', marginBottom: 12, marginTop: 2 },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  cardTitle: { fontSize: 15, fontWeight: '800', color: '#0F172A', marginBottom: 6 },
  statusOk: { fontSize: 13, fontWeight: '700', color: '#15803D', marginBottom: 8 },
  infoNote: { fontSize: 12, color: '#334155', marginBottom: 10, lineHeight: 17 },
  nativePacksBox: {
    backgroundColor: '#F0FDF4',
    borderRadius: 10,
    padding: 8,
    marginBottom: 10,
    gap: 3,
  },
  regionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 9,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  regionTitle: { fontSize: 13, fontWeight: '700', color: '#0F172A' },
  regionSub: { fontSize: 11, color: '#64748B', marginTop: 2 },
  regionBtn: {
    backgroundColor: '#0F172A',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 9,
  },
  regionBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 12 },
  statsGrid: { marginBottom: 4, gap: 3 },
  statLine: { fontSize: 12, color: '#334155' },
  input: {
    backgroundColor: '#F1F5F9',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 12,
    marginBottom: 8,
  },
  btnPrimary: {
    backgroundColor: '#2563EB',
    paddingVertical: 11,
    borderRadius: 10,
    alignItems: 'center',
  },
  btnDanger: {
    backgroundColor: '#DC2626',
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 10,
    alignItems: 'center',
  },
  btnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 13 },
  progressBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#EFF6FF',
    padding: 12,
    borderRadius: 12,
    marginBottom: 12,
  },
  progressText: { color: '#1D4ED8', fontWeight: '700', fontSize: 13, flex: 1 },
});
