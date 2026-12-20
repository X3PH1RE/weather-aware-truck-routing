import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import { SearchForm } from "./SearchForm";
import * as client from "../api/client";
import type { Place } from "../api/types";

vi.mock("../api/client", async (importOriginal) => ({
  ...(await importOriginal<typeof client>()),
  suggest: vi.fn(),
}));

const suggestMock = vi.mocked(client.suggest);
const CHICAGO: Place = { label: "Chicago, IL", lat: 41.88, lng: -87.63 };
const DENVER: Place = { label: "Denver, CO", lat: 39.74, lng: -104.99 };

function mockSuggestions() {
  suggestMock.mockImplementation(async (q) => (q.toLowerCase().startsWith("chi") ? [CHICAGO] : [DENVER]));
}

async function choose(user: ReturnType<typeof userEvent.setup>, label: string, typed: string, option: string) {
  await user.type(screen.getByRole("combobox", { name: label }), typed);
  await user.click(await screen.findByRole("option", { name: option }));
}

function setup(props: Partial<React.ComponentProps<typeof SearchForm>> = {}) {
  const onSubmit = vi.fn();
  const user = userEvent.setup();
  render(<SearchForm onSubmit={onSubmit} busy={false} suggestDelayMs={0} {...props} />);
  return { onSubmit, user };
}

async function fillValidForm(user: ReturnType<typeof userEvent.setup>) {
  await choose(user, "Origin", "chi", "Chicago, IL");
  await choose(user, "Destination", "den", "Denver, CO");
  await user.type(screen.getByLabelText(/load weight/i), "42000");
}

beforeEach(() => {
  suggestMock.mockReset();
  mockSuggestions();
});

