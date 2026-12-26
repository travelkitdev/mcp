/**
 * Curated offline reference dataset of 165 major global airports and 27 metropolitan area groupings
 * (25 official IATA metro codes + 2 TravelKit multi-airport convenience groupings: SFO, MIA).
 * Provenance: Independently curated factual reference subset using public-domain aeronautical /
 * OurAirports-compatible WGS84 decimal degrees (rounded to 4 decimals; NOT derived from ODbL OpenFlights)
 * and canonical IANA TZDB timezone identifiers. See repository LICENSE-DATA.md.
 */

export interface Airport {
  readonly iata: string;
  readonly icao: string;
  readonly name: string;
  readonly city: string;
  readonly country: string;
  readonly countryName: string;
  readonly lat: number;
  readonly lon: number;
  readonly tz: string;
  readonly metro?: string;
  /** True for territories where EU law (including EC 261/2004) is legally suspended (e.g. ECN under Protocol No. 10). */
  readonly euAcquisSuspended?: boolean;
  readonly note?: string;
}

export interface MetroArea {
  readonly code: string;
  readonly codeType: "iata-metro" | "travelkit-metro-group";
  readonly name: string;
  readonly country: string;
  readonly countryName: string;
  readonly tz: string;
  readonly airports: readonly string[];
}

