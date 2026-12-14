import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import {
  billingConfig,
  clampPeriodEnd,
  cycleTier,
  eventTime,
  isEntitled,
  parseInterval,
  planOf,
  planKeyForCharge,
  storedInterval,
  subscriptionView,
  validPaidCharge,
  verifyWebhookSignature,
} from "../server/api/billing.mjs";
import { PRO_SHARE_DAYS, PRO_SHARE_LINKS, FREE_SHARE_DAYS, FREE_SHARE_LINKS, shareLimits } from "../server/api/limits.mjs";

const DAY = 24 * 60 * 60 * 1000;

test("Starter is $7, Power $16, Power Max $30, each with a 10x yearly cycle", () => {
  const config = billingConfig({});
  assert.equal(config.usd, 7);
  assert.equal(config.ngnPerUsd, 1400);
  assert.equal(config.naira, 9_800);
  assert.equal(config.amountKobo, 980_000);
  assert.deepEqual(config.tiers.starter, {
    key: "starter",
    label: "Starter Pro",
    usd: 7,
    naira: 9_800,
    amountKobo: 980_000,
    planCode: "",
    yearly: {
      usd: 70,
      naira: 98_000,
      amountKobo: 9_800_000,
      planCode: "",
    },
  });
  assert.deepEqual(config.tiers.power, {
    key: "power",
    label: "Power User",
    usd: 16,
    naira: 22_400,
    amountKobo: 2_240_000,
    planCode: "",
    yearly: {
      usd: 160,
      naira: 224_000,
      amountKobo: 22_400_000,
      planCode: "",
    },
  });
  assert.deepEqual(config.tiers.power_max, {
    key: "power_max",
    label: "Power Max",
    usd: 30,
    naira: 42_000,
    amountKobo: 4_200_000,
    planCode: "",
    yearly: {
      usd: 300,
      naira: 420_000,
      amountKobo: 42_000_000,
      planCode: "",
    },
  });
  assert.equal(config.currency, "NGN");
  assert.equal(config.interval, "monthly");
  assert.equal(config.configured, false);
  assert.equal(config.live, false);
});

test("billing intervals parse and fall back to monthly", () => {
  assert.equal(parseInterval("monthly"), "monthly");
  assert.equal(parseInterval("Month"), "monthly");
  assert.equal(parseInterval("annually"), "annually");
  assert.equal(parseInterval("yearly"), "annually");
  assert.equal(parseInterval("annual"), "annually");
  assert.equal(parseInterval("weekly"), null);
  assert.equal(parseInterval(""), null);
  assert.equal(storedInterval("year"), "annually");
  assert.equal(storedInterval("weekly"), "monthly");
  assert.equal(storedInterval(null, "annually"), "annually");

  const starter = billingConfig({}).tiers.starter;
  const yearly = cycleTier(starter, "annually");
  assert.equal(yearly.interval, "annually");
  assert.equal(yearly.usd, 70);
  assert.equal(yearly.naira, 98_000);
  assert.equal(yearly.amountKobo, 9_800_000);
  const monthly = cycleTier(starter, "monthly");
  assert.equal(monthly.interval, "monthly");
  assert.equal(monthly.amountKobo, 980_000);
});

test("only a live secret key is reported as live", () => {
  assert.equal(billingConfig({ PAYSTACK_SECRET_KEY: "sk_test_example" }).live, false);
  assert.equal(billingConfig({ PAYSTACK_SECRET_KEY: "sk_live_example" }).live, true);
  assert.equal(billingConfig({ PAYSTACK_SECRET_KEY: " sk_live_example " }).live, true);
});

test("Naira amount and rate can be set without changing the plan currency", () => {
  const config = billingConfig({
    PAYSTACK_SECRET_KEY: "sk_test_example",
    PAYSTACK_PRO_AMOUNT_NGN: "9500",
    JOTBOX_USD_TO_NGN: "1500",
    PAYSTACK_PLAN_CODE: "PLN_existing",
  });
  assert.equal(config.naira, 9_500);
  assert.equal(config.amountKobo, 950_000);
  assert.equal(config.ngnPerUsd, 1_500);
  assert.equal(config.planCode, "PLN_existing");
  assert.equal(config.configured, true);
});

test("blank or broken pricing env falls back instead of charging zero", () => {
  const config = billingConfig({
    PAYSTACK_PRO_AMOUNT_NGN: "",
    JOTBOX_USD_TO_NGN: "not-a-number",
  });
  assert.equal(config.naira, 9_800);
  assert.equal(config.amountKobo, 980_000);
});

