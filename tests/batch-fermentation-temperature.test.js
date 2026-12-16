import { describe, expect, it } from "vitest";
import { readFile } from "node:fs/promises";

const migrationUrl = new URL("../supabase/migrations/202612170021_batch_fermentation_temperature.sql", import.meta.url);

describe("planned fermentation temperature", () => {
  it("keeps the planned setpoint distinct from measured temperatures", async () => {
    const [main, sync, migration] = await Promise.all([
      readFile(new URL("../src/main.js", import.meta.url), "utf8"),
      readFile(new URL("../src/sync.js", import.meta.url), "utf8"),
      readFile(migrationUrl, "utf8"),
    ]);

    expect(main).toContain('name="fermentationTemperature" type="number" min="-5" max="50"');
    expect(main).toContain('const fermentationTemperature = data.fermentationTemperature === "" ? null : validateTemperature(data.fermentationTemperature);');
    expect(main).toContain("brewDate: data.brewDate, fermentationTemperature, status:");
    expect(main).toContain("Rūgšanas temp. (plānots)");
    expect(sync).toContain("fermentationTemperature: batch.fermentation_temperature_c == null ? null");
    expect(sync).toContain("fermentation_temperature_c: batch.fermentationTemperature ?? null");
    expect(sync).toContain('"sync_operator_event_v6"');
    expect(migration).toContain("add column if not exists fermentation_temperature_c numeric(4,1)");
    expect(migration).toContain("public.sync_operator_event_v5(");
    expect(migration).toContain("nullif(row->>'fermentation_temperature_c','')::numeric");
    expect(migration).toContain("check (fermentation_temperature_c is null or fermentation_temperature_c between -5 and 50)");
  });
});
