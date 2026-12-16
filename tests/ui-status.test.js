import { describe, expect, it } from "vitest";
import { anomalySummary, batchStageLabel, workItemState } from "../src/ui-status.js";

describe("UI statusa kopsavilkumi", () => {
  it("atšķir fermentācijas, Dry Hop un dzesēšanas fāzi", () => {
    expect(batchStageLabel({ status: "active" })).toBe("Fermentācija");
    expect(batchStageLabel({ status: "dry_hop" })).toBe("Dry Hop");
    expect(batchStageLabel({ status: "cooling" })).toBe("Dzesēšana");
    expect(batchStageLabel({ status: "legacy" })).toBe("Statuss nav zināms");
  });

  it("nodala darba pieņemšanas statusu no termiņa steidzamības", () => {
    expect(workItemState({ status: "accepted" }, "Guntars")).toEqual({ label: "Pieņemts · Guntars", tone: "accepted" });
    expect(workItemState({ status: "postponed" })).toEqual({ label: "Atlikts · gaida izpildi", tone: "postponed" });
    expect(workItemState({ status: "todo" })).toEqual({ label: "Jāpieņem", tone: "todo" });
  });

  it("anomālijas kopsavilkumā saglabā nopietnības līmeni un nerada brīdinājumu tukšiem datiem", () => {
    expect(anomalySummary({ warningCodes: [], warningDetails: [] })).toBeNull();
    expect(anomalySummary({ warningCodes: ["pressure_high"], warningDetails: [{ severity: "warning" }] }))
      .toEqual({ count: 1, label: "Brīdinājums", tone: "warning" });
    expect(anomalySummary({ warningCodes: ["gravity_increase"], warningDetails: [{ severity: "critical" }] }))
      .toEqual({ count: 1, label: "Kritiska novirze", tone: "critical" });
    expect(anomalySummary({ warningCodes: ["legacy_warning"] }).label).toBe("Brīdinājums");
  });
});
