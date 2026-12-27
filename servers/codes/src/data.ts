/**
 * Curated offline factual reference tables for travel industry codes:
 * - ACRISS / SIPP 4-letter car rental classification matrix
 * - IATA Special Meal Codes
 * - IATA Special Service Request (SSR) Codes
 * - Hotel Board / Meal Plan Codes
 * - Airline Cabin Class Codes
 * - GDS 2-Letter Hotel Chain Codes
 * - Major IATA 2-Letter Airline Codes
 *
 * Provenance: Compact factual identifier subsets curated for developer interoperability;
 * no commercial/member-gated databases are redistributed. All brand names and standards
 * marks belong to their respective owners. See repository LICENSE-DATA.md.
 */

export const ACRISS_CATEGORY: Readonly<Record<string, string>> = {
  M: "Mini",
  N: "Mini Elite",
  E: "Economy",
  H: "Economy Elite",
  C: "Compact",
  D: "Compact Elite",
  I: "Intermediate",
  J: "Intermediate Elite",
  S: "Standard",
  R: "Standard Elite",
  F: "Fullsize",
  G: "Fullsize Elite",
  P: "Premium",
  U: "Premium Elite",
  L: "Luxury",
  W: "Luxury Elite",
  O: "Oversize",
  X: "Special",
};

export const ACRISS_TYPE: Readonly<Record<string, string>> = {
  B: "2-3 Door",
  C: "2/4 Door",
  D: "4-5 Door",
  W: "Wagon/Estate",
  V: "Passenger Van",
  L: "Limousine/Sedan",
  S: "Sport",
  T: "Convertible",
  F: "SUV",
  J: "Open Air All Terrain",
  X: "Special",
  P: "Pick up (Single/Extended Cab, 2-Door)",
  Q: "Pick up (Double Cab, 4-Door)",
  Z: "Special Offer Car",
  E: "Coupe",
  M: "Monospace",
  R: "Recreational Vehicle",
  H: "Motor Home",
  Y: "2 Wheel Vehicle",
  N: "Roadster",
  G: "Crossover",
  K: "Commercial Van/Truck",
};

export const ACRISS_TRANSMISSION_DRIVE: Readonly<Record<string, { transmission: string; drive: string; label: string }>> = {
  M: { transmission: "Manual", drive: "Unspecified Drive", label: "Manual (Unspecified Drive)" },
  N: { transmission: "Manual", drive: "4WD", label: "Manual 4WD" },
  C: { transmission: "Manual", drive: "AWD", label: "Manual AWD" },
  A: { transmission: "Automatic", drive: "Unspecified Drive", label: "Automatic (Unspecified Drive)" },
  B: { transmission: "Automatic", drive: "4WD", label: "Automatic 4WD" },
  D: { transmission: "Automatic", drive: "AWD", label: "Automatic AWD" },
};

export const ACRISS_FUEL_AC: Readonly<Record<string, { fuel: string; airConditioning: boolean; label: string }>> = {
  R: { fuel: "Unspecified Fuel/Power", airConditioning: true, label: "Unspecified Fuel/Power with A/C" },
  N: { fuel: "Unspecified Fuel/Power", airConditioning: false, label: "Unspecified Fuel/Power without A/C" },
  D: { fuel: "Diesel", airConditioning: true, label: "Diesel with A/C" },
  Q: { fuel: "Diesel", airConditioning: false, label: "Diesel without A/C" },
  H: { fuel: "Hybrid", airConditioning: true, label: "Hybrid with A/C" },
  I: { fuel: "Hybrid Plug-in", airConditioning: true, label: "Hybrid Plug-in with A/C" },
  E: { fuel: "Electric", airConditioning: true, label: "Electric with A/C" },
  C: { fuel: "Electric (Extended Range)", airConditioning: true, label: "Electric (Extended Range) with A/C" },
  L: { fuel: "LPG/Compressed Gas", airConditioning: true, label: "LPG/Compressed Gas with A/C" },
  S: { fuel: "LPG/Compressed Gas", airConditioning: false, label: "LPG/Compressed Gas without A/C" },
  A: { fuel: "Hydrogen", airConditioning: true, label: "Hydrogen with A/C" },
  B: { fuel: "Hydrogen", airConditioning: false, label: "Hydrogen without A/C" },
  M: { fuel: "Multi Fuel/Power", airConditioning: true, label: "Multi Fuel/Power with A/C" },
  F: { fuel: "Multi Fuel/Power", airConditioning: false, label: "Multi Fuel/Power without A/C" },
  V: { fuel: "Petrol", airConditioning: true, label: "Petrol with A/C" },
  Z: { fuel: "Petrol", airConditioning: false, label: "Petrol without A/C" },
  U: { fuel: "Ethanol", airConditioning: true, label: "Ethanol with A/C" },
  X: { fuel: "Ethanol", airConditioning: false, label: "Ethanol without A/C" },
};

