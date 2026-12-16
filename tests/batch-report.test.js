import { describe, expect, it, vi } from "vitest";
import { openBatchPdfReport } from "../src/batch-report.js";

describe("batch report printing", () => {
  it("uses A4 print rules with repeated table headers and keeps rows together", () => {
    let html = "";
    const reportWindow = { document: { write: (value) => { html = value; }, close: vi.fn(), title: "" } };
    vi.stubGlobal("window", { open: vi.fn(() => reportWindow) });
    openBatchPdfReport({
      batch: { id: "synthetic", batchNumber: "269900", fermenterNumber: 9, brewDate: "2026-12-10", volumeTons: 4, ogTarget: 1050, fgTarget: 1010, co2Target: 2.4, measurements: [], actions: [] },
      beer: { name: "Sintētisks tests" }, historicalBatches: [], operators: [],
    });
    expect(html).toContain("@page { size:A4");
    expect(html).toContain("<thead>");
    expect(html).toContain(".table thead{display:table-header-group}");
    expect(html).toContain(".table tr{break-inside:avoid;page-break-inside:avoid}");
    expect(html).toContain("Caur centrifūgu izgāja");
    expect(html).toContain("FG mērķis");
    expect(html).not.toContain("Prognozēts FG");
    expect(html).not.toContain("varētu tikt sasniegts");
    expect(html).not.toContain("Kopējā iznākuma starpība");
    vi.unstubAllGlobals();
  });
});
