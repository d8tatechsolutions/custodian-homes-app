/**
 * The automatic listing check's text and name rules (client decision
 * 2026-12-03). Pure and client-safe: the server runs them, and screens use
 * `reasonText` to explain a result.
 *
 * Every rule is built to over-report rather than miss: a finding never
 * blocks anyone, it only sends the listing to a person at Custodian Homes.
 */

export type CheckField = "name" | "description" | "area" | "location";

export const CHECK_REASON_CODES = [
  // Text (any field)
  "contact_phone",
  "contact_email",
  "contact_link",
  "contact_social",
  "other_platform",
  // Name rules (the building or listing name)
  "name_too_short",
  "name_caps",
  "name_emoji",
  "name_symbols",
  "name_shouting",
  // Photos
  "duplicate_photo",
  "repeated_photo",
  "photo_unreadable",
  // Same home
  "same_home",
  // Other
  "previously_rejected",
  "check_failed",
] as const;
export type CheckReasonCode = (typeof CHECK_REASON_CODES)[number];

export interface CheckReason {
  code: CheckReasonCode;
  field?: CheckField;
  /** Number of photos, for photo reasons. */
  count?: number;
}

/**
 * Reasons the lister is told about, so they can fix them. The others (possible
 * duplicates, unreadable photos, earlier rejections) are only for Custodian
 * Homes: naming them would show a dishonest lister how to slip past.
 */
const LISTER_VISIBLE = new Set<CheckReasonCode>([
  "contact_phone",
  "contact_email",
  "contact_link",
  "contact_social",
  "other_platform",
  "name_too_short",
  "name_caps",
  "name_emoji",
  "name_symbols",
  "name_shouting",
  "repeated_photo",
]);

export function isListerVisible(reason: CheckReason): boolean {
  return LISTER_VISIBLE.has(reason.code);
}

// ── Text helpers ──

/** Digits written as words, in English, Kiswahili and Somali. */
const DIGIT_WORDS = new Map<string, string>([
  ["zero", "0"],
  ["oh", "0"],
  ["one", "1"],
  ["two", "2"],
  ["three", "3"],
  ["four", "4"],
  ["five", "5"],
  ["six", "6"],
  ["seven", "7"],
  ["eight", "8"],
  ["nine", "9"],
  ["sifuri", "0"],
  ["moja", "1"],
  ["mbili", "2"],
  ["tatu", "3"],
  ["nne", "4"],
  ["tano", "5"],
  ["sita", "6"],
  ["saba", "7"],
  ["nane", "8"],
  ["tisa", "9"],
  ["eber", "0"],
  ["kow", "1"],
  ["hal", "1"],
  ["laba", "2"],
  ["saddex", "3"],
  ["afar", "4"],
  ["shan", "5"],
  ["lix", "6"],
  ["toddoba", "7"],
  ["toddobo", "7"],
  ["siddeed", "8"],
  ["sagaal", "9"],
]);

/** 9 or more digits in a row (Kenyan and Somali mobiles have 9 after the 0 or code). */
const MIN_PHONE_DIGITS = 9;

/** Letter look-alikes people use to hide numbers: O for 0, I or l for 1. */
function unmaskDigits(text: string): string {
  return text.replace(/(?<=\d)[oO]|[oO](?=\d)/g, "0").replace(/(?<=\d)[lI|]|[lI|](?=\d)/g, "1");
}

/**
 * Phone shapes once separators are removed: an international number (+ or a
 * regional code), a local number starting 0, or a mobile without its 0
 * (Kenya 7…/1…, Somalia 6…). Shapes, not lengths, so a price range such as
 * 25000-45000 is not taken for a phone number.
 */
function isPhoneShape(digits: string, plus: boolean): boolean {
  if (plus) return digits.length >= 9 && digits.length <= 15;
  return (
    /^(?:254|255|256|257|250|251|252|253|211)\d{8,9}$/.test(digits) ||
    /^0\d{8,10}$/.test(digits) ||
    /^[17]\d{8}$/.test(digits) ||
    /^6\d{8}$/.test(digits)
  );
}

