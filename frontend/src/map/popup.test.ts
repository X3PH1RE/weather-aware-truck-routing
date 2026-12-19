import { makeCheckpoint } from "../test/fixtures";
import { buildCheckpointPopup } from "./popup";

describe("buildCheckpointPopup", () => {
  it("shows level, mile, conditions and the rule that applied", () => {
    const checkpoint = { ...makeCheckpoint(2, 50, 2), wind_mph: 40, gust_mph: 52, rain_in_hr: 0.3, snow_in_hr: 0 };

    const popup = buildCheckpointPopup(checkpoint, "A");

    expect(popup.textContent).toContain("High");
    expect(popup.textContent).toContain("Route A, mile 50");
    expect(popup.textContent).toContain("40 mph");
    expect(popup.textContent).toContain("gusts 52");
    expect(popup.textContent).toContain("0.30 in/hr");
    expect(popup.textContent).toContain("Wind 40 mph: High");
  });

  it("says plainly when weather is unavailable", () => {
    const popup = buildCheckpointPopup(makeCheckpoint(1, 25, null), "B");

    expect(popup.textContent).toContain("Unknown");
    expect(popup.textContent).toContain("Weather is not available for this time.");
    expect(popup.textContent).not.toContain("mph");
  });

  it("never interprets text as HTML", () => {
    const checkpoint = { ...makeCheckpoint(1, 25, 3), reasons: ["<img src=x onerror=alert(1)>"] };

    const popup = buildCheckpointPopup(checkpoint, "A");

    expect(popup.querySelector("img")).toBeNull();
    expect(popup.textContent).toContain("<img src=x onerror=alert(1)>");
  });
});
