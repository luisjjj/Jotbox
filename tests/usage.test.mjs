import assert from "node:assert/strict";
import { test } from "node:test";
import {
  enterpriseMonthlySeconds,
  freeAllowanceSeconds,
  legacyProMonthlySeconds,
  planMonthlySeconds,
  powerMaxMonthlySeconds,
  powerMonthlySeconds,
  starterMonthlySeconds,
  usageSnapshot,
} from "../server/api/usage.mjs";
import {
  customPack,
  customRateNaira,
  findMinutePack,
  minutePackList,
  resolveMinutePack,
} from "../server/api/minute-packs.mjs";
import { decideQuota, overLimitMessage } from "../server/api/quota.mjs";

test("free listening is a lifetime 100 minutes and can be changed", () => {
  assert.equal(freeAllowanceSeconds({}), 6000);
  assert.equal(freeAllowanceSeconds({ JOTBOX_FREE_MONTH_MINUTES: "45" }), 2700);
  assert.equal(freeAllowanceSeconds({ JOTBOX_FREE_MONTH_MINUTES: "0" }), 6000);
  assert.equal(freeAllowanceSeconds({ JOTBOX_FREE_MONTH_MINUTES: "" }), 6000);
  assert.equal(freeAllowanceSeconds({ JOTBOX_FREE_MONTH_MINUTES: "not-a-number" }), 6000);
});

test("usage reports the remainder and never goes below zero", () => {
  const start = "2026-11-01T00:00:00.000Z";
  const end = "2026-12-01T00:00:00.000Z";
  const usage = usageSnapshot(1200, { limitSeconds: 3600 }, { start, end });
  assert.equal(usage.unlimited, false);
  assert.equal(usage.usedSeconds, 1200);
  assert.equal(usage.limitSeconds, 3600);
  assert.equal(usage.remainingSeconds, 2400);
  assert.equal(usage.periodStart, Date.parse(start));
  assert.equal(usage.periodEnd, Date.parse(end));

  const over = usageSnapshot(4000.2, { limitSeconds: 3600 });
  assert.equal(over.usedSeconds, 4001);
  assert.equal(over.remainingSeconds, 0);
});

test("Starter is 20 hours, Power 35, Power Max 50, legacy Pro keeps 20, enterprise 1000", () => {
  assert.equal(starterMonthlySeconds({}), 20 * 3600);
  assert.equal(starterMonthlySeconds({ JOTBOX_STARTER_MONTH_HOURS: "8" }), 8 * 3600);
  assert.equal(starterMonthlySeconds({ JOTBOX_STARTER_MONTH_HOURS: "0" }), 20 * 3600);

  assert.equal(powerMonthlySeconds({}), 35 * 3600);
  assert.equal(powerMonthlySeconds({ JOTBOX_POWER_MONTH_HOURS: "40" }), 40 * 3600);
  assert.equal(powerMonthlySeconds({ JOTBOX_POWER_MONTH_HOURS: "0" }), 35 * 3600);

  assert.equal(powerMaxMonthlySeconds({}), 50 * 3600);
  assert.equal(powerMaxMonthlySeconds({ JOTBOX_POWER_MAX_MONTH_HOURS: "60" }), 60 * 3600);
  assert.equal(powerMaxMonthlySeconds({ JOTBOX_POWER_MAX_MONTH_HOURS: "0" }), 50 * 3600);

  assert.equal(legacyProMonthlySeconds({}), 20 * 3600);
  assert.equal(legacyProMonthlySeconds({ JOTBOX_PRO_MONTH_HOURS: "12" }), 12 * 3600);
  assert.equal(legacyProMonthlySeconds({ JOTBOX_PRO_MONTH_HOURS: "not-a-number" }), 20 * 3600);

  assert.equal(enterpriseMonthlySeconds({}), 1000 * 3600);
  assert.equal(enterpriseMonthlySeconds({ JOTBOX_ENTERPRISE_MONTH_HOURS: "2000" }), 1000 * 3600);

  assert.equal(planMonthlySeconds("free", {}), 6000);
  assert.equal(planMonthlySeconds("starter", {}), 20 * 3600);
  assert.equal(planMonthlySeconds("power", {}), 35 * 3600);
  assert.equal(planMonthlySeconds("power_max", {}), 50 * 3600);
  assert.equal(planMonthlySeconds("pro", {}), 20 * 3600);
  assert.equal(planMonthlySeconds("enterprise", {}), 1000 * 3600);
});

test("enterprise usage hides a larger cap as unlimited", () => {
  const usage = usageSnapshot(99_999, { unlimited: true, limitSeconds: 3600 });
  assert.equal(usage.unlimited, true);
  assert.equal(usage.limitSeconds, null);
  assert.equal(usage.remainingSeconds, null);
  assert.equal(usage.usedSeconds, 99_999);
});

