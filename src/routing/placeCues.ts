/**
 * PLUGFIX (2026-10-23): the country / region cues a place phrase can carry ("Springfield, Illinois", "London, Ontario", "Lagos,
 * Portugal", "Victoria BC"), for the travel-distance lookup. The bundled city table (GeoNames cities15000) has a country per city but
 * no state, so a US state or a Canadian province resolves to its country plus a centre point; among several cities of one name in
 * that country the one nearest the centre wins when it is clearly nearer. Names are English. Pure data.
 */

export interface RegionCue {
  /** ISO 3166-1 alpha-2 country. */
  iso: string;
  /** Rough centre of a US state or a Canadian province (lat, lon); absent for a country. */
  centre?: [number, number];
}

/** [display name, ISO, ...aliases] */
const COUNTRY_ROWS: Array<[string, string, ...string[]]> = [
  ["United States", "US", "usa", "us", "u.s.", "u.s.a.", "america", "the united states", "united states of america"],
  ["Canada", "CA"], ["Mexico", "MX"], ["Brazil", "BR", "brasil"], ["Argentina", "AR"], ["Chile", "CL"], ["Peru", "PE"],
  ["Colombia", "CO"], ["Venezuela", "VE"], ["Ecuador", "EC"], ["Bolivia", "BO"], ["Uruguay", "UY"], ["Paraguay", "PY"],
  ["Cuba", "CU"], ["Dominican Republic", "DO"], ["Costa Rica", "CR"], ["Panama", "PA"], ["Guatemala", "GT"], ["Honduras", "HN"],
  ["Spain", "ES", "espana", "españa"], ["Portugal", "PT"], ["France", "FR"], ["Italy", "IT"], ["Germany", "DE"],
  ["United Kingdom", "GB", "uk", "u.k.", "england", "scotland", "wales", "northern ireland", "britain", "great britain", "the uk"],
  ["Ireland", "IE"], ["Netherlands", "NL", "the netherlands", "holland"], ["Belgium", "BE"], ["Switzerland", "CH"], ["Austria", "AT"],
  ["Poland", "PL"], ["Czechia", "CZ", "czech republic"], ["Slovakia", "SK"], ["Hungary", "HU"], ["Romania", "RO"], ["Bulgaria", "BG"],
  ["Greece", "GR"], ["Turkey", "TR", "türkiye", "turkiye"], ["Russia", "RU"], ["Ukraine", "UA"], ["Belarus", "BY"], ["Sweden", "SE"],
  ["Norway", "NO"], ["Denmark", "DK"], ["Finland", "FI"], ["Iceland", "IS"], ["Serbia", "RS"], ["Croatia", "HR"], ["Slovenia", "SI"],
  ["Egypt", "EG"], ["Nigeria", "NG"], ["Ghana", "GH"], ["Kenya", "KE"], ["Ethiopia", "ET"], ["South Africa", "ZA"], ["Morocco", "MA"],
  ["Algeria", "DZ"], ["Tunisia", "TN"], ["Senegal", "SN"], ["Tanzania", "TZ"], ["Uganda", "UG"], ["Angola", "AO"],
  ["Saudi Arabia", "SA"], ["Iran", "IR"], ["Iraq", "IQ"], ["Israel", "IL"], ["Lebanon", "LB"], ["Jordan", "JO"],
  ["United Arab Emirates", "AE", "uae", "the uae"], ["India", "IN"], ["Pakistan", "PK"], ["Bangladesh", "BD"], ["Sri Lanka", "LK"],
  ["Nepal", "NP"], ["China", "CN"], ["Japan", "JP"], ["South Korea", "KR", "korea", "republic of korea"], ["North Korea", "KP"],
  ["Hong Kong", "HK"], ["Taiwan", "TW"], ["Thailand", "TH"], ["Vietnam", "VN"], ["Philippines", "PH", "the philippines"],
  ["Indonesia", "ID"], ["Malaysia", "MY"], ["Singapore", "SG"], ["Australia", "AU"], ["New Zealand", "NZ"], ["Kazakhstan", "KZ"],
];

