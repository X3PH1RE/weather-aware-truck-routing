import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import { makeResponse } from "../test/fixtures";
import { RouteCards } from "./RouteCards";

function setup(selectedId = "route-2") {
  const { routes, recommended_route_id, recommendation_reason } = makeResponse();
  const onSelect = vi.fn();
  render(
    <RouteCards
      routes={routes}
      recommendedId={recommended_route_id}
      reason={recommendation_reason}
      selectedId={selectedId}
      onSelect={onSelect}
    />,
  );
  return { onSelect };
}

const row = (name: RegExp) => screen.getByRole("button", { name });

describe("RouteCards", () => {
  it("shows one row per route with duration and distance", () => {
    setup();

    expect(within(row(/Route A/)).getByText("10 h")).toBeInTheDocument();
    expect(within(row(/Route B/)).getByText("10 h 50 min")).toBeInTheDocument();
    expect(within(row(/Route C/)).getByText("11 h 57 min")).toBeInTheDocument();
    expect(within(row(/Route A/)).getByText("100 mi")).toBeInTheDocument();
  });

  it("marks only the recommended route and explains why", () => {
    setup();

    expect(screen.getAllByText("Recommended")).toHaveLength(1);
    expect(within(row(/Route B/)).getByText("Recommended")).toBeInTheDocument();
    expect(within(row(/Route B/)).getByText("Fewer Severe miles (0.0 vs 50.0)")).toBeInTheDocument();
  });

  it("summarises the risky miles in words", () => {
    setup();

    expect(within(row(/Route A/)).getByText("Severe 50 mi")).toBeInTheDocument();
    expect(within(row(/Route B/)).getByText("No High, Severe or No Travel stretches")).toBeInTheDocument();
    expect(within(row(/Route C/)).getByText("High 25 mi")).toBeInTheDocument();
  });

  it("says how much of a route has no weather data", () => {
    setup();

    expect(within(row(/Route C/)).getByText("Weather unknown for 25 mi")).toBeInTheDocument();
    expect(within(row(/Route A/)).queryByText(/weather unknown/i)).not.toBeInTheDocument();
  });

  it("draws a risk ribbon whose description matches the summary", () => {
    setup();

    const ribbon = within(row(/Route A/)).getByRole("img");
    expect(ribbon).toHaveAccessibleName(/severe 50 mi/i);
  });

  it("shows which route is selected", () => {
    setup("route-3");

    expect(row(/Route C/)).toHaveAttribute("aria-pressed", "true");
    expect(row(/Route A/)).toHaveAttribute("aria-pressed", "false");
  });

  it("selects a route when its row is clicked", async () => {
    const { onSelect } = setup();

    await userEvent.click(row(/Route C/));

    expect(onSelect).toHaveBeenCalledWith("route-3");
  });

  it("shows the arrival time", () => {
    setup();
    expect(within(row(/Route A/)).getByText(/^Arrives /)).toBeInTheDocument();
  });
});