export type CodeSystemId =
  | "meals"
  | "ssr"
  | "board-types"
  | "cabin-classes"
  | "hotel-chains"
  | "airlines";

export const CODE_SYSTEM_IDS: readonly CodeSystemId[] = [
  "meals",
  "ssr",
  "board-types",
  "cabin-classes",
  "hotel-chains",
  "airlines",
] as const;

export interface TravelCodeEntry {
  readonly system: CodeSystemId;
  readonly code: string;
  readonly name: string;
  readonly description: string;
  readonly metadata?: Readonly<Record<string, string>>;
}

export const MEAL_CODES: readonly TravelCodeEntry[] = [
  { system: "meals", code: "AVML", name: "Asian Vegetarian Meal", description: "Indian-style spicy vegetarian meal; no meat, fish, or eggs; may include dairy." },
  { system: "meals", code: "BBML", name: "Baby Meal", description: "Pureed baby food suitable for infants under 2 years." },
  { system: "meals", code: "BLML", name: "Bland Meal", description: "Soft, low-fiber, non-spicy foods for sensitive digestive systems." },
  { system: "meals", code: "CHML", name: "Child Meal", description: "Kid-friendly meal suitable for children aged 2 to 12." },
  { system: "meals", code: "DBML", name: "Diabetic Meal", description: "Low-sugar, complex-carbohydrate meal suitable for diabetic passengers." },
  { system: "meals", code: "FPML", name: "Fruit Platter Meal", description: "Fresh seasonal fruit assortment only." },
  { system: "meals", code: "GFML", name: "Gluten-Intolerant Meal", description: "Prepared without wheat, barley, rye, oats, or gluten-containing derivatives." },
  { system: "meals", code: "HNML", name: "Hindu Non-Vegetarian Meal", description: "Prepared according to Hindu dietary customs; no beef or pork; may include lamb, poultry, fish, or dairy." },
  { system: "meals", code: "JPML", name: "Japanese Meal", description: "Traditional Japanese-style meal (carrier-dependent availability)." },
  { system: "meals", code: "KSML", name: "Kosher Meal", description: "Prepared and sealed under rabbinical supervision in accordance with Jewish dietary laws." },
  { system: "meals", code: "LCML", name: "Low-Calorie Meal", description: "Reduced-calorie meal using lean proteins, high-fiber foods, and minimal fats/sugars." },
  { system: "meals", code: "LFML", name: "Low-Fat / Low-Cholesterol Meal", description: "Reduced saturated fat and cholesterol; avoids fried foods, egg yolks, and fatty meats." },
  { system: "meals", code: "LSML", name: "Low-Salt / Low-Sodium Meal", description: "Prepared without added salt or high-sodium ingredients." },
  { system: "meals", code: "MOML", name: "Muslim / Halal Meal", description: "Prepared according to Islamic Halal standards; no pork, pork by-products, or alcohol." },
  { system: "meals", code: "NLML", name: "Low-Lactose Meal", description: "Prepared without milk, cheese, cream, butter, or lactose-containing dairy products." },
  { system: "meals", code: "ORML", name: "Oriental Meal", description: "East Asian-style meal (often stir-fried vegetables, rice, and poultry/seafood)." },
  { system: "meals", code: "RVML", name: "Raw Vegetarian Meal", description: "Uncooked fruits, vegetables, and salads only." },
  { system: "meals", code: "SFML", name: "Seafood Meal", description: "Fish and shellfish dishes; no land animal meat." },
  { system: "meals", code: "SPML", name: "Special Meal (Specify)", description: "Custom dietary requirement specified in free-text SSR remarks." },
  { system: "meals", code: "VGML", name: "Vegetarian Vegan Meal", description: "Strictly plant-based; no meat, fish, poultry, eggs, dairy, or honey." },
  { system: "meals", code: "VJML", name: "Vegetarian Jain Meal", description: "Strict Indian vegetarian meal excluding animal products and root vegetables (onion, garlic, potato)." },
  { system: "meals", code: "VLML", name: "Vegetarian Lacto-Ovo Meal", description: "No meat, poultry, or seafood; may include dairy products and eggs." },
  { system: "meals", code: "VOML", name: "Vegetarian Oriental Meal", description: "Chinese/East Asian-style vegan meal prepared without animal products." },
] as const;

