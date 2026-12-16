import { describe, expect, it } from "vitest";
import { operatorSessionBadge, operatorSwitchMarkup, operatorUnlockMarkup } from "../src/operator-session-ui.js";

describe("operator session UI", () => {
  it("renders only active operators and retains the chosen profile after a retry", () => {
    const html = operatorUnlockMarkup({
      breweryName: "Test",
      operators: [{ id: "1", name: "Guntars", is_active: true }, { id: "2", name: "Inactive", is_active: false }],
      selectedOperatorId: "1",
      message: "PIN nav pareizs",
    });
    expect(html).toContain('value="1" selected');
    expect(html).not.toContain("Inactive");
    expect(html).toContain('autocomplete="one-time-code"');
    expect(html).toContain('role="alert"');
    expect(html).not.toContain("value=\"0000\"");
  });

  it("labels the current session and offers explicit switch and sign-out choices", () => {
    expect(operatorSessionBadge("Guntars")).toContain("Sesija aktīva");
    const dialog = operatorSwitchMarkup("Guntars");
    expect(dialog).toContain("Mainīt operatoru");
    expect(dialog).toContain("Iziet no kopīgā konta");
    expect(dialog).toContain("Atcelt");
  });
});