export const AIRPORTS: readonly Airport[] = [
  // ---- Europe ---------------------------------------------------------------------------------
  { iata: "LHR", icao: "EGLL", name: "London Heathrow Airport", city: "London", country: "GB", countryName: "United Kingdom", lat: 51.47, lon: -0.4543, tz: "Europe/London", metro: "LON" },
  { iata: "LGW", icao: "EGKK", name: "London Gatwick Airport", city: "London", country: "GB", countryName: "United Kingdom", lat: 51.1537, lon: -0.1821, tz: "Europe/London", metro: "LON" },
  { iata: "STN", icao: "EGSS", name: "London Stansted Airport", city: "London", country: "GB", countryName: "United Kingdom", lat: 51.885, lon: 0.235, tz: "Europe/London", metro: "LON" },
  { iata: "LTN", icao: "EGGW", name: "London Luton Airport", city: "London", country: "GB", countryName: "United Kingdom", lat: 51.8747, lon: -0.3683, tz: "Europe/London", metro: "LON" },
  { iata: "LCY", icao: "EGLC", name: "London City Airport", city: "London", country: "GB", countryName: "United Kingdom", lat: 51.5053, lon: 0.0553, tz: "Europe/London", metro: "LON" },
  { iata: "MAN", icao: "EGCC", name: "Manchester Airport", city: "Manchester", country: "GB", countryName: "United Kingdom", lat: 53.3537, lon: -2.275, tz: "Europe/London" },
  { iata: "EDI", icao: "EGPH", name: "Edinburgh Airport", city: "Edinburgh", country: "GB", countryName: "United Kingdom", lat: 55.95, lon: -3.3725, tz: "Europe/London" },
  { iata: "DUB", icao: "EIDW", name: "Dublin Airport", city: "Dublin", country: "IE", countryName: "Ireland", lat: 53.4213, lon: -6.2701, tz: "Europe/Dublin" },
  { iata: "CDG", icao: "LFPG", name: "Paris Charles de Gaulle Airport", city: "Paris", country: "FR", countryName: "France", lat: 49.0097, lon: 2.5479, tz: "Europe/Paris", metro: "PAR" },
  { iata: "ORY", icao: "LFPO", name: "Paris Orly Airport", city: "Paris", country: "FR", countryName: "France", lat: 48.7262, lon: 2.3652, tz: "Europe/Paris", metro: "PAR" },
  { iata: "NCE", icao: "LFMN", name: "Nice Cote d'Azur Airport", city: "Nice", country: "FR", countryName: "France", lat: 43.6584, lon: 7.2159, tz: "Europe/Paris" },
  { iata: "FRA", icao: "EDDF", name: "Frankfurt Airport", city: "Frankfurt", country: "DE", countryName: "Germany", lat: 50.0379, lon: 8.5622, tz: "Europe/Berlin" },
  { iata: "MUC", icao: "EDDM", name: "Munich Airport", city: "Munich", country: "DE", countryName: "Germany", lat: 48.3538, lon: 11.7861, tz: "Europe/Berlin" },
  { iata: "BER", icao: "EDDB", name: "Berlin Brandenburg Airport", city: "Berlin", country: "DE", countryName: "Germany", lat: 52.3667, lon: 13.5033, tz: "Europe/Berlin", metro: "BER" },
  { iata: "DUS", icao: "EDDL", name: "Dusseldorf Airport", city: "Dusseldorf", country: "DE", countryName: "Germany", lat: 51.2895, lon: 6.7668, tz: "Europe/Berlin" },
  { iata: "HAM", icao: "EDDH", name: "Hamburg Airport", city: "Hamburg", country: "DE", countryName: "Germany", lat: 53.6304, lon: 9.9882, tz: "Europe/Berlin" },
  { iata: "AMS", icao: "EHAM", name: "Amsterdam Airport Schiphol", city: "Amsterdam", country: "NL", countryName: "Netherlands", lat: 52.3105, lon: 4.7683, tz: "Europe/Amsterdam" },
  { iata: "BRU", icao: "EBBR", name: "Brussels Airport", city: "Brussels", country: "BE", countryName: "Belgium", lat: 50.9014, lon: 4.4844, tz: "Europe/Brussels" },
  { iata: "ZRH", icao: "LSZH", name: "Zurich Airport", city: "Zurich", country: "CH", countryName: "Switzerland", lat: 47.4647, lon: 8.5492, tz: "Europe/Zurich" },
  { iata: "GVA", icao: "LSGG", name: "Geneva Airport", city: "Geneva", country: "CH", countryName: "Switzerland", lat: 46.2381, lon: 6.1089, tz: "Europe/Zurich" },
  { iata: "VIE", icao: "LOWW", name: "Vienna International Airport", city: "Vienna", country: "AT", countryName: "Austria", lat: 48.1103, lon: 16.5697, tz: "Europe/Vienna" },
  { iata: "MAD", icao: "LEMD", name: "Adolfo Suarez Madrid-Barajas Airport", city: "Madrid", country: "ES", countryName: "Spain", lat: 40.4983, lon: -3.5676, tz: "Europe/Madrid" },
  { iata: "BCN", icao: "LEBL", name: "Josep Tarradellas Barcelona-El Prat Airport", city: "Barcelona", country: "ES", countryName: "Spain", lat: 41.2974, lon: 2.0833, tz: "Europe/Madrid" },
  { iata: "PMI", icao: "LEPA", name: "Palma de Mallorca Airport", city: "Palma de Mallorca", country: "ES", countryName: "Spain", lat: 39.5517, lon: 2.7388, tz: "Europe/Madrid" },
  { iata: "AGP", icao: "LEMG", name: "Malaga-Costa del Sol Airport", city: "Malaga", country: "ES", countryName: "Spain", lat: 36.6749, lon: -4.4991, tz: "Europe/Madrid" },
  { iata: "LPA", icao: "GCLP", name: "Gran Canaria Airport", city: "Las Palmas", country: "ES", countryName: "Spain", lat: 27.9319, lon: -15.3866, tz: "Atlantic/Canary" },
  { iata: "TFS", icao: "GCTS", name: "Tenerife South Airport", city: "Tenerife", country: "ES", countryName: "Spain", lat: 28.0445, lon: -16.5725, tz: "Atlantic/Canary" },
  { iata: "LIS", icao: "LPPT", name: "Humberto Delgado Airport", city: "Lisbon", country: "PT", countryName: "Portugal", lat: 38.7742, lon: -9.1342, tz: "Europe/Lisbon" },
  { iata: "OPO", icao: "LPPR", name: "Francisco Sa Carneiro Airport", city: "Porto", country: "PT", countryName: "Portugal", lat: 41.2481, lon: -8.6814, tz: "Europe/Lisbon" },
  { iata: "FAO", icao: "LPFR", name: "Faro Airport", city: "Faro", country: "PT", countryName: "Portugal", lat: 37.0144, lon: -7.9659, tz: "Europe/Lisbon" },
  { iata: "FNC", icao: "LPMA", name: "Cristiano Ronaldo Madeira International Airport", city: "Funchal", country: "PT", countryName: "Portugal", lat: 32.6979, lon: -16.7745, tz: "Atlantic/Madeira" },
  { iata: "FCO", icao: "LIRF", name: "Leonardo da Vinci-Fiumicino Airport", city: "Rome", country: "IT", countryName: "Italy", lat: 41.8003, lon: 12.2389, tz: "Europe/Rome", metro: "ROM" },
  { iata: "CIA", icao: "LIRA", name: "Ciampino-G. B. Pastine International Airport", city: "Rome", country: "IT", countryName: "Italy", lat: 41.7994, lon: 12.5949, tz: "Europe/Rome", metro: "ROM" },
  { iata: "MXP", icao: "LIMC", name: "Milan Malpensa Airport", city: "Milan", country: "IT", countryName: "Italy", lat: 45.6306, lon: 8.7281, tz: "Europe/Rome", metro: "MIL" },
  { iata: "LIN", icao: "LIML", name: "Milan Linate Airport", city: "Milan", country: "IT", countryName: "Italy", lat: 45.4451, lon: 9.2767, tz: "Europe/Rome", metro: "MIL" },
  { iata: "BGY", icao: "LIME", name: "Il Caravaggio International Airport (Bergamo)", city: "Milan", country: "IT", countryName: "Italy", lat: 45.6739, lon: 9.7042, tz: "Europe/Rome", metro: "MIL" },
  { iata: "VCE", icao: "LIPZ", name: "Venice Marco Polo Airport", city: "Venice", country: "IT", countryName: "Italy", lat: 45.5053, lon: 12.3519, tz: "Europe/Rome" },
  { iata: "ATH", icao: "LGAV", name: "Athens International Airport", city: "Athens", country: "GR", countryName: "Greece", lat: 37.9364, lon: 23.9445, tz: "Europe/Athens" },
  { iata: "RHO", icao: "LGRP", name: "Rhodes International Airport (Diagoras)", city: "Rhodes", country: "GR", countryName: "Greece", lat: 36.4054, lon: 28.0862, tz: "Europe/Athens" },
  { iata: "CFU", icao: "LGKR", name: "Corfu International Airport (Ioannis Kapodistrias)", city: "Corfu", country: "GR", countryName: "Greece", lat: 39.6019, lon: 19.9117, tz: "Europe/Athens" },
  { iata: "SPU", icao: "LDSP", name: "Split Airport", city: "Split", country: "HR", countryName: "Croatia", lat: 43.5389, lon: 16.298, tz: "Europe/Zagreb" },
  { iata: "DBV", icao: "LDDU", name: "Dubrovnik Airport", city: "Dubrovnik", country: "HR", countryName: "Croatia", lat: 42.5614, lon: 18.2682, tz: "Europe/Zagreb" },
  { iata: "IST", icao: "LTFM", name: "Istanbul Airport", city: "Istanbul", country: "TR", countryName: "Türkiye", lat: 41.2753, lon: 28.7519, tz: "Europe/Istanbul", metro: "IST" },
  { iata: "SAW", icao: "LTFJ", name: "Istanbul Sabiha Gokcen International Airport", city: "Istanbul", country: "TR", countryName: "Türkiye", lat: 40.8986, lon: 29.3092, tz: "Europe/Istanbul", metro: "IST" },
  { iata: "AYT", icao: "LTAI", name: "Antalya Airport", city: "Antalya", country: "TR", countryName: "Türkiye", lat: 36.8987, lon: 30.8005, tz: "Europe/Istanbul" },
  { iata: "ESB", icao: "LTAC", name: "Ankara Esenboga Airport", city: "Ankara", country: "TR", countryName: "Türkiye", lat: 40.1281, lon: 32.9951, tz: "Europe/Istanbul" },
  { iata: "ADB", icao: "LTBJ", name: "Izmir Adnan Menderes Airport", city: "Izmir", country: "TR", countryName: "Türkiye", lat: 38.2924, lon: 27.157, tz: "Europe/Istanbul" },
  { iata: "DLM", icao: "LTBS", name: "Dalaman Airport", city: "Dalaman", country: "TR", countryName: "Türkiye", lat: 36.7131, lon: 28.7925, tz: "Europe/Istanbul" },
  { iata: "BJV", icao: "LTFE", name: "Milas-Bodrum Airport", city: "Bodrum", country: "TR", countryName: "Türkiye", lat: 37.2506, lon: 27.6643, tz: "Europe/Istanbul" },
  { iata: "TZX", icao: "LTCG", name: "Trabzon Airport", city: "Trabzon", country: "TR", countryName: "Türkiye", lat: 40.9951, lon: 39.7897, tz: "Europe/Istanbul" },
  { iata: "GZT", icao: "LTAJ", name: "Gaziantep Oguzeli International Airport", city: "Gaziantep", country: "TR", countryName: "Türkiye", lat: 36.9472, lon: 37.4787, tz: "Europe/Istanbul" },
  { iata: "ASR", icao: "LTAU", name: "Kayseri Erkilet Airport", city: "Kayseri", country: "TR", countryName: "Türkiye", lat: 38.7704, lon: 35.4954, tz: "Europe/Istanbul" },
  { iata: "COV", icao: "LTDB", name: "Çukurova International Airport", city: "Adana / Mersin", country: "TR", countryName: "Türkiye", lat: 36.8983, lon: 35.07, tz: "Europe/Istanbul", note: "Opened August 2024 as the primary commercial airport serving Adana, Mersin, and the Çukurova region (replacing ADA)." },
  { iata: "ADA", icao: "LTAF", name: "Adana Şakirpaşa Airport (Legacy)", city: "Adana", country: "TR", countryName: "Türkiye", lat: 36.9822, lon: 35.2804, tz: "Europe/Istanbul", note: "Closed to scheduled commercial passenger flights in August 2024; commercial traffic moved to Çukurova International Airport (COV)." },
  { iata: "NAV", icao: "LTAZ", name: "Nevşehir Kapadokya Airport", city: "Nevşehir", country: "TR", countryName: "Türkiye", lat: 38.7719, lon: 34.5345, tz: "Europe/Istanbul" },
  { iata: "GZP", icao: "LTFG", name: "Gazipaşa-Alanya Airport", city: "Alanya", country: "TR", countryName: "Türkiye", lat: 36.2992, lon: 32.3006, tz: "Europe/Istanbul" },
  { iata: "KYA", icao: "LTAN", name: "Konya Airport", city: "Konya", country: "TR", countryName: "Türkiye", lat: 37.979, lon: 32.5619, tz: "Europe/Istanbul" },
  { iata: "SZF", icao: "LTFH", name: "Samsun-Çarşamba Airport", city: "Samsun", country: "TR", countryName: "Türkiye", lat: 41.2545, lon: 36.5671, tz: "Europe/Istanbul" },
  { iata: "DIY", icao: "LTCC", name: "Diyarbakır Airport", city: "Diyarbakır", country: "TR", countryName: "Türkiye", lat: 37.8939, lon: 40.201, tz: "Europe/Istanbul" },
  { iata: "ERZ", icao: "LTCE", name: "Erzurum Airport", city: "Erzurum", country: "TR", countryName: "Türkiye", lat: 39.9565, lon: 41.1702, tz: "Europe/Istanbul" },
  { iata: "VAN", icao: "LTCI", name: "Van Ferit Melen Airport", city: "Van", country: "TR", countryName: "Türkiye", lat: 38.4682, lon: 43.3323, tz: "Europe/Istanbul" },
  { iata: "ECN", icao: "LCEN", name: "Ercan International Airport", city: "Nicosia", country: "CY", countryName: "Cyprus", lat: 35.1547, lon: 33.4961, tz: "Asia/Nicosia", euAcquisSuspended: true, note: "Northern Cyprus — EU law (including Regulation (EC) No 261/2004) is suspended under Protocol No. 10 to the 2003 Act of Accession. Flights between Türkiye and ECN are assessed under SHY-YOLCU rather than EU261." },
  { iata: "LCA", icao: "LCLK", name: "Larnaca International Airport", city: "Larnaca", country: "CY", countryName: "Cyprus", lat: 34.8751, lon: 33.6249, tz: "Asia/Nicosia" },
  { iata: "PFO", icao: "LCPH", name: "Paphos International Airport", city: "Paphos", country: "CY", countryName: "Cyprus", lat: 34.718, lon: 32.4857, tz: "Asia/Nicosia" },
  { iata: "SVO", icao: "UUEE", name: "Sheremetyevo International Airport", city: "Moscow", country: "RU", countryName: "Russia", lat: 55.9726, lon: 37.4146, tz: "Europe/Moscow" },
  // ---- EU Outermost Regions (French Overseas Departments, TFEU Art. 355(1)) -------------------
  { iata: "RUN", icao: "FMEE", name: "Roland Garros Airport", city: "Saint-Denis", country: "RE", countryName: "Réunion (France)", lat: -20.8871, lon: 55.5103, tz: "Indian/Reunion" },
  { iata: "PTP", icao: "TFFR", name: "Pointe-à-Pitre International Airport", city: "Pointe-à-Pitre", country: "GP", countryName: "Guadeloupe (France)", lat: 16.2653, lon: -61.5318, tz: "America/Guadeloupe" },
  { iata: "FDF", icao: "TFFF", name: "Martinique Aimé Césaire International Airport", city: "Fort-de-France", country: "MQ", countryName: "Martinique (France)", lat: 14.591, lon: -61.0032, tz: "America/Martinique" },
  { iata: "CPH", icao: "EKCH", name: "Copenhagen Airport", city: "Copenhagen", country: "DK", countryName: "Denmark", lat: 55.618, lon: 12.656, tz: "Europe/Copenhagen" },
  { iata: "ARN", icao: "ESSA", name: "Stockholm Arlanda Airport", city: "Stockholm", country: "SE", countryName: "Sweden", lat: 59.6519, lon: 17.9186, tz: "Europe/Stockholm", metro: "STO" },
  { iata: "OSL", icao: "ENGM", name: "Oslo Gardermoen Airport", city: "Oslo", country: "NO", countryName: "Norway", lat: 60.1939, lon: 11.1004, tz: "Europe/Oslo" },
  { iata: "HEL", icao: "EFHK", name: "Helsinki-Vantaa Airport", city: "Helsinki", country: "FI", countryName: "Finland", lat: 60.3172, lon: 24.9633, tz: "Europe/Helsinki" },
  { iata: "WAW", icao: "EPWA", name: "Warsaw Chopin Airport", city: "Warsaw", country: "PL", countryName: "Poland", lat: 52.1657, lon: 20.9671, tz: "Europe/Warsaw" },
  { iata: "PRG", icao: "LKPR", name: "Vaclav Havel Airport Prague", city: "Prague", country: "CZ", countryName: "Czechia", lat: 50.1008, lon: 14.26, tz: "Europe/Prague" },
  { iata: "BUD", icao: "LHBP", name: "Budapest Ferenc Liszt International Airport", city: "Budapest", country: "HU", countryName: "Hungary", lat: 47.4369, lon: 19.2556, tz: "Europe/Budapest" },
  { iata: "OTP", icao: "LROP", name: "Henri Coanda International Airport", city: "Bucharest", country: "RO", countryName: "Romania", lat: 44.5711, lon: 26.085, tz: "Europe/Bucharest" },
  { iata: "KEF", icao: "BIKF", name: "Keflavik International Airport", city: "Reykjavik", country: "IS", countryName: "Iceland", lat: 63.985, lon: -22.6056, tz: "Atlantic/Reykjavik" },

  // ---- North America --------------------------------------------------------------------------
  { iata: "JFK", icao: "KJFK", name: "John F. Kennedy International Airport", city: "New York", country: "US", countryName: "United States", lat: 40.6413, lon: -73.7781, tz: "America/New_York", metro: "NYC" },
  { iata: "EWR", icao: "KEWR", name: "Newark Liberty International Airport", city: "Newark", country: "US", countryName: "United States", lat: 40.6895, lon: -74.1745, tz: "America/New_York", metro: "NYC" },
  { iata: "LGA", icao: "KLGA", name: "LaGuardia Airport", city: "New York", country: "US", countryName: "United States", lat: 40.7769, lon: -73.874, tz: "America/New_York", metro: "NYC" },
  { iata: "LAX", icao: "KLAX", name: "Los Angeles International Airport", city: "Los Angeles", country: "US", countryName: "United States", lat: 33.9416, lon: -118.4085, tz: "America/Los_Angeles" },
  { iata: "SFO", icao: "KSFO", name: "San Francisco International Airport", city: "San Francisco", country: "US", countryName: "United States", lat: 37.6213, lon: -122.379, tz: "America/Los_Angeles", metro: "SFO" },
  { iata: "OAK", icao: "KOAK", name: "Oakland International Airport", city: "Oakland", country: "US", countryName: "United States", lat: 37.7213, lon: -122.2208, tz: "America/Los_Angeles", metro: "SFO" },
  { iata: "SJC", icao: "KSJC", name: "San Jose Mineta International Airport", city: "San Jose", country: "US", countryName: "United States", lat: 37.3639, lon: -121.9289, tz: "America/Los_Angeles", metro: "SFO" },
  { iata: "ORD", icao: "KORD", name: "Chicago O'Hare International Airport", city: "Chicago", country: "US", countryName: "United States", lat: 41.9742, lon: -87.9073, tz: "America/Chicago", metro: "CHI" },
  { iata: "MDW", icao: "KMDW", name: "Chicago Midway International Airport", city: "Chicago", country: "US", countryName: "United States", lat: 41.7868, lon: -87.7522, tz: "America/Chicago", metro: "CHI" },
  { iata: "ATL", icao: "KATL", name: "Hartsfield-Jackson Atlanta International Airport", city: "Atlanta", country: "US", countryName: "United States", lat: 33.6407, lon: -84.4277, tz: "America/New_York" },
  { iata: "DFW", icao: "KDFW", name: "Dallas/Fort Worth International Airport", city: "Dallas", country: "US", countryName: "United States", lat: 32.8998, lon: -97.0403, tz: "America/Chicago", metro: "DFW" },
  { iata: "DAL", icao: "KDAL", name: "Dallas Love Field", city: "Dallas", country: "US", countryName: "United States", lat: 32.8471, lon: -96.8518, tz: "America/Chicago", metro: "DFW" },
  { iata: "DEN", icao: "KDEN", name: "Denver International Airport", city: "Denver", country: "US", countryName: "United States", lat: 39.8561, lon: -104.6737, tz: "America/Denver" },
  { iata: "SEA", icao: "KSEA", name: "Seattle-Tacoma International Airport", city: "Seattle", country: "US", countryName: "United States", lat: 47.4502, lon: -122.3088, tz: "America/Los_Angeles" },
  { iata: "BOS", icao: "KBOS", name: "Boston Logan International Airport", city: "Boston", country: "US", countryName: "United States", lat: 42.3656, lon: -71.0096, tz: "America/New_York" },
  { iata: "MIA", icao: "KMIA", name: "Miami International Airport", city: "Miami", country: "US", countryName: "United States", lat: 25.7959, lon: -80.287, tz: "America/New_York", metro: "MIA" },
  { iata: "FLL", icao: "KFLL", name: "Fort Lauderdale-Hollywood International Airport", city: "Fort Lauderdale", country: "US", countryName: "United States", lat: 26.0726, lon: -80.1527, tz: "America/New_York", metro: "MIA" },
  { iata: "MCO", icao: "KMCO", name: "Orlando International Airport", city: "Orlando", country: "US", countryName: "United States", lat: 28.4312, lon: -81.3081, tz: "America/New_York" },
  { iata: "IAD", icao: "KIAD", name: "Washington Dulles International Airport", city: "Washington", country: "US", countryName: "United States", lat: 38.9531, lon: -77.4565, tz: "America/New_York", metro: "WAS" },
  { iata: "DCA", icao: "KDCA", name: "Ronald Reagan Washington National Airport", city: "Washington", country: "US", countryName: "United States", lat: 38.8512, lon: -77.0402, tz: "America/New_York", metro: "WAS" },
  { iata: "BWI", icao: "KBWI", name: "Baltimore/Washington International Airport", city: "Baltimore", country: "US", countryName: "United States", lat: 39.1774, lon: -76.6684, tz: "America/New_York", metro: "WAS" },
  { iata: "IAH", icao: "KIAH", name: "George Bush Intercontinental Airport", city: "Houston", country: "US", countryName: "United States", lat: 29.9902, lon: -95.3368, tz: "America/Chicago", metro: "HOU" },
  { iata: "HOU", icao: "KHOU", name: "William P. Hobby Airport", city: "Houston", country: "US", countryName: "United States", lat: 29.6454, lon: -95.2789, tz: "America/Chicago", metro: "HOU" },
  { iata: "PHX", icao: "KPHX", name: "Phoenix Sky Harbor International Airport", city: "Phoenix", country: "US", countryName: "United States", lat: 33.4342, lon: -112.0116, tz: "America/Phoenix" },
  { iata: "LAS", icao: "KLAS", name: "Harry Reid International Airport", city: "Las Vegas", country: "US", countryName: "United States", lat: 36.084, lon: -115.1537, tz: "America/Los_Angeles" },
  { iata: "MSP", icao: "KMSP", name: "Minneapolis-Saint Paul International Airport", city: "Minneapolis", country: "US", countryName: "United States", lat: 44.8848, lon: -93.2223, tz: "America/Chicago" },
  { iata: "DTW", icao: "KDTW", name: "Detroit Metropolitan Wayne County Airport", city: "Detroit", country: "US", countryName: "United States", lat: 42.2162, lon: -83.3554, tz: "America/Detroit" },
  { iata: "PHL", icao: "KPHL", name: "Philadelphia International Airport", city: "Philadelphia", country: "US", countryName: "United States", lat: 39.8729, lon: -75.2437, tz: "America/New_York" },
  { iata: "HNL", icao: "PHNL", name: "Daniel K. Inouye International Airport", city: "Honolulu", country: "US", countryName: "United States", lat: 21.3187, lon: -157.9225, tz: "Pacific/Honolulu" },
  { iata: "YYZ", icao: "CYYZ", name: "Toronto Pearson International Airport", city: "Toronto", country: "CA", countryName: "Canada", lat: 43.6777, lon: -79.6248, tz: "America/Toronto", metro: "YTO" },
  { iata: "YTZ", icao: "CYTZ", name: "Billy Bishop Toronto City Airport", city: "Toronto", country: "CA", countryName: "Canada", lat: 43.6275, lon: -79.3962, tz: "America/Toronto", metro: "YTO" },
  { iata: "YVR", icao: "CYVR", name: "Vancouver International Airport", city: "Vancouver", country: "CA", countryName: "Canada", lat: 49.1967, lon: -123.1815, tz: "America/Vancouver" },
  { iata: "YUL", icao: "CYUL", name: "Montreal-Pierre Elliott Trudeau International Airport", city: "Montreal", country: "CA", countryName: "Canada", lat: 45.4706, lon: -73.7408, tz: "America/Toronto", metro: "YMQ" },
  { iata: "MEX", icao: "MMMX", name: "Benito Juarez International Airport", city: "Mexico City", country: "MX", countryName: "Mexico", lat: 19.4361, lon: -99.0719, tz: "America/Mexico_City" },
  { iata: "CUN", icao: "MMUN", name: "Cancun International Airport", city: "Cancun", country: "MX", countryName: "Mexico", lat: 21.0365, lon: -86.8771, tz: "America/Cancun" },

  // ---- Middle East & Africa -------------------------------------------------------------------
  { iata: "DXB", icao: "OMDB", name: "Dubai International Airport", city: "Dubai", country: "AE", countryName: "United Arab Emirates", lat: 25.2532, lon: 55.3657, tz: "Asia/Dubai", metro: "DXB" },
  { iata: "DWC", icao: "OMDW", name: "Al Maktoum International Airport", city: "Dubai", country: "AE", countryName: "United Arab Emirates", lat: 24.8964, lon: 55.1614, tz: "Asia/Dubai", metro: "DXB" },
  { iata: "AUH", icao: "OMAA", name: "Zayed International Airport", city: "Abu Dhabi", country: "AE", countryName: "United Arab Emirates", lat: 24.433, lon: 54.6511, tz: "Asia/Dubai" },
  { iata: "DOH", icao: "OTHH", name: "Hamad International Airport", city: "Doha", country: "QA", countryName: "Qatar", lat: 25.2731, lon: 51.6081, tz: "Asia/Qatar" },
  { iata: "RUH", icao: "OERK", name: "King Khalid International Airport", city: "Riyadh", country: "SA", countryName: "Saudi Arabia", lat: 24.9576, lon: 46.6988, tz: "Asia/Riyadh" },
  { iata: "JED", icao: "OEJN", name: "King Abdulaziz International Airport", city: "Jeddah", country: "SA", countryName: "Saudi Arabia", lat: 21.6796, lon: 39.1565, tz: "Asia/Riyadh" },
  { iata: "CAI", icao: "HECA", name: "Cairo International Airport", city: "Cairo", country: "EG", countryName: "Egypt", lat: 30.1219, lon: 31.4056, tz: "Africa/Cairo" },
  { iata: "SSH", icao: "HESH", name: "Sharm El Sheikh International Airport", city: "Sharm El Sheikh", country: "EG", countryName: "Egypt", lat: 27.9773, lon: 34.395, tz: "Africa/Cairo" },
  { iata: "HRG", icao: "HEGN", name: "Hurghada International Airport", city: "Hurghada", country: "EG", countryName: "Egypt", lat: 27.1783, lon: 33.7994, tz: "Africa/Cairo" },
  { iata: "TLV", icao: "LLBG", name: "Ben Gurion Airport", city: "Tel Aviv", country: "IL", countryName: "Israel", lat: 32.0114, lon: 34.8867, tz: "Asia/Jerusalem" },
  { iata: "AMM", icao: "OJAI", name: "Queen Alia International Airport", city: "Amman", country: "JO", countryName: "Jordan", lat: 31.7226, lon: 35.9932, tz: "Asia/Amman" },
  { iata: "JNB", icao: "FAOR", name: "O. R. Tambo International Airport", city: "Johannesburg", country: "ZA", countryName: "South Africa", lat: -26.1392, lon: 28.246, tz: "Africa/Johannesburg" },
  { iata: "CPT", icao: "FACT", name: "Cape Town International Airport", city: "Cape Town", country: "ZA", countryName: "South Africa", lat: -33.9648, lon: 18.6017, tz: "Africa/Johannesburg" },
  { iata: "ADD", icao: "HAAB", name: "Addis Ababa Bole International Airport", city: "Addis Ababa", country: "ET", countryName: "Ethiopia", lat: 8.9779, lon: 38.7993, tz: "Africa/Addis_Ababa" },
  { iata: "NBO", icao: "HKJK", name: "Jomo Kenyatta International Airport", city: "Nairobi", country: "KE", countryName: "Kenya", lat: -1.3192, lon: 36.9278, tz: "Africa/Nairobi" },
  { iata: "CMN", icao: "GMMN", name: "Mohammed V International Airport", city: "Casablanca", country: "MA", countryName: "Morocco", lat: 33.3675, lon: -7.5899, tz: "Africa/Casablanca" },

  // ---- Asia -----------------------------------------------------------------------------------
  { iata: "HND", icao: "RJTT", name: "Tokyo Haneda Airport", city: "Tokyo", country: "JP", countryName: "Japan", lat: 35.5494, lon: 139.7798, tz: "Asia/Tokyo", metro: "TYO" },
  { iata: "NRT", icao: "RJAA", name: "Narita International Airport", city: "Tokyo", country: "JP", countryName: "Japan", lat: 35.772, lon: 140.3929, tz: "Asia/Tokyo", metro: "TYO" },
  { iata: "KIX", icao: "RJBB", name: "Kansai International Airport", city: "Osaka", country: "JP", countryName: "Japan", lat: 34.4347, lon: 135.244, tz: "Asia/Tokyo", metro: "OSA" },
  { iata: "ITM", icao: "RJOO", name: "Osaka International Airport (Itami)", city: "Osaka", country: "JP", countryName: "Japan", lat: 34.7855, lon: 135.4382, tz: "Asia/Tokyo", metro: "OSA" },
  { iata: "ICN", icao: "RKSI", name: "Incheon International Airport", city: "Seoul", country: "KR", countryName: "South Korea", lat: 37.4602, lon: 126.4407, tz: "Asia/Seoul", metro: "SEL" },
  { iata: "GMP", icao: "RKSS", name: "Gimpo International Airport", city: "Seoul", country: "KR", countryName: "South Korea", lat: 37.5583, lon: 126.7906, tz: "Asia/Seoul", metro: "SEL" },
  { iata: "PEK", icao: "ZBAA", name: "Beijing Capital International Airport", city: "Beijing", country: "CN", countryName: "China", lat: 40.0799, lon: 116.6031, tz: "Asia/Shanghai", metro: "BJS" },
  { iata: "PKX", icao: "ZBAD", name: "Beijing Daxing International Airport", city: "Beijing", country: "CN", countryName: "China", lat: 39.5098, lon: 116.4105, tz: "Asia/Shanghai", metro: "BJS" },
  { iata: "PVG", icao: "ZSPD", name: "Shanghai Pudong International Airport", city: "Shanghai", country: "CN", countryName: "China", lat: 31.1443, lon: 121.8083, tz: "Asia/Shanghai", metro: "SHA" },
  { iata: "SHA", icao: "ZSSS", name: "Shanghai Hongqiao International Airport", city: "Shanghai", country: "CN", countryName: "China", lat: 31.1979, lon: 121.3363, tz: "Asia/Shanghai", metro: "SHA" },
  { iata: "CAN", icao: "ZGGG", name: "Guangzhou Baiyun International Airport", city: "Guangzhou", country: "CN", countryName: "China", lat: 23.3924, lon: 113.2988, tz: "Asia/Shanghai" },
  { iata: "HKG", icao: "VHHH", name: "Hong Kong International Airport", city: "Hong Kong", country: "HK", countryName: "Hong Kong", lat: 22.308, lon: 113.9185, tz: "Asia/Hong_Kong" },
  { iata: "TPE", icao: "RCTP", name: "Taiwan Taoyuan International Airport", city: "Taipei", country: "TW", countryName: "Taiwan", lat: 25.0797, lon: 121.2342, tz: "Asia/Taipei", metro: "TPE" },
  { iata: "TSA", icao: "RCSS", name: "Taipei Songshan Airport", city: "Taipei", country: "TW", countryName: "Taiwan", lat: 25.0694, lon: 121.5525, tz: "Asia/Taipei", metro: "TPE" },
  { iata: "SIN", icao: "WSSS", name: "Singapore Changi Airport", city: "Singapore", country: "SG", countryName: "Singapore", lat: 1.3644, lon: 103.9915, tz: "Asia/Singapore" },
  { iata: "BKK", icao: "VTBS", name: "Suvarnabhumi Airport", city: "Bangkok", country: "TH", countryName: "Thailand", lat: 13.69, lon: 100.7501, tz: "Asia/Bangkok", metro: "BKK" },
  { iata: "DMK", icao: "VTBD", name: "Don Mueang International Airport", city: "Bangkok", country: "TH", countryName: "Thailand", lat: 13.9126, lon: 100.6067, tz: "Asia/Bangkok", metro: "BKK" },
  { iata: "KUL", icao: "WMKK", name: "Kuala Lumpur International Airport", city: "Kuala Lumpur", country: "MY", countryName: "Malaysia", lat: 2.7456, lon: 101.7099, tz: "Asia/Kuala_Lumpur" },
  { iata: "CGK", icao: "WIII", name: "Soekarno-Hatta International Airport", city: "Jakarta", country: "ID", countryName: "Indonesia", lat: -6.1256, lon: 106.6559, tz: "Asia/Jakarta" },
  { iata: "MNL", icao: "RPLL", name: "Ninoy Aquino International Airport", city: "Manila", country: "PH", countryName: "Philippines", lat: 14.5086, lon: 121.0198, tz: "Asia/Manila" },
  { iata: "SGN", icao: "VVTS", name: "Tan Son Nhat International Airport", city: "Ho Chi Minh City", country: "VN", countryName: "Vietnam", lat: 10.8188, lon: 106.652, tz: "Asia/Ho_Chi_Minh" },
  { iata: "DEL", icao: "VIDP", name: "Indira Gandhi International Airport", city: "New Delhi", country: "IN", countryName: "India", lat: 28.5562, lon: 77.1, tz: "Asia/Kolkata" },
  { iata: "BOM", icao: "VABB", name: "Chhatrapati Shivaji Maharaj International Airport", city: "Mumbai", country: "IN", countryName: "India", lat: 19.0896, lon: 72.8656, tz: "Asia/Kolkata" },
  { iata: "BLR", icao: "VOBL", name: "Kempegowda International Airport", city: "Bengaluru", country: "IN", countryName: "India", lat: 13.1986, lon: 77.7066, tz: "Asia/Kolkata" },

  // ---- Oceania --------------------------------------------------------------------------------
  { iata: "SYD", icao: "YSSY", name: "Sydney Kingsford Smith Airport", city: "Sydney", country: "AU", countryName: "Australia", lat: -33.9399, lon: 151.1753, tz: "Australia/Sydney" },
  { iata: "MEL", icao: "YMML", name: "Melbourne Airport", city: "Melbourne", country: "AU", countryName: "Australia", lat: -37.669, lon: 144.841, tz: "Australia/Melbourne" },
  { iata: "BNE", icao: "YBBN", name: "Brisbane Airport", city: "Brisbane", country: "AU", countryName: "Australia", lat: -27.3842, lon: 153.1175, tz: "Australia/Brisbane" },
  { iata: "AKL", icao: "NZAA", name: "Auckland Airport", city: "Auckland", country: "NZ", countryName: "New Zealand", lat: -37.0082, lon: 174.785, tz: "Pacific/Auckland" },

  // ---- South & Central America ----------------------------------------------------------------
  { iata: "GRU", icao: "SBGR", name: "Sao Paulo/Guarulhos International Airport", city: "Sao Paulo", country: "BR", countryName: "Brazil", lat: -23.4356, lon: -46.4731, tz: "America/Sao_Paulo", metro: "SAO" },
  { iata: "CGH", icao: "SBSP", name: "Sao Paulo/Congonhas Airport", city: "Sao Paulo", country: "BR", countryName: "Brazil", lat: -23.6261, lon: -46.6564, tz: "America/Sao_Paulo", metro: "SAO" },
  { iata: "GIG", icao: "SBGL", name: "Rio de Janeiro/Galeao International Airport", city: "Rio de Janeiro", country: "BR", countryName: "Brazil", lat: -22.809, lon: -43.2506, tz: "America/Sao_Paulo", metro: "RIO" },
  { iata: "EZE", icao: "SAEZ", name: "Ministro Pistarini International Airport (Ezeiza)", city: "Buenos Aires", country: "AR", countryName: "Argentina", lat: -34.8222, lon: -58.5358, tz: "America/Argentina/Buenos_Aires", metro: "BUE" },
  { iata: "AEP", icao: "SABE", name: "Aeroparque Jorge Newbery", city: "Buenos Aires", country: "AR", countryName: "Argentina", lat: -34.5592, lon: -58.4156, tz: "America/Argentina/Buenos_Aires", metro: "BUE" },
  { iata: "BOG", icao: "SKBO", name: "El Dorado International Airport", city: "Bogota", country: "CO", countryName: "Colombia", lat: 4.7016, lon: -74.1469, tz: "America/Bogota" },
  { iata: "LIM", icao: "SPJC", name: "Jorge Chavez International Airport", city: "Lima", country: "PE", countryName: "Peru", lat: -12.0219, lon: -77.1143, tz: "America/Lima" },
  { iata: "SCL", icao: "SCEL", name: "Arturo Merino Benitez International Airport", city: "Santiago", country: "CL", countryName: "Chile", lat: -33.393, lon: -70.7858, tz: "America/Santiago" },
  { iata: "PTY", icao: "MPTO", name: "Tocumen International Airport", city: "Panama City", country: "PA", countryName: "Panama", lat: 9.0714, lon: -79.3835, tz: "America/Panama" },
] as const;