export const SSR_CODES: readonly TravelCodeEntry[] = [
  { system: "ssr", code: "WCHR", name: "Wheelchair — Ramp", description: "Passenger can walk short distances and ascend/descend stairs, but needs a wheelchair for long terminal distances." },
  { system: "ssr", code: "WCHS", name: "Wheelchair — Steps", description: "Passenger cannot ascend/descend stairs, but can walk to/from cabin seat." },
  { system: "ssr", code: "WCHC", name: "Wheelchair — Cabin Seat", description: "Passenger is completely immobile and requires assistance to/from the aircraft seat." },
  { system: "ssr", code: "WCOB", name: "On-Board Wheelchair", description: "Request for an in-cabin aisle wheelchair during flight." },
  { system: "ssr", code: "WCBD", name: "Wheelchair — Dry Cell Battery", description: "Passenger traveling with a non-spillable dry-cell battery-powered wheelchair." },
  { system: "ssr", code: "WCBW", name: "Wheelchair — Wet Cell Battery", description: "Passenger traveling with a wet-cell battery-powered wheelchair." },
  { system: "ssr", code: "PETC", name: "Pet in Cabin", description: "Small domestic pet traveling inside the passenger cabin in an approved carrier." },
  { system: "ssr", code: "AVIH", name: "Animal in Hold", description: "Live animal transported in the pressurized cargo hold." },
  { system: "ssr", code: "SVAN", name: "Service Animal", description: "Trained service animal accompanying a passenger with a disability in the cabin." },
  { system: "ssr", code: "UMNR", name: "Unaccompanied Minor", description: "Child traveling alone under airline supervision." },
  { system: "ssr", code: "BSCT", name: "Bassinet / Carrycot", description: "Bulkhead infant bassinet request for an infant traveling on an adult's lap." },
  { system: "ssr", code: "INFT", name: "Infant", description: "Infant under 2 years traveling with an accompanying adult passenger." },
  { system: "ssr", code: "BLND", name: "Blind / Visually Impaired Passenger", description: "Passenger who is blind or has low vision and may need airport/cabin assistance." },
  { system: "ssr", code: "DEAF", name: "Deaf / Hard of Hearing Passenger", description: "Passenger who is deaf or hard of hearing and requires visual/written boarding & safety communication." },
  { system: "ssr", code: "DPNA", name: "Disabled Passenger with Intellectual/Developmental Disability", description: "Passenger with intellectual or developmental disability needing assistance." },
  { system: "ssr", code: "MAAS", name: "Meet and Assist", description: "Airport meet-and-assist escort service (e.g., elderly passengers or tight connections)." },
  { system: "ssr", code: "MEDA", name: "Medical Case", description: "Passenger requiring medical clearance (MEDIF) prior to travel." },
  { system: "ssr", code: "OXYG", name: "Oxygen Required", description: "Passenger requiring supplemental medical oxygen on board." },
  { system: "ssr", code: "STCR", name: "Stretcher Passenger", description: "Passenger requiring an aircraft stretcher installation." },
  { system: "ssr", code: "BIKE", name: "Bicycle", description: "Checked bicycle sports equipment notification." },
  { system: "ssr", code: "SPEQ", name: "Sports Equipment", description: "Special sports equipment (skis, golf bags, surfboards, diving gear)." },
  { system: "ssr", code: "XBAG", name: "Excess Baggage", description: "Pre-registered excess checked baggage." },
  { system: "ssr", code: "EXST", name: "Extra Seat", description: "Additional adjacent seat booked for personal comfort or medical need." },
  { system: "ssr", code: "CBBG", name: "Cabin Baggage (Seat-Occupying)", description: "Fragile or bulky item (e.g., cello) occupying a purchased cabin seat." },
] as const;