const US_STATES: Array<[string, string, number, number]> = [
  ["alabama", "AL", 32.8, -86.8], ["alaska", "AK", 64.0, -152.0], ["arizona", "AZ", 34.3, -111.7], ["arkansas", "AR", 34.9, -92.4],
  ["california", "CA", 37.2, -119.5], ["colorado", "CO", 39.0, -105.5], ["connecticut", "CT", 41.6, -72.7], ["delaware", "DE", 39.0, -75.5],
  ["florida", "FL", 28.6, -82.4], ["georgia", "GA", 32.7, -83.4], ["hawaii", "HI", 20.8, -156.3], ["idaho", "ID", 44.4, -114.6],
  ["illinois", "IL", 40.0, -89.2], ["indiana", "IN", 39.9, -86.3], ["iowa", "IA", 42.1, -93.5], ["kansas", "KS", 38.5, -98.4],
  ["kentucky", "KY", 37.5, -85.3], ["louisiana", "LA", 31.1, -92.0], ["maine", "ME", 45.3, -69.2], ["maryland", "MD", 39.0, -76.8],
  ["massachusetts", "MA", 42.3, -71.8], ["michigan", "MI", 44.3, -85.4], ["minnesota", "MN", 46.3, -94.3], ["mississippi", "MS", 32.7, -89.7],
  ["missouri", "MO", 38.4, -92.5], ["montana", "MT", 47.0, -109.6], ["nebraska", "NE", 41.5, -99.8], ["nevada", "NV", 39.3, -116.6],
  ["new hampshire", "NH", 43.7, -71.6], ["new jersey", "NJ", 40.1, -74.7], ["new mexico", "NM", 34.4, -106.1], ["new york", "NY", 42.9, -75.5],
  ["north carolina", "NC", 35.5, -79.4], ["north dakota", "ND", 47.5, -100.5], ["ohio", "OH", 40.3, -82.8], ["oklahoma", "OK", 35.6, -97.5],
  ["oregon", "OR", 43.9, -120.6], ["pennsylvania", "PA", 40.9, -77.8], ["rhode island", "RI", 41.7, -71.5], ["south carolina", "SC", 33.9, -80.9],
  ["south dakota", "SD", 44.4, -100.2], ["tennessee", "TN", 35.9, -86.4], ["texas", "TX", 31.5, -99.3], ["utah", "UT", 39.3, -111.7],
  ["vermont", "VT", 44.1, -72.7], ["virginia", "VA", 37.5, -78.8], ["washington state", "WA", 47.4, -120.6], ["west virginia", "WV", 38.6, -80.6],
  ["wisconsin", "WI", 44.6, -90.0], ["wyoming", "WY", 43.0, -107.5], ["district of columbia", "DC", 38.9, -77.0],
];
const CA_PROVINCES: Array<[string, string, number, number]> = [
  ["ontario", "ON", 50.0, -85.0], ["quebec", "QC", 52.0, -71.5], ["québec", "QC", 52.0, -71.5], ["british columbia", "BC", 54.0, -125.0],
  ["alberta", "AB", 55.0, -115.0], ["manitoba", "MB", 55.0, -98.0], ["saskatchewan", "SK", 54.0, -106.0], ["nova scotia", "NS", 45.0, -63.0],
  ["new brunswick", "NB", 46.5, -66.5], ["newfoundland", "NL", 53.0, -60.0], ["prince edward island", "PE", 46.4, -63.3],
];

const REGIONS = new Map<string, RegionCue>();
const DISPLAY = new Map<string, string>();
for (const [display, iso, ...aliases] of COUNTRY_ROWS) {
  DISPLAY.set(iso, display);
  for (const k of [display, ...aliases]) REGIONS.set(k.toLowerCase(), { iso });
}
for (const [k, , lat, lon] of US_STATES) REGIONS.set(k, { iso: "US", centre: [lat, lon] });
REGIONS.set("washington", { iso: "US", centre: [47.4, -120.6] }); // the state, as a qualifier ("Vancouver, Washington")
for (const [k, , lat, lon] of CA_PROVINCES) REGIONS.set(k, { iso: "CA", centre: [lat, lon] });
/** Two-letter codes count only when written in capitals ("Victoria BC", "Springfield, IL"). */
const CODES = new Map<string, RegionCue>();
for (const [, code, lat, lon] of US_STATES) CODES.set(code, { iso: "US", centre: [lat, lon] });
for (const [, code, lat, lon] of CA_PROVINCES) if (!CODES.has(code)) CODES.set(code, { iso: "CA", centre: [lat, lon] });
// US codes that are also Canadian ones (PE, NL...) are not in US_STATES; AR/CO/etc. are US states here, never countries.

/** A qualifier text ("Illinois", "Ontario", "Portugal", "the one in Spain") → its region cue, or null when it names none we know. */
export function regionCue(text: string): RegionCue | null {
  const t = text
    .replace(/^(?:the one|the city|the town)\s+(?:in|from|at|of)\s+/i, "")
    .replace(/^(?:in|of|from)\s+/i, "")
    .replace(/[\s.?!,;:)]+$/g, "")
    .trim();
  if (!t) return null;
  return REGIONS.get(t.toLowerCase()) ?? (/^[A-Z]{2}$/.test(t.replace(/\./g, "")) ? CODES.get(t.replace(/\./g, "")) ?? null : null);
}

/** The English name of a country by ISO code (the code itself when unknown). */
export function countryName(iso: string): string {
  return DISPLAY.get(iso) ?? iso;
}

/** The US state or Canadian province whose centre is nearest (km), for "near Missouri" in a list of candidates; null when none is close. */
export function nearestRegionName(iso: string, lat: number, lon: number, haversine: (a: { lat: number; lon: number }, b: { lat: number; lon: number }) => number): string | null {
  const rows = iso === "US" ? US_STATES : iso === "CA" ? CA_PROVINCES : [];
  let best: string | null = null, bestKm = 450;
  for (const [name, , la, lo] of rows) {
    const km = haversine({ lat, lon }, { lat: la, lon: lo });
    if (km < bestKm) { bestKm = km; best = name; }
  }
  return best ? best.replace(/\b\w/g, (c) => c.toUpperCase()).replace(/ State$/, "") : null;
}