test("webhook signatures use the raw body and reject tampering", () => {
  const secret = "sk_test_secret";
  const raw = Buffer.from(JSON.stringify({ event: "charge.success", data: { id: 1 } }));
  const signature = createHmac("sha512", secret).update(raw).digest("hex");

  assert.equal(verifyWebhookSignature(raw, signature, secret), true);
  assert.equal(verifyWebhookSignature(Buffer.from(`${raw.toString()} `), signature, secret), false);
  assert.equal(verifyWebhookSignature(raw, "deadbeef", secret), false);
  assert.equal(verifyWebhookSignature(raw, "", secret), false);
  assert.equal(verifyWebhookSignature(raw, signature, ""), false);
});

test("paid statuses keep Pro, and a cancelled plan keeps the paid period", () => {
  assert.equal(isEntitled(null), false);
  assert.equal(isEntitled({ status: "active" }), true);
  assert.equal(isEntitled({ status: "attention" }), true);
  assert.equal(isEntitled({ status: "non-renewing" }), true);
  assert.equal(isEntitled({ status: "completed" }), false);
  assert.equal(
    isEntitled({ status: "cancelled", next_payment_at: "2026-12-01T00:00:00.000Z" }, Date.parse("2026-11-13")),
    true,
  );
  assert.equal(
    isEntitled({ status: "cancelled", next_payment_at: "2026-11-01T00:00:00.000Z" }, Date.parse("2026-11-13")),
    false,
  );
});

test("an active manual enterprise row stays on without a Paystack period", () => {
  const now = Date.parse("2026-11-13");
  const enterprise = {
    plan_key: "enterprise",
    provider: "manual",
    status: "active",
    started_at: "2020-01-01T00:00:00.000Z",
  };
  assert.equal(isEntitled(enterprise, now), true);
  assert.equal(planOf(enterprise, now), "enterprise");
  assert.equal(planOf({ ...enterprise, status: "cancelled" }, now), "free");
});

test("planOf sends unpaid or unknown rows to free", () => {
  const now = Date.parse("2026-11-13");
  assert.equal(planOf(null, now), "free");
  assert.equal(planOf({ plan_key: "pro", status: "completed" }, now), "free");
  assert.equal(
    planOf({ plan_key: "pro", status: "active", started_at: new Date(now - DAY).toISOString() }, now),
    "pro",
  );
  assert.equal(
    planOf({ plan_key: "starter", status: "active", started_at: new Date(now - DAY).toISOString() }, now),
    "starter",
  );
  assert.equal(
    planOf({ plan_key: "power", status: "active", started_at: new Date(now - DAY).toISOString() }, now),
    "power",
  );
  assert.equal(
    planOf({ plan_key: "power_max", status: "active", started_at: new Date(now - DAY).toISOString() }, now),
    "power_max",
  );
});

test("a legacy Pro row is not downgraded by a charge plan code", () => {
  const config = billingConfig({ PAYSTACK_PLAN_CODE: "PLN_starter", PAYSTACK_POWER_PLAN_CODE: "PLN_power" });
  const existing = { plan_key: "pro", plan_code: "PLN_legacy" };
  const checkout = { plan_key: "starter", plan_code: "PLN_starter" };

  assert.equal(
    planKeyForCharge({ metadata: {}, checkout: null, existing, chargePlanCode: "PLN_starter", config }),
    "pro",
  );
  assert.equal(
    planKeyForCharge({ metadata: {}, checkout, existing, chargePlanCode: "PLN_starter", config }),
    "starter",
  );
  assert.equal(
    planKeyForCharge({ metadata: {}, checkout: null, existing: null, chargePlanCode: "PLN_power", config }),
    "power",
  );
  assert.equal(
    planKeyForCharge({ metadata: {}, checkout: null, existing: null, chargePlanCode: "PLN_unknown", config }),
    null,
  );
  assert.equal(
    planKeyForCharge({ metadata: { plan_key: "power_max" }, checkout: null, existing, chargePlanCode: "PLN_starter", config }),
    "power_max",
  );
  const maxConfig = billingConfig({ PAYSTACK_POWER_MAX_PLAN_CODE: "PLN_max", PAYSTACK_POWER_MAX_YEARLY_PLAN_CODE: "PLN_max_year" });
  assert.equal(
    planKeyForCharge({ metadata: {}, checkout: null, existing: null, chargePlanCode: "PLN_max", config: maxConfig }),
    "power_max",
  );
  assert.equal(
    planKeyForCharge({ metadata: {}, checkout: null, existing: null, chargePlanCode: "PLN_max_year", config: maxConfig }),
    "power_max",
  );
});

