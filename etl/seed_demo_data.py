from __future__ import annotations

from typing import Dict, List, Tuple

from .common import Agency, Dataset, MODE_BITS, Pattern, Route, Stop


def build_demo_dataset() -> Dataset:
    """
    Creates a geographically accurate Istanbul + Kocaeli multimodal starter dataset
    covering Bus, Metrobus, Metro, Marmaray, Tram, Ferry, Funicular, and Kocaeli routes.
    """
    ds = Dataset()

    agencies = [
        Agency("iett", "İETT", "istanbul", "https://iett.istanbul"),
        Agency("metro_istanbul", "Metro İstanbul", "istanbul", "https://www.metro.istanbul"),
        Agency("tcdd_marmaray", "TCDD Marmaray", "istanbul", "https://www.marmaray.gov.tr"),
        Agency("sehir_hatlari", "Şehir Hatları", "istanbul", "https://www.sehirhatlari.istanbul"),
        Agency("kocaeli_ulasimpark", "Kocaeli UlaşımPark", "kocaeli", "https://www.kocaeli.bel.tr"),
    ]
    for ag in agencies:
        ds.agencies[ag.id] = ag

    # Realistic coordinates across Istanbul & Kocaeli
    stop_specs: List[Tuple[str, str, str, float, float]] = [
        # Istanbul Rail / Ferry / Metrobus Hubs
        ("stop_taksim", "istanbul", "Taksim", 41.0369, 28.9850),
        ("stop_osmanbey", "istanbul", "Osmanbey", 41.0487, 28.9877),
        ("stop_sisli", "istanbul", "Şişli - Mecidiyeköy", 41.0633, 28.9922),
        ("stop_mecidiyekoy_mb", "istanbul", "Mecidiyeköy Metrobüs", 41.0665, 28.9958),
        ("stop_zincirlikuyu_mb", "istanbul", "Zincirlikuyu Metrobüs", 41.0672, 29.0132),
        ("stop_levent", "istanbul", "Levent", 41.0772, 29.0125),
        ("stop_yenikapi", "istanbul", "Yenikapı Aktarma", 41.0053, 28.9519),
        ("stop_vezneciler", "istanbul", "Vezneciler", 41.0117, 28.9598),
        ("stop_sirkeci", "istanbul", "Sirkeci", 41.0145, 28.9765),
        ("stop_eminonu", "istanbul", "Eminönü", 41.0176, 28.9710),
        ("stop_karakoy", "istanbul", "Karaköy", 41.0225, 28.9756),
        ("stop_kabatas", "istanbul", "Kabataş", 41.0342, 28.9928),
        ("stop_besiktas", "istanbul", "Beşiktaş Meydan / İskele", 41.0419, 29.0067),
        ("stop_uskudar", "istanbul", "Üsküdar Meydan / Marmaray", 41.0257, 29.0153),
        ("stop_ayrilik_cesmesi", "istanbul", "Ayrılık Çeşmesi", 40.9999, 29.0298),
        ("stop_kadikoy", "istanbul", "Kadıköy Rıhtım / Metro", 40.9909, 29.0227),
        ("stop_sogutlucesme", "istanbul", "Söğütlüçeşme", 40.9907, 29.0378),
        ("stop_altunizade", "istanbul", "Altunizade", 41.0218, 29.0480),
        ("stop_kozyatagi", "istanbul", "Kozyatağı", 40.9756, 29.0987),
        ("stop_bostanci", "istanbul", "Bostancı", 40.9532, 29.0956),
        ("stop_kartal", "istanbul", "Kartal Köprüsü / Metro", 40.9068, 29.1886),
        ("stop_pendik", "istanbul", "Pendik", 40.8789, 29.2339),
        ("stop_tuzla", "istanbul", "Tuzla", 40.8342, 29.2995),
        ("stop_sabiha", "istanbul", "Sabiha Gökçen Havalimanı", 40.9057, 29.3175),
        ("stop_cevahir", "istanbul", "Cevizlibağ", 41.0156, 28.9182),
        ("stop_topkapı", "istanbul", "Topkapı", 41.0185, 28.9296),
        ("stop_sultanahmet", "istanbul", "Sultanahmet", 41.0062, 28.9768),
        ("stop_kavacik", "istanbul", "Kavacık Köprüsü", 41.0871, 29.0919),
        # Gebze & Kocaeli Corridor
        ("stop_gebze_marmaray", "kocaeli", "Gebze Marmaray / İstasyon", 40.7834, 29.4094),
        ("stop_gebze_merkez", "kocaeli", "Gebze Merkez / Anibal", 40.8027, 29.4307),
        ("stop_dilovasi", "kocaeli", "Dilovası", 40.7848, 29.5382),
        ("stop_korfez", "kocaeli", "Körfez / Tütünçiftlik", 40.7618, 29.7549),
        ("stop_derince", "kocaeli", "Derince", 40.7556, 29.8321),
        ("stop_izmit_sekapark", "kocaeli", "Sekapark", 40.7611, 29.9102),
        ("stop_izmit_gar", "kocaeli", "İzmit Tren Garı / Fevziye", 40.7634, 29.9255),
        ("stop_izmit_kent_meydani", "kocaeli", "İzmit Kent Meydanı", 40.7654, 29.9388),
        ("stop_izmit_otogar", "kocaeli", "İzmit Şehirlerarası Otogar", 40.7689, 29.9748),
        ("stop_umuttepe", "kocaeli", "Umuttepe Yerleşkesi", 40.8226, 29.9219),
    ]

    for sid, city, name, lat, lon in stop_specs:
        ds.stops[sid] = Stop(id=sid, city=city, name=name, lat=lat, lon=lon)

    route_defs = [
        # (id, agency, city, short_name, long_name, mode, color, stop_seq)
        (
            "marmaray_b1",
            "tcdd_marmaray",
            "istanbul",
            "Marmaray",
            "Yenikapı - Sirkeci - Üsküdar - Gebze",
            "marmaray",
            "00897B",
            [
                "stop_yenikapi",
                "stop_sirkeci",
                "stop_uskudar",
                "stop_ayrilik_cesmesi",
                "stop_sogutlucesme",
                "stop_bostanci",
                "stop_kartal",
                "stop_pendik",
                "stop_tuzla",
                "stop_gebze_marmaray",
            ],
        ),
        (
            "metro_m2",
            "metro_istanbul",
            "istanbul",
            "M2",
            "Yenikapı - Taksim - Şişli - Levent",
            "metro",
            "2E7D32",
            ["stop_yenikapi", "stop_vezneciler", "stop_taksim", "stop_osmanbey", "stop_sisli", "stop_levent"],
        ),
        (
            "metro_m4",
            "metro_istanbul",
            "istanbul",
            "M4",
            "Kadıköy - Kartal - Pendik - Sabiha Gökçen",
            "metro",
            "D81B60",
            ["stop_kadikoy", "stop_ayrilik_cesmesi", "stop_kozyatagi", "stop_kartal", "stop_pendik", "stop_sabiha"],
        ),
        (
            "metrobus_34g",
            "iett",
            "istanbul",
            "34G",
            "Cevizlibağ - Mecidiyeköy - Zincirlikuyu - Söğütlüçeşme",
            "metrobus",
            "FB8C00",
            [
                "stop_cevahir",
                "stop_mecidiyekoy_mb",
                "stop_zincirlikuyu_mb",
                "stop_altunizade",
                "stop_sogutlucesme",
            ],
        ),
        (
            "tram_t1",
            "metro_istanbul",
            "istanbul",
            "T1",
            "Kabataş - Karaköy - Eminönü - Sultanahmet - Cevizlibağ",
            "tram",
            "1565C0",
            ["stop_kabatas", "stop_karakoy", "stop_eminonu", "stop_sirkeci", "stop_sultanahmet", "stop_topkapı", "stop_cevahir"],
        ),
        (
            "funicular_f1",
            "metro_istanbul",
            "istanbul",
            "F1",
            "Taksim - Kabataş Füniküler",
            "funicular",
            "6D4C41",
            ["stop_taksim", "stop_kabatas"],
        ),
        (
            "ferry_kdk_bsk",
            "sehir_hatlari",
            "istanbul",
            "KDK-BŞK",
            "Kadıköy - Beşiktaş Vapuru",
            "ferry",
            "039BE5",
            ["stop_kadikoy", "stop_besiktas"],
        ),
        (
            "ferry_usk_emn",
            "sehir_hatlari",
            "istanbul",
            "ÜSK-EMN",
            "Üsküdar - Eminönü Vapuru",
            "ferry",
            "0288D1",
            ["stop_uskudar", "stop_eminonu"],
        ),
        (
            "iett_500t",
            "iett",
            "istanbul",
            "500T",
            "Tuzla Şifa - Kavacık - Levent - Cevizlibağ",
            "bus",
            "E53935",
            ["stop_tuzla", "stop_pendik", "stop_kartal", "stop_kozyatagi", "stop_kavacik", "stop_levent", "stop_mecidiyekoy_mb", "stop_cevahir"],
        ),
        (
            "iett_129t",
            "iett",
            "istanbul",
            "129T",
            "Bostancı - Kozyatağı - Altunizade - Taksim",
            "bus",
            "E53935",
            ["stop_bostanci", "stop_kozyatagi", "stop_altunizade", "stop_besiktas", "stop_taksim"],
        ),
        (
            "kocaeli_200",
            "kocaeli_ulasimpark",
            "kocaeli",
            "200",
            "İzmit Otogar - İzmit Merkez - Gebze - Kartal Metro",
            "bus",
            "00838F",
            [
                "stop_izmit_otogar",
                "stop_izmit_kent_meydani",
                "stop_izmit_gar",
                "stop_derince",
                "stop_korfez",
                "stop_dilovasi",
                "stop_gebze_merkez",
                "stop_tuzla",
                "stop_pendik",
                "stop_kartal",
            ],
        ),
        (
            "kocaeli_250",
            "kocaeli_ulasimpark",
            "kocaeli",
            "250",
            "İzmit Otogar - İzmit Merkez - Sabiha Gökçen",
            "bus",
            "00695C",
            ["stop_izmit_otogar", "stop_izmit_kent_meydani", "stop_izmit_gar", "stop_gebze_merkez", "stop_sabiha"],
        ),
        (
            "kocaeli_akcaray_t1",
            "kocaeli_ulasimpark",
            "kocaeli",
            "Akçaray T1",
            "Sekapark - İzmit Gar - Kent Meydanı - Otogar",
            "tram",
            "43A047",
            ["stop_izmit_sekapark", "stop_izmit_gar", "stop_izmit_kent_meydani", "stop_izmit_otogar"],
        ),
        (
            "kocaeli_21",
            "kocaeli_ulasimpark",
            "kocaeli",
            "21",
            "İzmit Gar - Kent Meydanı - Umuttepe",
            "bus",
            "1E88E5",
            ["stop_izmit_gar", "stop_izmit_kent_meydani", "stop_umuttepe"],
        ),
    ]

    for rid, aid, city, short_name, long_name, mode, color, stop_seq in route_defs:
        ds.routes[rid] = Route(
            id=rid,
            agency_id=aid,
            city=city,
            short_name=short_name,
            long_name=long_name,
            mode=mode,
            color=color,
            text_color="FFFFFF",
        )
        mode_bit = MODE_BITS[mode]
        for sid in stop_seq:
            ds.stops[sid].mode_mask |= mode_bit

        # Outbound (dir 0) and Inbound (dir 1)
        for dir_id, seq in ((0, stop_seq), (1, list(reversed(stop_seq)))):
            headsign = ds.stops[seq[-1]].name
            pts = [(ds.stops[s].lat, ds.stops[s].lon) for s in seq]
            pid = f"{rid}:d{dir_id}"
            ds.patterns[pid] = Pattern(
                id=pid,
                route_id=rid,
                direction_id=dir_id,
                headsign=headsign,
                stop_ids=seq,
                shape_points=pts,
            )

    return ds
