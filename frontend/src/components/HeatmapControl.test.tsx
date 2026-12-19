import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import { makeResponse } from "../test/fixtures";
import { HeatmapControl } from "./HeatmapControl";

function setup(overrides: Partial<React.ComponentProps<typeof HeatmapControl>> = {}) {
  const props = {
    heatmap: makeResponse().heatmap,
    hour: 0,
    playing: false,
    visible: true,
    onHourChange: vi.fn(),
    onTogglePlay: vi.fn(),
    onToggleVisible: vi.fn(),
    ...overrides,
  };
  render(<HeatmapControl {...props} />);
  return props;
}

describe("HeatmapControl", () => {
  it("has a slider from hour 0 to 48", () => {
    setup({ hour: 7 });

    const slider = screen.getByRole("slider", { name: /forecast hour/i });
    expect(slider).toHaveAttribute("min", "0");
    expect(slider).toHaveAttribute("max", "48");
    expect(slider).toHaveValue("7");
  });

  it("labels the chosen hour with its clock time and offset", () => {
    setup({ hour: 5 });

    expect(screen.getByText(/\(\+5 h\)/)).toBeInTheDocument();
  });

  it("calls back with a number when the slider moves", () => {
    const props = setup();

    fireEvent.change(screen.getByRole("slider"), { target: { value: "12" } });

    expect(props.onHourChange).toHaveBeenCalledWith(12);
  });

  it("offers play, and pause while playing", async () => {
    const props = setup();
    await userEvent.click(screen.getByRole("button", { name: "Play" }));
    expect(props.onTogglePlay).toHaveBeenCalledTimes(1);
  });

  it("shows Pause while playing", () => {
    setup({ playing: true });
    expect(screen.getByRole("button", { name: "Pause" })).toBeInTheDocument();
  });

  it("toggles the heatmap layer", async () => {
    const props = setup();

    await userEvent.click(screen.getByRole("checkbox", { name: /weather heatmap/i }));

    expect(props.onToggleVisible).toHaveBeenCalledTimes(1);
  });

  it("states the worst conditions at the chosen hour for people who cannot see the map", () => {
    setup({ hour: 30 }); // fixture: first point is Severe from hour 24

    expect(screen.getByText("Worst on the corridor: Severe")).toBeInTheDocument();
  });

  it("says so when conditions are calm", () => {
    setup({ hour: 2 });

    expect(screen.getByText("Worst on the corridor: Moderate")).toBeInTheDocument();
  });
});