export const BOARD_TYPE_CODES: readonly TravelCodeEntry[] = [
  { system: "board-types", code: "RO", name: "Room Only", description: "Accommodation only; no meals included." },
  { system: "board-types", code: "EP", name: "European Plan", description: "Room only with no meals included (North American / GDS equivalent of RO)." },
  { system: "board-types", code: "SC", name: "Self Catering", description: "Accommodation with kitchenette/cooking facilities; no meals included." },
  { system: "board-types", code: "BB", name: "Bed & Breakfast", description: "Accommodation including daily breakfast." },
  { system: "board-types", code: "CP", name: "Continental Plan", description: "Accommodation including continental breakfast." },
  { system: "board-types", code: "CB", name: "Continental Breakfast", description: "Room rate with light continental breakfast included." },
  { system: "board-types", code: "AB", name: "American Breakfast", description: "Room rate with full hot American breakfast included." },
  { system: "board-types", code: "HB", name: "Half Board", description: "Accommodation with breakfast plus one main meal daily (usually dinner, sometimes lunch)." },
  { system: "board-types", code: "MAP", name: "Modified American Plan", description: "Accommodation with breakfast and dinner daily (GDS equivalent of Half Board)." },
  { system: "board-types", code: "FB", name: "Full Board", description: "Accommodation with breakfast, lunch, and dinner daily; drinks typically extra." },
  { system: "board-types", code: "AP", name: "American Plan", description: "Accommodation with three daily meals included (GDS equivalent of Full Board)." },
  { system: "board-types", code: "AI", name: "All Inclusive", description: "Accommodation, all meals, snacks, and local alcoholic/non-alcoholic beverages included." },
  { system: "board-types", code: "UAI", name: "Ultra All Inclusive", description: "Expanded all-inclusive plan typically adding imported/premium drinks, a-la-carte dining, and 24-hour service." },
] as const;

export const CABIN_CLASS_CODES: readonly TravelCodeEntry[] = [
  { system: "cabin-classes", code: "Y", name: "Economy Class", description: "Standard main cabin (also full-fare economy booking class)." },
  { system: "cabin-classes", code: "W", name: "Premium Economy Class", description: "Enhanced economy cabin with wider seats, extra legroom, and upgraded service." },
  { system: "cabin-classes", code: "J", name: "Business Class", description: "Primary IATA cabin designator for Business Class (also full-fare business booking class)." },
  { system: "cabin-classes", code: "C", name: "Business Class (Standard)", description: "Standard Business Class cabin/fare code widely used in GDS displays." },
  { system: "cabin-classes", code: "F", name: "First Class", description: "Highest standard cabin class with dedicated suites/beds and premium ground services." },
  { system: "cabin-classes", code: "P", name: "First Class Premium", description: "Premium First Class or flagship suite cabin designator on select carriers." },
  { system: "cabin-classes", code: "M", name: "Economy Standard", description: "Economy cabin / standard discounted economy fare designator." },
  { system: "cabin-classes", code: "S", name: "Economy / Premium Economy (Carrier-Specific)", description: "Used as standard Economy on some carriers and Premium Economy on others." },
] as const;