export const METRO_AREAS: readonly MetroArea[] = [
  { code: "LON", codeType: "iata-metro", name: "London", country: "GB", countryName: "United Kingdom", tz: "Europe/London", airports: ["LHR", "LGW", "STN", "LTN", "LCY"] },
  { code: "NYC", codeType: "iata-metro", name: "New York", country: "US", countryName: "United States", tz: "America/New_York", airports: ["JFK", "EWR", "LGA"] },
  { code: "PAR", codeType: "iata-metro", name: "Paris", country: "FR", countryName: "France", tz: "Europe/Paris", airports: ["CDG", "ORY"] },
  { code: "TYO", codeType: "iata-metro", name: "Tokyo", country: "JP", countryName: "Japan", tz: "Asia/Tokyo", airports: ["HND", "NRT"] },
  { code: "IST", codeType: "iata-metro", name: "Istanbul", country: "TR", countryName: "Türkiye", tz: "Europe/Istanbul", airports: ["IST", "SAW"] },
  { code: "CHI", codeType: "iata-metro", name: "Chicago", country: "US", countryName: "United States", tz: "America/Chicago", airports: ["ORD", "MDW"] },
  { code: "WAS", codeType: "iata-metro", name: "Washington, D.C.", country: "US", countryName: "United States", tz: "America/New_York", airports: ["IAD", "DCA", "BWI"] },
  { code: "MIL", codeType: "iata-metro", name: "Milan", country: "IT", countryName: "Italy", tz: "Europe/Rome", airports: ["MXP", "LIN", "BGY"] },
  { code: "ROM", codeType: "iata-metro", name: "Rome", country: "IT", countryName: "Italy", tz: "Europe/Rome", airports: ["FCO", "CIA"] },
  { code: "SFO", codeType: "travelkit-metro-group", name: "San Francisco Bay Area", country: "US", countryName: "United States", tz: "America/Los_Angeles", airports: ["SFO", "OAK", "SJC"] },
  { code: "DFW", codeType: "iata-metro", name: "Dallas-Fort Worth", country: "US", countryName: "United States", tz: "America/Chicago", airports: ["DFW", "DAL"] },
  { code: "HOU", codeType: "iata-metro", name: "Houston", country: "US", countryName: "United States", tz: "America/Chicago", airports: ["IAH", "HOU"] },
  { code: "MIA", codeType: "travelkit-metro-group", name: "Miami / South Florida", country: "US", countryName: "United States", tz: "America/New_York", airports: ["MIA", "FLL"] },
  { code: "YTO", codeType: "iata-metro", name: "Toronto", country: "CA", countryName: "Canada", tz: "America/Toronto", airports: ["YYZ", "YTZ"] },
  { code: "YMQ", codeType: "iata-metro", name: "Montreal", country: "CA", countryName: "Canada", tz: "America/Toronto", airports: ["YUL"] },
  { code: "DXB", codeType: "iata-metro", name: "Dubai", country: "AE", countryName: "United Arab Emirates", tz: "Asia/Dubai", airports: ["DXB", "DWC"] },
  { code: "OSA", codeType: "iata-metro", name: "Osaka", country: "JP", countryName: "Japan", tz: "Asia/Tokyo", airports: ["KIX", "ITM"] },
  { code: "SEL", codeType: "iata-metro", name: "Seoul", country: "KR", countryName: "South Korea", tz: "Asia/Seoul", airports: ["ICN", "GMP"] },
  { code: "BJS", codeType: "iata-metro", name: "Beijing", country: "CN", countryName: "China", tz: "Asia/Shanghai", airports: ["PEK", "PKX"] },
  { code: "SHA", codeType: "iata-metro", name: "Shanghai", country: "CN", countryName: "China", tz: "Asia/Shanghai", airports: ["PVG", "SHA"] },
  { code: "TPE", codeType: "iata-metro", name: "Taipei", country: "TW", countryName: "Taiwan", tz: "Asia/Taipei", airports: ["TPE", "TSA"] },
  { code: "BKK", codeType: "iata-metro", name: "Bangkok", country: "TH", countryName: "Thailand", tz: "Asia/Bangkok", airports: ["BKK", "DMK"] },
  { code: "SAO", codeType: "iata-metro", name: "Sao Paulo", country: "BR", countryName: "Brazil", tz: "America/Sao_Paulo", airports: ["GRU", "CGH"] },
  { code: "RIO", codeType: "iata-metro", name: "Rio de Janeiro", country: "BR", countryName: "Brazil", tz: "America/Sao_Paulo", airports: ["GIG"] },
  { code: "BUE", codeType: "iata-metro", name: "Buenos Aires", country: "AR", countryName: "Argentina", tz: "America/Argentina/Buenos_Aires", airports: ["EZE", "AEP"] },
  { code: "BER", codeType: "iata-metro", name: "Berlin", country: "DE", countryName: "Germany", tz: "Europe/Berlin", airports: ["BER"] },
  { code: "STO", codeType: "iata-metro", name: "Stockholm", country: "SE", countryName: "Sweden", tz: "Europe/Stockholm", airports: ["ARN"] },
] as const;