function hasDigitRun(text: string): boolean {
  // Digit groups joined by up to two spaces, dots, dashes, slashes or brackets
  // (never commas: 3,200,000 is a price). Any consecutive groups inside a run
  // may form the number, so "Rent 25000 0712 345 678" is still found.
  const runs = unmaskDigits(text).match(/\+?\d(?:[\s().\-/]{0,2}\d)+/g) ?? [];
  for (const run of runs) {
    const groups = run.match(/\+?\d+/g) ?? [];
    for (let i = 0; i < groups.length; i += 1) {
      let digits = "";
      const plus = groups[i].startsWith("+");
      for (let j = i; j < groups.length; j += 1) {
        digits += groups[j].replace("+", "");
        if (digits.length > 15) break;
        if (isPhoneShape(digits, plus)) return true;
      }
    }
  }
  return false;
}

/**
 * A number written partly or fully in words: "zero seven one two …" or
 * "07 one two 345 678". Runs of digit tokens are read as one number; it counts
 * when part of it has a phone shape, or when 9+ digits include 3+ words.
 */
function hasSpelledNumber(text: string): boolean {
  const tokens = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const runs: { groups: string[]; words: number }[] = [];
  let current: { groups: string[]; words: number } | null = null;
  for (const token of tokens) {
    const word = DIGIT_WORDS.get(token);
    const digits = word ?? (/^\d+$/.test(token) ? token : null);
    if (digits === null) {
      current = null;
      continue;
    }
    if (!current) {
      current = { groups: [], words: 0 };
      runs.push(current);
    }
    current.groups.push(digits);
    if (word) current.words += 1;
  }
  for (const run of runs) {
    if (run.words === 0) continue; // all digits: hasDigitRun reads those
    const all = run.groups.join("");
    if (all.length >= MIN_PHONE_DIGITS && run.words >= 3) return true;
    for (let i = 0; i < run.groups.length; i += 1) {
      let digits = "";
      for (let j = i; j < run.groups.length; j += 1) {
        digits += run.groups[j];
        if (digits.length > 15) break;
        if (isPhoneShape(digits, false)) return true;
      }
    }
  }
  return false;
}

export function hasPhoneNumber(text: string): boolean {
  return hasDigitRun(text) || hasSpelledNumber(text);
}

const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.[a-z]{2,}/iu;
/** "name (at) gmail (dot) com" and similar. */
const MASKED_EMAIL =
  /[\p{L}\p{N}._%+-]+\s*(?:\(at\)|\[at\]|\{at\}|\bat\b)\s*[\p{L}\p{N}-]+\s*(?:\(dot\)|\[dot\]|\{dot\}|\bdot\b)\s*[a-z]{2,}/iu;
/** Mail providers named on their own ("outlook" only as outlook.com: it also means a view). */
const MAIL_HOSTS =
  /\b(?:gmail|googlemail|yahoo|ymail|hotmail|icloud|protonmail|aol\s*(?:\.|dot)\s*com|outlook\s*(?:\.|dot)\s*com|live\s*(?:\.|dot)\s*com)\b/i;

export function hasEmail(text: string): boolean {
  return EMAIL.test(text) || MASKED_EMAIL.test(text) || MAIL_HOSTS.test(text);
}

const LINK_START = /\bhttps?:\/\/|\bwww\s*\./i;
/**
 * Endings that are not also everyday words, so a missing space after a full
 * stop ("spacious.House") is not taken for a website.
 */
const TLDS = "com|net|org|info|biz|io|co|ke|africa|xyz|online|site|ly";
const BARE_DOMAIN = new RegExp(
  `\\b[\\p{L}\\p{N}-]{2,}\\.(?:${TLDS})(?:\\.[a-z]{2})?(?![\\p{L}\\p{N}])`,
  "iu",
);

