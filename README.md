# Marmara Çevrimdışı Toplu Taşıma Uygulaması (İstanbul & Kocaeli)

İnternet bağlantısı olmadan (uçak modunda bile) **GPS + cihaz içi veritabanı + çevrimdışı rota motoru + çevrimdışı vektör harita** ile çalışan Android ve iOS ulaşım uygulaması.

Kapsam: **İETT Otobüsleri, Metrobüs, Metro İstanbul, Marmaray, Tramvay (T1–T5 & Akçaray), Vapur (Şehir Hatları), Füniküler ve Kocaeli Hatları.**

## Proje Yapısı

- `etl/` — Python veri derleme hattı (ETL):
  - `ibb_gtfs.py`: İBB Açık Veri Portalı (`data.ibb.gov.tr`) CKAN API üzerinden `iett-gtfs-verisi` ve `public-transport-gtfs-data` verilerini indirip kanonik güzergâh desenlerine dönüştürür.
  - `kocaeli_osm.py`: Kocaeli otobüs ve Akçaray tramvay hatlarını OpenStreetMap Overpass API'den çekip aynı şemaya dönüştürür.
  - `seed_demo_data.py`: Hızlı geliştirme/test için İstanbul + Kocaeli başlangıç veri seti.
  - `build_bundle.py`: Birleşik `marmara_transit.sqlite`, `.sqlite.gz`, `manifest.json`, FTS5 Türkçe arama indeksleri ve duraklar arası yürüme aktarma grafını üretir.
  - `scripts/build_offline_map.ps1`: Protomaps `pmtiles` CLI ile İstanbul + Kocaeli bölgesinin çevrimdışı vektör harita paketini (`marmara_map.pmtiles`) keser.
- `packages/routing-core/` — Çapraz platform saf TypeScript çevrimdışı sorgu & çok modlu rota motoru (`TransitStore`, `OfflineRouter`).
- `apps/mobile/` — React Native (Expo) Android & iOS mobil uygulaması (`Yakınımda`, `Rota Bul`, `Hatlar`, `Paketler`).

## Kurulum ve Çalıştırma

### 1. Veri Paketini Derleme (Python 3.11+)
```powershell
# Hızlı başlangıç/demo veritabanı + testler
python -X utf8 -m unittest discover -s etl/tests -v
python -X utf8 -m etl.build_bundle --source demo

# Gerçek İBB GTFS + Kocaeli OSM verileriyle tam paket üretimi
python -X utf8 -m etl.build_bundle --source all
```

Üretilen `etl/dist/marmara_transit.sqlite` dosyasını mobil uygulama başlangıç paketi olarak güncellemek için `apps/mobile/assets/marmara_transit.sqlite` konumuna kopyalayabilir veya bir sunucuda yayınlayıp uygulamadaki **Paketler** sekmesinden indirebilirsiniz.

### 2. Çevrimdışı Harita (PMTiles) Üretimi
`pmtiles` CLI (`go-pmtiles`) ile sadece Marmara bölgesini çıkarın:
```powershell
.\etl\scripts\build_offline_map.ps1 -SourceUrl "https://build.protomaps.com/<tarih>.pmtiles"
```

### 3. Çekirdek Rota Motorunu Test Etme
```powershell
cd packages/routing-core
npm install
npm test
```

### 4. Mobil Uygulama (Android & iOS)
```powershell
cd apps/mobile
npm install
npm run typecheck
npx expo start
```
Tam çevrimdışı MapLibre harita desteği için Expo Dev Client / EAS Build ile derleyin:
```powershell
npx expo run:android   # Android
npx expo run:ios       # iOS (macOS / EAS Build)
```