test("subscription view turns database rows into client-safe values", () => {
  const view = subscriptionView({
    plan_key: "pro",
    status: "active",
    currency: "NGN",
    amount: 1_120_000,
    interval: "monthly",
    next_payment_at: "2026-12-13T00:00:00.000Z",
    current_period_end: "2026-12-13T00:00:00.000Z",
    last_reconciled_at: "2026-11-13T01:00:00.000Z",
    started_at: "2026-11-13T00:00:00.000Z",
    cancelled_at: null,
  });
  assert.equal(view.planKey, "pro");
  assert.equal(view.amount, 1_120_000);
  assert.equal(view.nextPaymentAt, Date.parse("2026-12-13T00:00:00.000Z"));
  assert.equal(view.periodEnd, Date.parse("2026-12-13T00:00:00.000Z"));
  assert.equal(view.reconciledAt, Date.parse("2026-11-13T01:00:00.000Z"));
  assert.equal(view.cancelledAt, null);
  assert.equal(subscriptionView(null), null);
});

test("a paid period can never reach past 32 days, however the event is shaped", () => {
  const now = Date.parse("2026-11-13T00:00:00.000Z");
  const fromNow = (days) => new Date(now + days * DAY).toISOString();

  assert.equal(clampPeriodEnd(fromNow(30), now).getTime(), now + 30 * DAY);
  assert.equal(clampPeriodEnd(fromNow(3_650), now).getTime(), now + 32 * DAY);
  assert.equal(clampPeriodEnd("not-a-date", now).getTime(), now + 30 * DAY);
  assert.equal(clampPeriodEnd(null, now).getTime(), now + 30 * DAY);
});

test("a yearly period is clamped to a year, never to a month or past it", () => {
  const now = Date.parse("2026-11-13T00:00:00.000Z");
  const fromNow = (days) => new Date(now + days * DAY).toISOString();

  assert.equal(clampPeriodEnd(fromNow(365), now, null, "annually").getTime(), now + 365 * DAY);
  assert.equal(clampPeriodEnd(fromNow(3_650), now, null, "annually").getTime(), now + 370 * DAY);
  assert.equal(clampPeriodEnd(null, now, null, "yearly").getTime(), now + 365 * DAY);
  assert.equal(clampPeriodEnd(fromNow(365), now, null, "monthly").getTime(), now + 32 * DAY);
});

test("clamping keeps a longer period that was already paid for", () => {
  const now = Date.parse("2026-11-13T00:00:00.000Z");
  const alreadyPaid = now + 20 * DAY;
  assert.equal(clampPeriodEnd(now + 5 * DAY, now, alreadyPaid).getTime(), alreadyPaid);
  assert.equal(clampPeriodEnd(now + 40 * DAY, now, alreadyPaid).getTime(), now + 32 * DAY);

  const annualPaid = now + 300 * DAY;
  assert.equal(clampPeriodEnd(now + 20 * DAY, now, annualPaid, "annually").getTime(), annualPaid);
  assert.equal(clampPeriodEnd(now + 500 * DAY, now, annualPaid, "annually").getTime(), now + 370 * DAY);
});

test("active and attention plans fall away after their grace window", () => {
  const now = Date.parse("2026-11-13T00:00:00.000Z");
  assert.equal(isEntitled({ status: "active", current_period_end: new Date(now + DAY).toISOString() }, now), true);
  assert.equal(isEntitled({ status: "active", current_period_end: new Date(now - 2 * DAY).toISOString() }, now), false);
  assert.equal(isEntitled({ status: "attention", current_period_end: new Date(now - DAY).toISOString() }, now), true);
  assert.equal(isEntitled({ status: "attention", current_period_end: new Date(now - 3 * DAY).toISOString() }, now), false);
  assert.equal(isEntitled({ status: "cancelled" }, now), false);
  assert.equal(
    isEntitled(
      { status: "cancelled", current_period_end: new Date(now + 2 * DAY).toISOString() },
      now,
    ),
    true,
  );
});

test("free sharing is one live link for seven days, Pro is five for thirty", () => {
  assert.deepEqual(shareLimits(false), { links: FREE_SHARE_LINKS, days: FREE_SHARE_DAYS });
  assert.deepEqual(shareLimits(true), { links: PRO_SHARE_LINKS, days: PRO_SHARE_DAYS });
  assert.equal(FREE_SHARE_LINKS, 1);
  assert.equal(FREE_SHARE_DAYS, 7);
  assert.equal(PRO_SHARE_LINKS, 5);
  assert.equal(PRO_SHARE_DAYS, 30);
});

