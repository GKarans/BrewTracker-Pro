import { describe, expect, it } from "vitest";
import { parseDecimalInput, normalizeDecimalInput } from "../src/numeric-input.js";
import { validateCo2, validateGravity, validatePh, validatePressure, validateTemperature } from "../src/domain.js";
import { normalizeReading } from "../src/measurement-group.js";

describe("mērījumu decimālo skaitļu ievade", () => {
  it("komatu un punktu interpretē vienādi visos mērījumu laukos", () => {
    expect(validateGravity("1,015")).toBe(1015);
    expect(validateGravity("1.015")).toBe(1015);
    expect(validatePh("4,25")).toBe(4.25);
    expect(validatePh("4.25")).toBe(4.25);
    expect(validateTemperature("17,5")).toBe(17.5);
    expect(validateTemperature("17.5")).toBe(17.5);
    expect(validatePressure("0,85")).toBe(0.85);
    expect(validatePressure("0.85")).toBe(0.85);
    expect(validateCo2("2,4")).toBe(2.4);
    expect(validateCo2("2.4")).toBe(2.4);
  });

  it("tukšus neobligātos laukus atstāj tukšus, nevis pārvērš par nulles mērījumu", () => {
    expect(normalizeDecimalInput("  ")).toBe("");
    expect(parseDecimalInput("", false)).toBeNull();
    expect(validatePressure("", false)).toBeNull();
    expect(validateCo2("", false)).toBeNull();
    const data = normalizeReading({ gravity: "1015", ph: "4,2", temperature: "17.1", pressure: "", co2Vol: "" });
    expect(data).toMatchObject({ ph: "4.2", temperature: "17.1", pressure: "", co2Vol: "" });
  });

  it("noraida jauktu vai vairāku decimālatdalītāju ievadi", () => {
    expect(() => validatePh("4,2.5")).toThrow(/decimālo komatu vai punktu/);
    expect(() => validatePressure("0,8,5")).toThrow(/decimālo komatu vai punktu/);
    expect(() => parseDecimalInput("1 234,5")).toThrow(/decimālo komatu vai punktu/);
  });
});
