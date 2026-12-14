/**
 * One-time listening packs.
 *
 * Prices are Naira-native because Paystack charges a Naira amount once. Each
 * pack keeps a margin over the listening cost at the current FX rate, so the
 * list is deliberately shorter and dearer than the cheapest competitor. An
 * operator can override a pack amount without a deploy.
 *
 * Alongside the four fixed packs, a custom metre lets someone choose any
 * number of minutes and pays the ladder rate for that size: the bigger the
 * block, the lower the per-minute price, matching the fixed packs.
 */

const DEFAULT_NGN_PER_USD = 1400;

export const MINUTE_PACKS = [
  {
    key: "small",
    label: "Small",
    minutes: 100,
    naira: 2500,
    env: "PAYSTACK_PACK_SMALL_AMOUNT_NGN",
  },
  {
    key: "standard",
    label: "Standard",
    minutes: 250,
    naira: 5500,
    env: "PAYSTACK_PACK_STANDARD_AMOUNT_NGN",
  },
  {
    key: "large",
    label: "Large",
    minutes: 600,
    naira: 12000,
    env: "PAYSTACK_PACK_LARGE_AMOUNT_NGN",
  },
  {
    key: "team",
    label: "Team",
    minutes: 1500,
    naira: 27000,
    env: "PAYSTACK_PACK_TEAM_AMOUNT_NGN",
  },
];

export const CUSTOM_MIN_MINUTES = 30;
export const CUSTOM_MAX_MINUTES = 6000;
export const CUSTOM_LADDER = [
  { fromMinutes: 30, perMinuteNaira: 25 },
  { fromMinutes: 250, perMinuteNaira: 22 },
  { fromMinutes: 600, perMinuteNaira: 20 },
  { fromMinutes: 1500, perMinuteNaira: 18 },
];

function positiveNumber(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function customRateNaira(minutes) {
  const count = Math.round(Number(minutes) || 0);
  for (let index = CUSTOM_LADDER.length - 1; index >= 0; index -= 1) {
    if (count >= CUSTOM_LADDER[index].fromMinutes) return CUSTOM_LADDER[index].perMinuteNaira;
  }
  return CUSTOM_LADDER[0].perMinuteNaira;
}

export function customPack(minutes, env = process.env, ngnPerUsd = DEFAULT_NGN_PER_USD) {
  const raw = Number(minutes);
  if (!Number.isFinite(raw)) return null;
  const count = Math.round(raw);
  if (count < CUSTOM_MIN_MINUTES || count > CUSTOM_MAX_MINUTES) return null;
  const perMinute = customRateNaira(count);
  const naira = count * perMinute;
  const rate = positiveNumber(ngnPerUsd, DEFAULT_NGN_PER_USD);
  return {
    key: `custom-${count}`,
    label: `${count} minutes`,
    minutes: count,
    naira,
    amountKobo: naira * 100,
    usd: Math.round(naira / rate),
    perMinuteNaira: perMinute,
    custom: true,
  };
}

export function minutePackList(env = process.env, ngnPerUsd = DEFAULT_NGN_PER_USD) {
  const rate = positiveNumber(ngnPerUsd, DEFAULT_NGN_PER_USD);
  return MINUTE_PACKS.map((pack) => {
    const naira = Math.round(positiveNumber(env[pack.env], pack.naira));
    return {
      key: pack.key,
      label: pack.label,
      minutes: pack.minutes,
      naira,
      amountKobo: naira * 100,
      usd: Math.round(naira / rate),
      perMinuteNaira: Math.round(naira / pack.minutes),
    };
  });
}

export function findMinutePack(key, env = process.env, ngnPerUsd = DEFAULT_NGN_PER_USD) {
  const wanted = String(key || "").trim().toLowerCase();
  const custom = wanted.match(/^custom-(\d+)$/);
  if (custom) return customPack(Number(custom[1]), env, ngnPerUsd);
  return minutePackList(env, ngnPerUsd).find((pack) => pack.key === wanted) ?? null;
}

export function resolveMinutePack(spec, env = process.env, ngnPerUsd = DEFAULT_NGN_PER_USD) {
  if (spec && typeof spec === "object") {
    if (spec.minutes !== undefined && spec.minutes !== null) {
      return customPack(spec.minutes, env, ngnPerUsd);
    }
    return findMinutePack(spec.key ?? spec.pack, env, ngnPerUsd);
  }
  const text = String(spec ?? "").trim();
  if (/^\d+$/.test(text)) return customPack(Number(text), env, ngnPerUsd);
  return findMinutePack(text, env, ngnPerUsd);
}