test("subscription events are ordered by updated_at, money by paid_at", () => {
  const old = "2025-01-01T00:00:00.000Z";
  const paid = "2026-11-13T09:00:00.000Z";
  const updated = "2026-11-14T09:00:00.000Z";

  assert.equal(
    eventTime("subscription.disable", { created_at: old, updated_at: updated }).getTime(),
    Date.parse(updated),
  );
  assert.equal(
    eventTime("charge.success", { created_at: old, paid_at: paid, updated_at: updated }).getTime(),
    Date.parse(paid),
  );
  assert.equal(
    eventTime("invoice.payment_failed", { transaction: { paid_at: paid }, updated_at: updated }).getTime(),
    Date.parse(paid),
  );
});

test("a charge is checked against the price quoted at checkout, not the current price", () => {
  const config = billingConfig({ PAYSTACK_PRO_AMOUNT_NGN: "15000" });
  const transaction = {
    status: "success",
    amount: 800_000,
    currency: "NGN",
    metadata: { plan_key: "pro" },
  };
  const checkout = { amount: 800_000, currency: "NGN", plan_code: "PLN_pro" };

  assert.equal(validPaidCharge(transaction, { config, existing: null, planCode: "PLN_pro" }), false);
  assert.equal(validPaidCharge(transaction, { config, existing: null, planCode: "PLN_pro", checkout }), true);
  assert.equal(
    validPaidCharge(
      { ...transaction, amount: 500_000 },
      { config, existing: null, planCode: "PLN_pro", checkout },
    ),
    false,
  );
});

test("a charge must match the quoted amount to the kobo", () => {
  const config = billingConfig({});
  const checkout = { amount: 800_000, currency: "NGN", plan_code: "PLN_pro" };
  const charge = (amount) => ({
    status: "success",
    amount,
    currency: "NGN",
    metadata: { plan_key: "pro" },
  });

  assert.equal(validPaidCharge(charge(800_000), { config, existing: null, planCode: "PLN_pro", checkout }), true);
  assert.equal(validPaidCharge(charge(800_001), { config, existing: null, planCode: "PLN_pro", checkout }), false);
  assert.equal(validPaidCharge(charge(799_999), { config, existing: null, planCode: "PLN_pro", checkout }), false);
  assert.equal(
    validPaidCharge(charge(800_000), { config, existing: null, planCode: "PLN_pro", checkout: { ...checkout, currency: "GHS" } }),
    false,
  );
  assert.equal(
    validPaidCharge(
      { ...charge(800_000), plan: { plan_code: "PLN_other" } },
      { config, existing: null, planCode: "PLN_pro", checkout },
    ),
    false,
  );
});

test("a Power Max checkout takes the Power Max price and yearly cycle", () => {
  const config = billingConfig({});
  const monthly = cycleTier(config.tiers.power_max, "monthly");
  const yearly = cycleTier(config.tiers.power_max, "annually");
  assert.equal(monthly.amountKobo, 4_200_000);
  assert.equal(yearly.amountKobo, 42_000_000);
  assert.equal(yearly.interval, "annually");

  const charge = (amount, interval) => ({
    status: "success",
    amount,
    currency: "NGN",
    metadata: { plan_key: "power_max" },
    plan: { interval },
  });

  const yearlyCheckout = { amount: 42_000_000, currency: "NGN", plan_code: "PLN_max_year", interval: "annually" };
  assert.equal(
    validPaidCharge(charge(42_000_000, "annually"), {
      config,
      existing: null,
      planCode: "PLN_max_year",
      checkout: yearlyCheckout,
      tier: yearly,
    }),
    true,
  );
  assert.equal(
    validPaidCharge(charge(42_000_000, "monthly"), {
      config,
      existing: null,
      planCode: "PLN_max_year",
      checkout: yearlyCheckout,
      tier: yearly,
    }),
    false,
  );
  assert.equal(
    validPaidCharge(charge(4_200_000, "monthly"), {
      config,
      existing: null,
      planCode: "PLN_max",
      checkout: { amount: 4_200_000, currency: "NGN", plan_code: "PLN_max", interval: "monthly" },
      tier: monthly,
    }),
    true,
  );
});

test("a Power checkout takes the Power price, not the Starter price", () => {
  const config = billingConfig({});
  const checkout = { amount: 2_240_000, currency: "NGN", plan_code: "PLN_power" };
  const charge = (amount) => ({
    status: "success",
    amount,
    currency: "NGN",
    metadata: { plan_key: "power" },
  });

  assert.equal(
    validPaidCharge(charge(2_240_000), {
      config,
      existing: null,
      planCode: "PLN_power",
      checkout,
      tier: config.power,
    }),
    true,
  );
  assert.equal(
    validPaidCharge(charge(980_000), {
      config,
      existing: null,
      planCode: "PLN_power",
      checkout,
      tier: config.power,
    }),
    false,
  );
});
