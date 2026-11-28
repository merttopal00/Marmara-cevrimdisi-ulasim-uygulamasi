import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { Stop } from '@marmara/routing-core';
import { getOfflinePackStatus } from './src/services/offlinePackages';
import { ExploreScreen } from './src/screens/ExploreScreen';
import { RoutePlannerScreen } from './src/screens/RoutePlannerScreen';
import { LinesScreen } from './src/screens/LinesScreen';
import { OfflineManagerScreen } from './src/screens/OfflineManagerScreen';

type TabId = 'explore' | 'route' | 'lines' | 'offline';

const TABS: Array<{ id: TabId; label: string; icon: string }> = [
  { id: 'explore', label: 'Yakınımda', icon: '📍' },
  { id: 'route', label: 'Rota Bul', icon: '🧭' },
  { id: 'lines', label: 'Hatlar', icon: '🚌' },
  { id: 'offline', label: 'Paketler', icon: '📥' },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>('explore');
  const [hasOfflineMapPack, setHasOfflineMapPack] = useState(false);
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);
  const [preselectedDestStop, setPreselectedDestStop] = useState<Stop | null>(null);

  const refreshPackStatus = useCallback(async () => {
    try {
      const st = await getOfflinePackStatus();
      setHasOfflineMapPack(st.mapPackExists);
    } catch {
      setHasOfflineMapPack(false);
    }
  }, []);

  useEffect(() => {
    refreshPackStatus();
  }, [refreshPackStatus]);

  const handleOpenRouteDetail = (routeId: string) => {
    setSelectedRouteId(routeId);
    setActiveTab('lines');
  };

  const handlePlanToStop = (stop: Stop) => {
    setPreselectedDestStop(stop);
    setActiveTab('route');
  };

  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.root}>
        <StatusBar style="dark" />
        <View style={styles.topBar}>
          <Text style={styles.brand}>Marmara Ulaşım</Text>
          <View style={styles.offlinePill}>
            <Text style={styles.offlinePillText}>● Çevrimdışı Hazır</Text>
          </View>
        </View>

        <View style={styles.body}>
          {activeTab === 'explore' && (
            <ExploreScreen
              hasOfflineMapPack={hasOfflineMapPack}
              onOpenRouteDetail={handleOpenRouteDetail}
              onPlanToStop={handlePlanToStop}
            />
          )}
          {activeTab === 'route' && (
            <RoutePlannerScreen
              hasOfflineMapPack={hasOfflineMapPack}
              preselectedDestStop={preselectedDestStop}
              onClearPreselectedDest={() => setPreselectedDestStop(null)}
              onOpenRouteDetail={handleOpenRouteDetail}
            />
          )}
          {activeTab === 'lines' && (
            <LinesScreen
              hasOfflineMapPack={hasOfflineMapPack}
              selectedRouteId={selectedRouteId}
              onSelectRouteId={setSelectedRouteId}
            />
          )}
          {activeTab === 'offline' && (
            <OfflineManagerScreen onStatusChanged={refreshPackStatus} />
          )}
        </View>

        <View style={styles.tabBar}>
          {TABS.map((tab) => {
            const active = tab.id === activeTab;
            return (
              <TouchableOpacity
                key={tab.id}
                style={styles.tabItem}
                onPress={() => setActiveTab(tab.id)}
              >
                <Text style={styles.tabIcon}>{tab.icon}</Text>
                <Text style={[styles.tabLabel, active && styles.tabLabelActive]}>{tab.label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#FFFFFF' },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
  },
  brand: { fontSize: 17, fontWeight: '800', color: '#0F172A' },
  offlinePill: {
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  offlinePillText: { fontSize: 11, fontWeight: '700', color: '#166534' },
  body: { flex: 1 },
  tabBar: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
    paddingBottom: 6,
    paddingTop: 6,
  },
  tabItem: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 4 },
  tabIcon: { fontSize: 18 },
  tabLabel: { fontSize: 11, fontWeight: '600', color: '#64748B', marginTop: 2 },
  tabLabelActive: { color: '#2563EB', fontWeight: '800' },
});