test("pay as you go packs keep a margin over the two-pass Scribe cost", () => {
  const packs = minutePackList({}, 1400);
  assert.deepEqual(
    packs.map((pack) => [pack.key, pack.minutes, pack.naira, pack.perMinuteNaira]),
    [
      ["small", 100, 2500, 25],
      ["standard", 250, 5500, 22],
      ["large", 600, 12000, 20],
      ["team", 1500, 27000, 18],
    ],
  );
  for (const pack of packs) {
    assert.equal(pack.amountKobo, pack.naira * 100);
    // $0.45 an audio hour at 1,400 Naira per dollar is about 10.5 Naira a minute.
    assert.ok(pack.perMinuteNaira >= 18, `${pack.key} is priced too close to cost`);
  }
});

test("a pack amount can be overridden without changing its minutes", () => {
  const small = findMinutePack("small", { PAYSTACK_PACK_SMALL_AMOUNT_NGN: "3000" }, 1400);
  assert.equal(small.naira, 3000);
  assert.equal(small.amountKobo, 300_000);
  assert.equal(small.minutes, 100);
  assert.equal(small.perMinuteNaira, 30);
  assert.equal(findMinutePack("nope", {}, 1400), null);
  assert.equal(findMinutePack("", {}, 1400), null);
});

test("a custom pack prices chosen minutes along the ladder", () => {
  assert.equal(customRateNaira(30), 25);
  assert.equal(customRateNaira(249), 25);
  assert.equal(customRateNaira(250), 22);
  assert.equal(customRateNaira(599), 22);
  assert.equal(customRateNaira(600), 20);
  assert.equal(customRateNaira(1499), 20);
  assert.equal(customRateNaira(1500), 18);
  assert.equal(customRateNaira(6000), 18);

  const small = customPack(120, {}, 1400);
  assert.equal(small.key, "custom-120");
  assert.equal(small.minutes, 120);
  assert.equal(small.perMinuteNaira, 25);
  assert.equal(small.naira, 3000);
  assert.equal(small.amountKobo, 300_000);

  assert.equal(customPack(600, {}, 1400).naira, 12000);
  assert.equal(customPack(2000, {}, 1400).naira, 36000);
  assert.equal(customPack(29, {}, 1400), null);
  assert.equal(customPack(6001, {}, 1400), null);
  assert.equal(customPack("nope", {}, 1400), null);

  assert.equal(findMinutePack("custom-120", {}, 1400).naira, 3000);
  assert.equal(resolveMinutePack({ minutes: 120 }, {}, 1400).naira, 3000);
  assert.equal(resolveMinutePack("120", {}, 1400).naira, 3000);
  assert.equal(resolveMinutePack({ key: "small" }, {}, 1400).minutes, 100);
});

test("a wallet capture is limited by its balance, not monthly usage", () => {
  const allowed = decideQuota({ usedSeconds: 0, reservedSeconds: 0, limitSeconds: 1800, seconds: 600 });
  assert.equal(allowed.allowed, true);
  assert.equal(allowed.remainingSeconds, 1800);

  const refused = decideQuota({ usedSeconds: 0, reservedSeconds: 1200, limitSeconds: 1800, seconds: 900 });
  assert.equal(refused.allowed, false);
  assert.equal(refused.remainingSeconds, 600);
});

test("a subscriber's wallet extends the plan allowance instead of replacing it", () => {
  const limit = 20 * 3600;
  const used = 19.5 * 3600;
  const blended = decideQuota({
    usedSeconds: used,
    reservedSeconds: 0,
    limitSeconds: limit,
    walletSeconds: 3600,
    seconds: 3600,
  });
  assert.equal(blended.planRemainingSeconds, 0.5 * 3600);
  assert.equal(blended.allowed, true);
  assert.equal(blended.remainingSeconds, 1.5 * 3600);

  const tooLong = decideQuota({
    usedSeconds: limit,
    reservedSeconds: 0,
    limitSeconds: limit,
    walletSeconds: 3600,
    seconds: 4000,
  });
  assert.equal(tooLong.allowed, false);

  const exhausted = decideQuota({
    usedSeconds: limit,
    reservedSeconds: 0,
    limitSeconds: limit,
    walletSeconds: 0,
    seconds: 60,
  });
  assert.equal(exhausted.allowed, false);
  assert.equal(exhausted.remainingSeconds, 0);
});

test("over-limit copy names the wallet, plan, or free allowance", () => {
  assert.match(overLimitMessage("free", 0, true, "payg"), /Top up to keep listening/);
  assert.match(overLimitMessage("free", 0, true, "free"), /100 free listening minutes/);
  assert.match(
    overLimitMessage("starter", 20 * 3600, true, "monthly"),
    /used the 20 hours included with your plan this month\. Top up pay as you go/,
  );
  assert.match(
    overLimitMessage("power_max", 50 * 3600, false, "monthly"),
    /Top up pay as you go or shorten the capture/,
  );
  assert.match(overLimitMessage("enterprise", 1000 * 3600, true, "enterprise"), /workspace has used its listening time/);
});
