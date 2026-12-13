import assert from "node:assert/strict";
import test from "node:test";
import { evaluateHardwareCase } from "../site/hardware-case.mjs";

const scenario = { widthBasis: "leaf", widthMm: 1150, weightKg: 86 };

test("the authored leaf exceeds two independent published component maxima", () => {
  const result = evaluateHardwareCase(scenario);
  assert.equal(result.status, "hold");
  assert.deepEqual(result.width, { state: "over", value: 1150, limit: 1100 });
  assert.deepEqual(result.weight, { state: "over", value: 86, limit: 80 });
});

test("both maxima are inclusive and fractional exceedances still hold the line", () => {
  const limits = { widthBasis: "leaf", widthMm: 1100, weightKg: 80 };
  const boundary = evaluateHardwareCase(limits);
  assert.equal(boundary.status, "within");
  assert.equal(boundary.width.state, "at");
  assert.equal(boundary.weight.state, "at");
  assert.equal(evaluateHardwareCase({ ...limits, widthMm: 1100.1 }).status, "hold");
  assert.equal(evaluateHardwareCase({ ...limits, weightKg: 80.1 }).status, "hold");
  const lower = evaluateHardwareCase({ ...limits, widthMm: 926, weightKg: "68.5" });
  assert.equal(lower.status, "within");
  assert.equal(lower.width.state, "below");
  assert.equal(lower.weight.state, "below");
});

test("D05 never releases a quote or manufacture, even for a leaf inside both headline limits", () => {
  for (const input of [scenario, {}, {widthBasis:"leaf",widthMm:1000,weightKg:72}]) {
    const result = evaluateHardwareCase(input);
    assert.deepEqual(result.approval, {customerQuote:false, production:false});
  }
});

test("frame, structural opening and unspecified widths provide no leaf measurement", () => {
  for (const widthBasis of ["opening", "frame", "unknown", "", undefined, "other"]) {
    for (const widthMm of [900, 1150]) {
      const result = evaluateHardwareCase({ widthBasis, widthMm, weightKg: 64 });
      assert.equal(result.status, "clarify");
      assert.equal(result.width.state, "needs-leaf");
      assert.equal(result.width.value, widthMm);
    }
    const weightExceeds = evaluateHardwareCase({ ...scenario, widthBasis });
    assert.equal(weightExceeds.status, "hold");
    assert.equal(weightExceeds.width.state, "needs-leaf");
    assert.equal(weightExceeds.weight.state, "over");
  }
});

test("missing and invalid measurements preserve known exceedances and never become zero", () => {
  for (const entry of ["", "  ", null, undefined]) {
    const result = evaluateHardwareCase({ widthBasis: "leaf", widthMm: entry, weightKg: entry });
    assert.equal(result.status, "clarify");
    assert.equal(result.width.state, "missing");
    assert.equal(result.weight.state, "missing");
  }
  for (const entry of ["abc", "0", 0, -1, "1,15", "1e3", "1100 mm", "Infinity", NaN, Infinity, false, {}]) {
    const result = evaluateHardwareCase({ widthBasis: "leaf", widthMm: entry, weightKg: 70 });
    assert.equal(result.status, "clarify");
    assert.equal(result.width.state, "invalid");
  }
  assert.equal(evaluateHardwareCase({ ...scenario, widthMm: "" }).status, "hold");
  assert.equal(evaluateHardwareCase({ ...scenario, weightKg: "missing" }).status, "hold");
  assert.equal(evaluateHardwareCase().status, "clarify");
});

test("grouped or decimal values from UK source schedules retain units and precision", () => {
  const result = evaluateHardwareCase({ widthBasis: "leaf", widthMm: " 1,100.00 ", weightKg: ".5" });
  assert.equal(result.status, "within");
  assert.equal(result.width.state, "at");
  assert.equal(result.weight.value, 0.5);
});