export const HOTEL_CHAIN_CODES: readonly TravelCodeEntry[] = [
  { system: "hotel-chains", code: "MC", name: "Marriott Hotels", description: "Marriott Hotels & Resorts flagship brand.", metadata: { group: "Marriott International" } },
  { system: "hotel-chains", code: "CY", name: "Courtyard by Marriott", description: "Select-service business hotel brand by Marriott.", metadata: { group: "Marriott International" } },
  { system: "hotel-chains", code: "RZ", name: "The Ritz-Carlton", description: "Luxury hotel and resort brand.", metadata: { group: "Marriott International" } },
  { system: "hotel-chains", code: "SI", name: "Sheraton", description: "Full-service international hotel brand.", metadata: { group: "Marriott International" } },
  { system: "hotel-chains", code: "WI", name: "Westin", description: "Upper-upscale wellness-focused hotel brand.", metadata: { group: "Marriott International" } },
  { system: "hotel-chains", code: "HH", name: "Hilton Hotels & Resorts", description: "Hilton flagship full-service hotel brand.", metadata: { group: "Hilton Worldwide" } },
  { system: "hotel-chains", code: "DT", name: "DoubleTree by Hilton", description: "Upscale full-service Hilton hotel brand.", metadata: { group: "Hilton Worldwide" } },
  { system: "hotel-chains", code: "HX", name: "Hampton by Hilton", description: "Upper-midscale hotel brand with complimentary breakfast.", metadata: { group: "Hilton Worldwide" } },
  { system: "hotel-chains", code: "WA", name: "Waldorf Astoria", description: "Luxury flagship brand of Hilton Worldwide.", metadata: { group: "Hilton Worldwide" } },
  { system: "hotel-chains", code: "HI", name: "Holiday Inn", description: "Midscale full-service hotel brand.", metadata: { group: "IHG Hotels & Resorts" } },
  { system: "hotel-chains", code: "IC", name: "InterContinental Hotels & Resorts", description: "Luxury flagship brand of IHG.", metadata: { group: "IHG Hotels & Resorts" } },
  { system: "hotel-chains", code: "CP", name: "Crowne Plaza", description: "Upscale business hotel brand.", metadata: { group: "IHG Hotels & Resorts" } },
  { system: "hotel-chains", code: "HY", name: "Hyatt Hotels & Resorts", description: "Global upscale and luxury hospitality chain.", metadata: { group: "Hyatt Hotels Corporation" } },
  { system: "hotel-chains", code: "RT", name: "Accor", description: "Accor multi-brand GDS master chain code (Novotel, Mercure, Pullman, etc.).", metadata: { group: "Accor" } },
  { system: "hotel-chains", code: "AR", name: "AC Hotels by Marriott", description: "GDS chain code for AC Hotels by Marriott (European design-led lifestyle brand).", metadata: { group: "Marriott International" } },
  { system: "hotel-chains", code: "SB", name: "Sofitel", description: "French luxury hospitality brand.", metadata: { group: "Accor" } },
  { system: "hotel-chains", code: "FA", name: "Fairmont Hotels & Resorts", description: "Luxury heritage hotel and resort brand.", metadata: { group: "Accor" } },
  { system: "hotel-chains", code: "IB", name: "Ibis", description: "Economy hotel brand.", metadata: { group: "Accor" } },
  { system: "hotel-chains", code: "FS", name: "Four Seasons Hotels and Resorts", description: "Ultra-luxury hotel and resort operator.", metadata: { group: "Four Seasons" } },
  { system: "hotel-chains", code: "BW", name: "Best Western", description: "Global midscale and upscale membership hotel chain.", metadata: { group: "BWH Hotels" } },
  { system: "hotel-chains", code: "RD", name: "Radisson Hotels", description: "Upscale international hotel chain.", metadata: { group: "Radisson Hotel Group" } },
  { system: "hotel-chains", code: "NH", name: "NH Hotels", description: "European and Latin American urban hotel chain.", metadata: { group: "Minor Hotels" } },
  { system: "hotel-chains", code: "WY", name: "Wyndham Hotels & Resorts", description: "Global multi-brand hotel franchisor.", metadata: { group: "Wyndham" } },
  { system: "hotel-chains", code: "MO", name: "Mandarin Oriental", description: "Luxury international hotel group.", metadata: { group: "Mandarin Oriental" } },
] as const;

