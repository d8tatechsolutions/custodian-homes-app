import { parsePhoneNumberFromString } from "libphonenumber-js/mobile";

/**
 * Which country a person is from (client decision 2026-12-10): the country of
 * the ID they were verified with; until then, their mobile number's. Where
 * they connect from never sets it; it is only a warning sign for the system
 * administrator.
 */

/** ISO 3166 alpha-3 → alpha-2, for the codes ID documents carry. */
const ISO3: Record<string, string> = Object.fromEntries(
  (
    "ABW:AW AFG:AF AGO:AO AIA:AI ALB:AL AND:AD ARE:AE ARG:AR ARM:AM ATG:AG AUS:AU AUT:AT AZE:AZ " +
    "BDI:BI BEL:BE BEN:BJ BFA:BF BGD:BD BGR:BG BHR:BH BHS:BS BIH:BA BLR:BY BLZ:BZ BMU:BM BOL:BO " +
    "BRA:BR BRB:BB BRN:BN BTN:BT BWA:BW CAF:CF CAN:CA CHE:CH CHL:CL CHN:CN CIV:CI CMR:CM COD:CD " +
    "COG:CG COL:CO COM:KM CPV:CV CRI:CR CUB:CU CYM:KY CYP:CY CZE:CZ DEU:DE DJI:DJ DMA:DM DNK:DK " +
    "DOM:DO DZA:DZ ECU:EC EGY:EG ERI:ER ESH:EH ESP:ES EST:EE ETH:ET FIN:FI FJI:FJ FRA:FR FSM:FM " +
    "GAB:GA GBR:GB GEO:GE GHA:GH GIB:GI GIN:GN GMB:GM GNB:GW GNQ:GQ GRC:GR GRD:GD GTM:GT GUY:GY " +
    "HKG:HK HND:HN HRV:HR HTI:HT HUN:HU IDN:ID IND:IN IRL:IE IRN:IR IRQ:IQ ISL:IS ISR:IL ITA:IT " +
    "JAM:JM JOR:JO JPN:JP KAZ:KZ KEN:KE KGZ:KG KHM:KH KIR:KI KNA:KN KOR:KR KWT:KW LAO:LA LBN:LB " +
    "LBR:LR LBY:LY LCA:LC LIE:LI LKA:LK LSO:LS LTU:LT LUX:LU LVA:LV MAC:MO MAR:MA MCO:MC MDA:MD " +
    "MDG:MG MDV:MV MEX:MX MHL:MH MKD:MK MLI:ML MLT:MT MMR:MM MNE:ME MNG:MN MOZ:MZ MRT:MR MUS:MU " +
    "MWI:MW MYS:MY NAM:NA NER:NE NGA:NG NIC:NI NLD:NL NOR:NO NPL:NP NRU:NR NZL:NZ OMN:OM PAK:PK " +
    "PAN:PA PER:PE PHL:PH PLW:PW PNG:PG POL:PL PRI:PR PRK:KP PRT:PT PRY:PY PSE:PS QAT:QA ROU:RO " +
    "RUS:RU RWA:RW SAU:SA SDN:SD SEN:SN SGP:SG SLB:SB SLE:SL SLV:SV SMR:SM SOM:SO SRB:RS SSD:SS " +
    "STP:ST SUR:SR SVK:SK SVN:SI SWE:SE SWZ:SZ SYC:SC SYR:SY TCD:TD TGO:TG THA:TH TJK:TJ TKM:TM " +
    "TLS:TL TON:TO TTO:TT TUN:TN TUR:TR TUV:TV TWN:TW TZA:TZ UGA:UG UKR:UA URY:UY USA:US UZB:UZ " +
    // "D" is Germany and "RKS" Kosovo in the machine-readable zone.
    "VAT:VA VCT:VC VEN:VE VNM:VN VUT:VU WSM:WS XKX:XK YEM:YE ZAF:ZA ZMB:ZM ZWE:ZW D:DE RKS:XK"
  )
    .split(" ")
    .map((pair) => pair.split(":") as [string, string]),
);

/** "KEN" or "KE" → "KE"; "" when it is not a country. */
export function toIso2(code: unknown): string {
  if (typeof code !== "string") return "";
  const clean = code.trim().toUpperCase();
  if (ISO3[clean]) return ISO3[clean];
  return Object.values(ISO3).includes(clean) ? clean : "";
}

/** The country of a stored mobile number, "" when it can't be told. */
export function phoneCountry(phone: unknown): string {
  if (typeof phone !== "string" || !phone.startsWith("+")) return "";
  return parsePhoneNumberFromString(phone)?.country ?? "";
}

export interface UserCountry {
  /** ISO 3166 alpha-2, or "" when not known yet. */
  code: string;
  source: "id" | "phone" | "";
}

export function userCountry(
  user: {
    phone?: string | null;
    identityCheck?: { status?: string; country?: string } | null;
  } | null,
): UserCountry {
  const own = user?.identityCheck;
  if (own?.status === "verified" && own.country) return { code: own.country, source: "id" };
  const code = phoneCountry(user?.phone);
  return code ? { code, source: "phone" } : { code: "", source: "" };
}
