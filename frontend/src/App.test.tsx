import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import * as client from "./api/client";
import type { Place } from "./api/types";
import { App } from "./App";
import { makeResponse } from "./test/fixtures";

vi.mock("./components/MapView", () => ({ MapView: () => <div data-testid="map" /> }));
vi.mock("./api/client", async (importOriginal) => ({
  ...(await importOriginal<typeof client>()),
  suggest: vi.fn(),
  analyze: vi.fn(),
}));

const suggestMock = vi.mocked(client.suggest);
const analyzeMock = vi.mocked(client.analyze);
const CHICAGO: Place = { label: "Chicago, IL", lat: 41.88, lng: -87.63 };
const DENVER: Place = { label: "Denver, CO", lat: 39.74, lng: -104.99 };

async function submitTrip() {
  const user = userEvent.setup();
  for (const [name, typed, option] of [
    ["Origin", "chi", "Chicago, IL"],
    ["Destination", "den", "Denver, CO"],
  ] as const) {
    await user.type(screen.getByRole("combobox", { name }), typed);
    await user.click(await screen.findByRole("option", { name: option }));
  }
  await user.type(screen.getByLabelText(/load weight/i), "42000");
  await user.click(screen.getByRole("button", { name: /find safest route/i }));
  return user;
}

beforeEach(() => {
  suggestMock.mockReset();
  analyzeMock.mockReset();
  suggestMock.mockImplementation(async (q) => (q.startsWith("chi") ? [CHICAGO] : [DENVER]));
});

describe("App", () => {
  it("invites the driver to enter a trip before anything is analyzed", () => {
    render(<App />);

    expect(screen.getByText(/enter a trip to compare three routes/i)).toBeInTheDocument();
  });

  it("shows progress while analyzing, then the three routes", async () => {
    let finish: (value: client_Response) => void = () => {};
    type client_Response = Awaited<ReturnType<typeof client.analyze>>;
    analyzeMock.mockImplementation(() => new Promise((resolve) => (finish = resolve)));
    render(<App />);

    await submitTrip();
    expect(await screen.findByRole("status")).toHaveTextContent(/analyzing routes/i);

    finish(makeResponse());
    expect(await screen.findAllByRole("button", { name: /^Route [ABC]/ })).toHaveLength(3);
    expect(screen.getByText("Recommended")).toBeInTheDocument();
  });

  it("selects the recommended route first and lets the driver pick another", async () => {
    analyzeMock.mockResolvedValue(makeResponse());
    render(<App />);
    const user = await submitTrip();

    const routeB = await screen.findByRole("button", { name: /Route B/ });
    expect(routeB).toHaveAttribute("aria-pressed", "true");

    await user.click(screen.getByRole("button", { name: /Route A/ }));
    expect(screen.getByRole("button", { name: /Route A/ })).toHaveAttribute("aria-pressed", "true");
  });

  it("explains a failure and retries the same trip", async () => {
    analyzeMock.mockRejectedValueOnce(new client.ApiError(422, "No truck route was found between those places."));
    analyzeMock.mockResolvedValueOnce(makeResponse());
    render(<App />);

    const user = await submitTrip();
    expect(await screen.findByRole("alert")).toHaveTextContent("No truck route was found between those places.");

    await user.click(screen.getByRole("button", { name: /try again/i }));

    expect(await screen.findAllByRole("button", { name: /^Route [ABC]/ })).toHaveLength(3);
    expect(analyzeMock).toHaveBeenCalledTimes(2);
    expect(analyzeMock.mock.calls[1]![0]).toEqual(analyzeMock.mock.calls[0]![0]);
  });

  it("shows warnings from the API", async () => {
    analyzeMock.mockResolvedValue({ ...makeResponse(), warnings: ["Only 2 distinct routes were found for this trip."] });
    render(<App />);

    await submitTrip();

    expect(await screen.findByText("Only 2 distinct routes were found for this trip.")).toBeInTheDocument();
  });

  it("keeps the form editable after an error", async () => {
    analyzeMock.mockRejectedValue(new client.ApiError(502, "A routing or weather service is unavailable. Please try again."));
    render(<App />);

    await submitTrip();
    await screen.findByRole("alert");

    expect(screen.getByRole("combobox", { name: "Origin" })).toBeEnabled();
    expect(screen.getByRole("button", { name: /find safest route/i })).toBeEnabled();
  });

  it("credits the data providers", () => {
    render(<App />);

    expect(screen.getByText(/open-meteo/i)).toBeInTheDocument();
    expect(screen.getByText(/met norway/i)).toBeInTheDocument();
    expect(screen.getByText(/tomtom/i)).toBeInTheDocument();
    expect(screen.getByText(/openstreetmap/i)).toBeInTheDocument();
  });

  it("pauses the forecast when the heatmap is hidden", async () => {
    analyzeMock.mockResolvedValue(makeResponse());
    render(<App />);
    const user = await submitTrip();

    await user.click(await screen.findByRole("button", { name: "Play" }));
    expect(screen.getByRole("button", { name: "Pause" })).toBeInTheDocument();

    await user.click(screen.getByRole("checkbox", { name: /weather heatmap/i }));

    expect(screen.getByRole("button", { name: "Play" })).toBeInTheDocument();
  });

  it("shows the saved storm demo, labelled as simulated, without calling the API", async () => {
    window.history.pushState({}, "", "/?demo=storm");
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => makeResponse() }) as Response));
    render(<App />);

    expect(await screen.findAllByRole("button", { name: /^Route [ABC]/ })).toHaveLength(3);
    expect(screen.getByRole("note")).toHaveTextContent(/not live weather/i);
    expect(analyzeMock).not.toHaveBeenCalled();

    vi.unstubAllGlobals();
    window.history.pushState({}, "", "/");
  });
});