export const AIRLINE_CODES: readonly TravelCodeEntry[] = [
  { system: "airlines", code: "TK", name: "Turkish Airlines", description: "Flag carrier of Turkey (Hub: IST).", metadata: { icao: "THY", country: "TR", alliance: "Star Alliance" } },
  { system: "airlines", code: "PC", name: "Pegasus Airlines", description: "Turkish low-cost carrier (Hub: SAW).", metadata: { icao: "PGT", country: "TR", alliance: "None" } },
  { system: "airlines", code: "LH", name: "Lufthansa", description: "Flag carrier of Germany (Hubs: FRA, MUC).", metadata: { icao: "DLH", country: "DE", alliance: "Star Alliance" } },
  { system: "airlines", code: "BA", name: "British Airways", description: "Flag carrier of the United Kingdom (Hubs: LHR, LGW).", metadata: { icao: "BAW", country: "GB", alliance: "oneworld" } },
  { system: "airlines", code: "VS", name: "Virgin Atlantic", description: "UK long-haul airline (Hubs: LHR, MAN).", metadata: { icao: "VIR", country: "GB", alliance: "SkyTeam" } },
  { system: "airlines", code: "AF", name: "Air France", description: "Flag carrier of France (Hubs: CDG, ORY).", metadata: { icao: "AFR", country: "FR", alliance: "SkyTeam" } },
  { system: "airlines", code: "KL", name: "KLM Royal Dutch Airlines", description: "Flag carrier of the Netherlands (Hub: AMS).", metadata: { icao: "KLM", country: "NL", alliance: "SkyTeam" } },
  { system: "airlines", code: "LX", name: "SWISS International Air Lines", description: "Flag carrier of Switzerland (Hubs: ZRH, GVA).", metadata: { icao: "SWR", country: "CH", alliance: "Star Alliance" } },
  { system: "airlines", code: "OS", name: "Austrian Airlines", description: "Flag carrier of Austria (Hub: VIE).", metadata: { icao: "AUA", country: "AT", alliance: "Star Alliance" } },
  { system: "airlines", code: "IB", name: "Iberia", description: "Flag carrier of Spain (Hub: MAD).", metadata: { icao: "IBE", country: "ES", alliance: "oneworld" } },
  { system: "airlines", code: "AZ", name: "ITA Airways", description: "Flag carrier of Italy (Hubs: FCO, LIN).", metadata: { icao: "ITY", country: "IT", alliance: "Star Alliance" } },
  { system: "airlines", code: "SK", name: "SAS Scandinavian Airlines", description: "Flag carrier of Denmark, Norway, and Sweden (Hubs: CPH, OSL, ARN).", metadata: { icao: "SAS", country: "SE", alliance: "SkyTeam" } },
  { system: "airlines", code: "AY", name: "Finnair", description: "Flag carrier of Finland (Hub: HEL).", metadata: { icao: "FIN", country: "FI", alliance: "oneworld" } },
  { system: "airlines", code: "TP", name: "TAP Air Portugal", description: "Flag carrier of Portugal (Hub: LIS).", metadata: { icao: "TAP", country: "PT", alliance: "Star Alliance" } },
  { system: "airlines", code: "LO", name: "LOT Polish Airlines", description: "Flag carrier of Poland (Hub: WAW).", metadata: { icao: "LOT", country: "PL", alliance: "Star Alliance" } },
  { system: "airlines", code: "A3", name: "Aegean Airlines", description: "Flag carrier of Greece (Hub: ATH).", metadata: { icao: "AEE", country: "GR", alliance: "Star Alliance" } },
  { system: "airlines", code: "FR", name: "Ryanair", description: "Irish ultra-low-cost carrier operating across Europe.", metadata: { icao: "RYR", country: "IE", alliance: "None" } },
  { system: "airlines", code: "U2", name: "easyJet", description: "British low-cost carrier operating across Europe.", metadata: { icao: "EZY", country: "GB", alliance: "None" } },
  { system: "airlines", code: "W6", name: "Wizz Air", description: "Hungarian ultra-low-cost carrier operating across Europe & MENA.", metadata: { icao: "WZZ", country: "HU", alliance: "None" } },
  { system: "airlines", code: "EK", name: "Emirates", description: "Flag carrier of Dubai, UAE (Hub: DXB).", metadata: { icao: "UAE", country: "AE", alliance: "None" } },
  { system: "airlines", code: "EY", name: "Etihad Airways", description: "Flag carrier of Abu Dhabi, UAE (Hub: AUH).", metadata: { icao: "ETD", country: "AE", alliance: "None" } },
  { system: "airlines", code: "QR", name: "Qatar Airways", description: "Flag carrier of Qatar (Hub: DOH).", metadata: { icao: "QTR", country: "QA", alliance: "oneworld" } },
  { system: "airlines", code: "SV", name: "Saudia", description: "Flag carrier of Saudi Arabia (Hubs: JED, RUH).", metadata: { icao: "SVA", country: "SA", alliance: "SkyTeam" } },
  { system: "airlines", code: "ET", name: "Ethiopian Airlines", description: "Flag carrier of Ethiopia (Hub: ADD).", metadata: { icao: "ETH", country: "ET", alliance: "Star Alliance" } },
  { system: "airlines", code: "SQ", name: "Singapore Airlines", description: "Flag carrier of Singapore (Hub: SIN).", metadata: { icao: "SIA", country: "SG", alliance: "Star Alliance" } },
  { system: "airlines", code: "CX", name: "Cathay Pacific", description: "Flag carrier of Hong Kong (Hub: HKG).", metadata: { icao: "CPA", country: "HK", alliance: "oneworld" } },
  { system: "airlines", code: "NH", name: "All Nippon Airways (ANA)", description: "Major Japanese international carrier (Hubs: HND, NRT).", metadata: { icao: "ANA", country: "JP", alliance: "Star Alliance" } },
  { system: "airlines", code: "JL", name: "Japan Airlines (JAL)", description: "Flag carrier of Japan (Hubs: HND, NRT).", metadata: { icao: "JAL", country: "JP", alliance: "oneworld" } },
  { system: "airlines", code: "KE", name: "Korean Air", description: "Flag carrier of South Korea (Hub: ICN).", metadata: { icao: "KAL", country: "KR", alliance: "SkyTeam" } },
  { system: "airlines", code: "BR", name: "EVA Air", description: "Taiwanese international carrier (Hub: TPE).", metadata: { icao: "EVA", country: "TW", alliance: "Star Alliance" } },
  { system: "airlines", code: "TG", name: "Thai Airways", description: "Flag carrier of Thailand (Hub: BKK).", metadata: { icao: "THA", country: "TH", alliance: "Star Alliance" } },
  { system: "airlines", code: "AI", name: "Air India", description: "Major Indian international carrier (Hubs: DEL, BOM).", metadata: { icao: "AIC", country: "IN", alliance: "Star Alliance" } },
  { system: "airlines", code: "QF", name: "Qantas", description: "Flag carrier of Australia (Hubs: SYD, MEL).", metadata: { icao: "QFA", country: "AU", alliance: "oneworld" } },
  { system: "airlines", code: "NZ", name: "Air New Zealand", description: "Flag carrier of New Zealand (Hub: AKL).", metadata: { icao: "ANZ", country: "NZ", alliance: "Star Alliance" } },
  { system: "airlines", code: "DL", name: "Delta Air Lines", description: "Major US carrier (Hubs: ATL, JFK, DTW, MSP, SEA).", metadata: { icao: "DAL", country: "US", alliance: "SkyTeam" } },
  { system: "airlines", code: "UA", name: "United Airlines", description: "Major US carrier (Hubs: ORD, EWR, IAD, SFO, IAH, DEN).", metadata: { icao: "UAL", country: "US", alliance: "Star Alliance" } },
  { system: "airlines", code: "AA", name: "American Airlines", description: "Major US carrier (Hubs: DFW, CLT, MIA, ORD, PHL, JFK).", metadata: { icao: "AAL", country: "US", alliance: "oneworld" } },
  { system: "airlines", code: "WN", name: "Southwest Airlines", description: "Major US low-cost carrier.", metadata: { icao: "SWA", country: "US", alliance: "None" } },
  { system: "airlines", code: "B6", name: "JetBlue Airways", description: "US low-cost carrier (Hubs: JFK, BOS, FLL).", metadata: { icao: "JBU", country: "US", alliance: "None" } },
  { system: "airlines", code: "AS", name: "Alaska Airlines", description: "US carrier (Hubs: SEA, SFO, LAX).", metadata: { icao: "ASA", country: "US", alliance: "oneworld" } },
  { system: "airlines", code: "AC", name: "Air Canada", description: "Flag carrier of Canada (Hubs: YYZ, YUL, YVR).", metadata: { icao: "ACA", country: "CA", alliance: "Star Alliance" } },
  { system: "airlines", code: "AM", name: "Aeromexico", description: "Flag carrier of Mexico (Hub: MEX).", metadata: { icao: "AMX", country: "MX", alliance: "SkyTeam" } },
  { system: "airlines", code: "LA", name: "LATAM Airlines", description: "Major South American airline group (Hubs: SCL, GRU, LIM, BOG).", metadata: { icao: "LAN", country: "CL", alliance: "None" } },
  { system: "airlines", code: "AV", name: "Avianca", description: "Flag carrier of Colombia (Hub: BOG).", metadata: { icao: "AVA", country: "CO", alliance: "Star Alliance" } },
] as const;