export function hasLink(text: string): boolean {
  return LINK_START.test(text) || BARE_DOMAIN.test(text);
}

const SOCIAL =
  /\b(?:whats\s*app|whatsapp|wa\.me|telegram|t\.me|instagram|facebook|fb|tiktok|tik\s*tok|twitter|snapchat|youtube|linkedin|viber|wechat)\b/i;
const HANDLE = /(?:^|[\s(,;:])@[\p{L}\p{N}_.]{3,}/u;

export function hasSocialContact(text: string): boolean {
  return SOCIAL.test(text) || HANDLE.test(text);
}

/**
 * Other property websites. "Airbnb" is left out on purpose: in Kenya it names
 * a way of letting ("Airbnb-ready"), not just another website.
 */
const OTHER_PLATFORMS =
  /\b(?:buy\s*rent\s*kenya|buyrentkenya|property\s*24|jiji|pigia\s*me|olx|booking\.com|kenya\s*property\s*centre|hauzisha|zillow|rightmove|lamudi|property\s*pro|jumia\s*house|facebook\s*marketplace|knight\s*frank\s*kenya|realtor\.com|propertyfinder|bayut|dubizzle|zoopla|trovit|nestoria|mitula)\b/i;

export function namesOtherPlatform(text: string): boolean {
  return OTHER_PLATFORMS.test(text);
}

// ── Name rules ──

const MIN_NAME_LETTERS = 3;
/** Fewer capital letters than this can be an acronym (KMA, ABC). */
const CAPS_MIN_LETTERS = 5;
const SHOUTING_WORDS =
  /\b(?:cheap|cheapest|urgent|urgently|hurry|bargain|giveaway|give\s*away|must\s*go|must\s*sell|act\s*fast|best\s*deal|best\s*price|deal\s*of\s*the|limited\s*offer|offer\s*offer|bei\s*nafuu|bei\s*rahisi|nafuu\s*sana|haraka|jaban|raqiis|degdeg|deg\s*deg)\b/i;
const EMOJI = /[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{FE0F}\u{20E3}]/u;
/** Decorative symbols (★ ♥ ✓ ☎ …): Unicode "other symbol", minus a few ordinary ones. */
const DECORATIVE = /[\p{So}]/u;
const REPEATED_SYMBOL = /([!?*#$%^~=+_|<>.,\-/\\])\1/;

export function nameProblems(name: string): CheckReasonCode[] {
  const problems: CheckReasonCode[] = [];
  const letters = name.match(/\p{L}/gu) ?? [];
  if (letters.length < MIN_NAME_LETTERS) problems.push("name_too_short");
  const cased = letters.filter((l) => l.toLowerCase() !== l.toUpperCase());
  if (cased.length >= CAPS_MIN_LETTERS && !/\p{Ll}/u.test(name)) problems.push("name_caps");
  if (EMOJI.test(name) || DECORATIVE.test(name)) problems.push("name_emoji");
  if (REPEATED_SYMBOL.test(name) || (name.match(/[!?]/g) ?? []).length >= 2) {
    problems.push("name_symbols");
  }
  if (SHOUTING_WORDS.test(name)) problems.push("name_shouting");
  return problems;
}

/** Contact details, links and other websites in any text. */
export function textProblems(text: string): CheckReasonCode[] {
  if (!text.trim()) return [];
  const problems: CheckReasonCode[] = [];
  if (hasPhoneNumber(text)) problems.push("contact_phone");
  if (hasEmail(text)) problems.push("contact_email");
  if (hasLink(text)) problems.push("contact_link");
  if (hasSocialContact(text)) problems.push("contact_social");
  if (namesOtherPlatform(text)) problems.push("other_platform");
  return problems;
}

export interface CheckTexts {
  name: string;
  description?: string;
  area?: string;
  location?: string;
}

/** All text and name findings for a listing, one per (code, field). */
export function textAndNameReasons(texts: CheckTexts): CheckReason[] {
  const reasons: CheckReason[] = [];
  for (const code of nameProblems(texts.name)) reasons.push({ code, field: "name" });
  const fields: [CheckField, string | undefined][] = [
    ["name", texts.name],
    ["description", texts.description],
    ["area", texts.area],
    ["location", texts.location],
  ];
  for (const [field, value] of fields) {
    for (const code of textProblems(value ?? "")) reasons.push({ code, field });
  }
  return reasons;
}

// ── Same-home matching ──

/** Lower-case, no accents, punctuation as spaces, single spaces. */
export function normalizeName(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** Same place: equal, or one names the other as whole words ("Kilimani" in "Kilimani, Nairobi"). */
export function samePlace(a: string, b: string): boolean {
  const x = normalizeName(a);
  const y = normalizeName(b);
  if (!x || !y) return false;
  if (x === y) return true;
  return ` ${x} `.includes(` ${y} `) || ` ${y} `.includes(` ${x} `);
}

/** Phone digits only, last 9 (so +254712… and 0712… match). */
export function phoneKey(value: string): string {
  const digits = value.replace(/\D/g, "");
  return digits.length >= MIN_PHONE_DIGITS ? digits.slice(-9) : "";
}

/**
 * A case-insensitive pattern for the database that matches the same name
 * with any punctuation or spacing between its words.
 */
export function namePattern(name: string): RegExp | null {
  const words = normalizeName(name).split(" ").filter(Boolean);
  if (words.length === 0) return null;
  const escaped = words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp(`^[\\W_]*${escaped.join("[\\W_]+")}[\\W_]*$`, "i");
}

// ── Wording ──

type Translate = (key: string, values?: Record<string, string | number>) => string;

const FIELD_LABELS: Record<CheckField, string> = {
  name: "Name",
  description: "Description",
  area: "Area",
  location: "Location",
};

const REASON_LABELS: Record<CheckReasonCode, string> = {
  contact_phone: "has a phone number",
  contact_email: "has an email address",
  contact_link: "has a website link",
  contact_social: "has a WhatsApp or social media contact",
  other_platform: "names another property website",
  name_too_short: "needs at least 3 letters",
  name_caps: "is all in capital letters",
  name_emoji: "has emojis or decorative symbols",
  name_symbols: "repeats symbols such as !!",
  name_shouting: "uses words like cheap or urgent",
  duplicate_photo: "Photos match photos on another home",
  repeated_photo: "The same photo is used more than once",
  photo_unreadable: "Some photos could not be checked",
  same_home: "This home may already be listed",
  previously_rejected: "Not approved before, so a person checks it again",
  check_failed: "The automatic check could not finish",
};

/** One line explaining a reason, e.g. "Description: has a phone number". */
/** English, with {placeholders} filled in (for server text and tests). */
const plainEnglish: Translate = (key, values) =>
  key.replace(/\{(\w+)\}/g, (match, name: string) =>
    values && name in values ? String(values[name]) : match,
  );

export function reasonText(reason: CheckReason, t: Translate = plainEnglish): string {
  if (reason.code === "duplicate_photo" && reason.count) {
    return reason.count === 1
      ? t("1 photo matches a photo on another home")
      : t("{n} photos match photos on another home", { n: reason.count });
  }
  if (reason.code === "photo_unreadable" && reason.count) {
    return reason.count === 1
      ? t("1 photo could not be checked")
      : t("{n} photos could not be checked", { n: reason.count });
  }
  const label = t(REASON_LABELS[reason.code]);
  if (!reason.field) return label;
  return t("{field}: {problem}", { field: t(FIELD_LABELS[reason.field]), problem: label });
}

/** Keeps one reason per (code, field). */
export function uniqueReasons(reasons: CheckReason[]): CheckReason[] {
  const seen = new Set<string>();
  return reasons.filter((r) => {
    const key = `${r.code}:${r.field ?? ""}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** `reviewedByUserId` of a listing the automatic check put live. */
export const AUTO_REVIEWER = "auto-check";
