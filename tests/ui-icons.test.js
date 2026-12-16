import { describe, expect, it } from "vitest";
import { ICON_COMPONENTS, renderIconSvg } from "../src/ui-icons.js";

describe("icons used by the application", () => {
  it("includes every icon used by login follow-up and operational views", () => {
    const applicationIcons = [
      "ArrowLeft", "ArrowRightLeft", "Bell", "BellRing", "CalendarCheck",
      "ChartNoAxesCombined", "CheckCheck", "ChevronRight", "Circle", "CircleCheck",
      "CircleCheckBig", "CloudCog", "CloudOff", "Download", "FileDown", "Files",
      "Gauge", "History", "Info", "KeyRound", "LayoutDashboard", "LayoutGrid",
      "List", "ListTodo", "PackageCheck", "Plus", "Save", "Settings", "ShieldCheck",
      "Sparkles", "ToggleRight", "Trash2", "TriangleAlert", "Undo2", "Upload",
      "UserPlus", "UserRound", "Waves", "X",
    ];

    for (const name of applicationIcons) {
      expect(ICON_COMPONENTS[name], `${name} must be a registered Lucide icon`).toBeTruthy();
    }
  });

  it("reports an unknown icon with a clear error instead of passing undefined to Lucide", () => {
    expect(() => renderIconSvg("NotARegisteredIcon")).toThrow("nav reģistrēta ikona");
  });
});