export const ALL_CODE_TABLES: Readonly<Record<CodeSystemId, readonly TravelCodeEntry[]>> = {
  meals: MEAL_CODES,
  ssr: SSR_CODES,
  "board-types": BOARD_TYPE_CODES,
  "cabin-classes": CABIN_CLASS_CODES,
  "hotel-chains": HOTEL_CHAIN_CODES,
  airlines: AIRLINE_CODES,
};

export interface CodeSystemSummary {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly count: number;
  readonly entryCount: number;
  readonly tool: "decode_acriss" | "lookup_travel_code";
  readonly examples: readonly string[];
}

const ACRISS_COMBINATION_COUNT =
  Object.keys(ACRISS_CATEGORY).length *
  Object.keys(ACRISS_TYPE).length *
  Object.keys(ACRISS_TRANSMISSION_DRIVE).length *
  Object.keys(ACRISS_FUEL_AC).length;

export const CODE_SYSTEM_META: readonly CodeSystemSummary[] = [
  {
    id: "acriss",
    name: "ACRISS / SIPP Car Rental Codes",
    description: "4-character car classification matrix (Category, Type, Transmission/Drive, Fuel/AC).",
    count: ACRISS_COMBINATION_COUNT,
    entryCount: ACRISS_COMBINATION_COUNT,
    tool: "decode_acriss",
    examples: ["ECMR", "CDAR", "SFAR", "IFAE"],
  },
  {
    id: "meals",
    name: "IATA Special Meal Codes",
    description: "4-letter IATA dietary meal codes (VGML, KSML, MOML, GFML, etc.).",
    count: MEAL_CODES.length,
    entryCount: MEAL_CODES.length,
    tool: "lookup_travel_code",
    examples: ["VGML", "KSML", "MOML", "GFML"],
  },
  {
    id: "ssr",
    name: "IATA SSR Codes",
    description: "4-letter Special Service Request codes (WCHR, PETC, UMNR, BSCT, etc.).",
    count: SSR_CODES.length,
    entryCount: SSR_CODES.length,
    tool: "lookup_travel_code",
    examples: ["WCHR", "PETC", "UMNR", "BSCT"],
  },
  {
    id: "board-types",
    name: "Hotel Board / Meal Plan Codes",
    description: "Hotel meal plan abbreviations (RO, BB, HB, FB, AI, UAI, etc.).",
    count: BOARD_TYPE_CODES.length,
    entryCount: BOARD_TYPE_CODES.length,
    tool: "lookup_travel_code",
    examples: ["RO", "BB", "HB", "AI"],
  },
  {
    id: "cabin-classes",
    name: "Airline Cabin Class Codes",
    description: "Standard single-letter airline cabin designators (Y, W, J, C, F, P, etc.).",
    count: CABIN_CLASS_CODES.length,
    entryCount: CABIN_CLASS_CODES.length,
    tool: "lookup_travel_code",
    examples: ["Y", "W", "J", "F"],
  },
  {
    id: "hotel-chains",
    name: "GDS Hotel Chain Codes",
    description: "2-letter GDS hospitality chain codes (MC, HH, HI, HY, RT, IC, AR, etc.).",
    count: HOTEL_CHAIN_CODES.length,
    entryCount: HOTEL_CHAIN_CODES.length,
    tool: "lookup_travel_code",
    examples: ["MC", "HH", "HI", "HY"],
  },
  {
    id: "airlines",
    name: "IATA Airline Codes",
    description: "2-letter IATA designators for major global airlines with ICAO and alliance info.",
    count: AIRLINE_CODES.length,
    entryCount: AIRLINE_CODES.length,
    tool: "lookup_travel_code",
    examples: ["TK", "LH", "BA", "SQ"],
  },
] as const;