describe("SearchForm", () => {
  it("keeps submit disabled until both places are chosen and the load is valid", async () => {
    const { user } = setup();
    const submit = screen.getByRole("button", { name: /find safest route/i });
    expect(submit).toBeDisabled();

    await choose(user, "Origin", "chi", "Chicago, IL");
    expect(submit).toBeDisabled();
    await choose(user, "Destination", "den", "Denver, CO");
    expect(submit).toBeDisabled(); // no load yet

    await user.type(screen.getByLabelText(/load weight/i), "42000");
    expect(submit).toBeEnabled();
  });

  it("submits the request with places, a UTC departure, the load and the interval", async () => {
    const { user, onSubmit } = setup();
    await fillValidForm(user);

    await user.click(screen.getByRole("button", { name: /find safest route/i }));

    expect(onSubmit).toHaveBeenCalledTimes(1);
    const req = onSubmit.mock.calls[0]![0];
    expect(req.origin).toEqual(CHICAGO);
    expect(req.destination).toEqual(DENVER);
    expect(req.load_lbs).toBe(42000);
    expect(req.interval_miles).toBe(25);
    expect(req.departure).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(new Date(req.departure).getTime()).toBeGreaterThan(Date.now());
  });

  it("re-checks the departure when submitting, in case the form sat open past it", async () => {
    const { user, onSubmit } = setup();
    await fillValidForm(user);

    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 3 * 3_600_000);
    try {
      await user.click(screen.getByRole("button", { name: /find safest route/i }));
    } finally {
      vi.useRealTimers();
    }

    expect(onSubmit).not.toHaveBeenCalled();
    expect(await screen.findByText("Departure can't be in the past.")).toBeInTheDocument();
  });

  it.each(["0", "90000", "12.5"])("shows an inline error for a load of %s", async (value) => {
    const { user } = setup();
    await user.type(screen.getByLabelText(/load weight/i), value);

    expect(screen.getByText("Enter a load between 1 and 80,000 lb.")).toBeInTheDocument();
  });

  it("does not nag about an empty load before the driver has typed", () => {
    setup();
    expect(screen.queryByText(/enter a load/i)).not.toBeInTheDocument();
  });

  it("shows an error for a departure in the past and blocks submit", async () => {
    const { user } = setup();
    await fillValidForm(user);

    fireEvent.change(screen.getByLabelText(/departure/i), { target: { value: "2020-01-01T08:00" } });

    expect(screen.getByText("Departure can't be in the past.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /find safest route/i })).toBeDisabled();
  });

  it("offers 10, 25 and 50 mile checkpoint spacing with 25 selected", () => {
    setup();
    const radios = screen.getAllByRole("radio");
    expect(radios.map((r) => (r as HTMLInputElement).value)).toEqual(["10", "25", "50"]);
    expect(screen.getByRole("radio", { name: "25 mi" })).toBeChecked();
  });

  it("sends the chosen interval", async () => {
    const { user, onSubmit } = setup();
    await fillValidForm(user);
    await user.click(screen.getByRole("radio", { name: "50 mi" }));

    await user.click(screen.getByRole("button", { name: /find safest route/i }));

    expect(onSubmit.mock.calls[0]![0].interval_miles).toBe(50);
  });

  it("debounces suggestions so fast typing makes one request", async () => {
    setup({ suggestDelayMs: 80 });
    const user = userEvent.setup({ delay: null });

    await user.type(screen.getByRole("combobox", { name: "Origin" }), "Chicago");

    await screen.findByRole("option", { name: "Chicago, IL" });
    expect(suggestMock).toHaveBeenCalledTimes(1);
    expect(suggestMock.mock.calls[0]![0]).toBe("Chicago");
  });

  it("does not search for a single character", async () => {
    const { user } = setup();
    await user.type(screen.getByRole("combobox", { name: "Origin" }), "c");
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(suggestMock).not.toHaveBeenCalled();
  });

  it("explains an empty result", async () => {
    suggestMock.mockResolvedValue([]);
    const { user } = setup();

    await user.type(screen.getByRole("combobox", { name: "Origin" }), "zzzz");

    expect(await screen.findByText(/no matches/i)).toBeInTheDocument();
  });

  it("shows a retryable error when suggestions fail", async () => {
    suggestMock.mockRejectedValue(new client.ApiError(503, "busy"));
    const { user } = setup();

    await user.type(screen.getByRole("combobox", { name: "Origin" }), "chi");
    expect(await screen.findByText(/suggestions are unavailable/i)).toBeInTheDocument();

    suggestMock.mockResolvedValue([CHICAGO]);
    await user.click(screen.getByRole("button", { name: /retry/i }));
    expect(await screen.findByRole("option", { name: "Chicago, IL" })).toBeInTheDocument();
  });

  it("clears the chosen place when the text is edited", async () => {
    const { user } = setup();
    await fillValidForm(user);
    const submit = screen.getByRole("button", { name: /find safest route/i });
    expect(submit).toBeEnabled();

    await user.type(screen.getByRole("combobox", { name: "Origin" }), "x");

    expect(submit).toBeDisabled();
  });

  it("supports choosing a suggestion with the keyboard", async () => {
    const { user } = setup();
    const origin = screen.getByRole("combobox", { name: "Origin" });
    await user.type(origin, "chi");
    await screen.findByRole("option", { name: "Chicago, IL" });

    await user.keyboard("{ArrowDown}{Enter}");

    expect(origin).toHaveValue("Chicago, IL");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("closes suggestions with Escape", async () => {
    const { user } = setup();
    await user.type(screen.getByRole("combobox", { name: "Origin" }), "chi");
    await screen.findByRole("listbox");

    await user.keyboard("{Escape}");

    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("rejects the same place for origin and destination", async () => {
    suggestMock.mockResolvedValue([CHICAGO]);
    const { user } = setup();
    await choose(user, "Origin", "chi", "Chicago, IL");
    await choose(user, "Destination", "chi", "Chicago, IL");
    await user.type(screen.getByLabelText(/load weight/i), "42000");

    expect(screen.getByText("Choose two different places.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /find safest route/i })).toBeDisabled();
  });

  it("disables submit and says what is happening while busy", async () => {
    const { user } = setup({ busy: true });
    await fillValidForm(user);

    const submit = screen.getByRole("button", { name: /analyzing routes/i });
    expect(submit).toBeDisabled();
  });

  it("ignores a stale suggestion response", async () => {
    let resolveFirst: (places: Place[]) => void = () => {};
    suggestMock.mockImplementationOnce(() => new Promise<Place[]>((resolve) => (resolveFirst = resolve)));
    suggestMock.mockResolvedValue([DENVER]);
    const { user } = setup();
    const origin = screen.getByRole("combobox", { name: "Origin" });

    await user.type(origin, "chi");
    await user.clear(origin);
    await user.type(origin, "den");
    await screen.findByRole("option", { name: "Denver, CO" });
    resolveFirst([CHICAGO]);

    await waitFor(() => expect(screen.queryByRole("option", { name: "Chicago, IL" })).not.toBeInTheDocument());
  });
});
