import { useState } from "react";
import type { AnalyzeRequest, IntervalMiles, Place } from "../api/types";
import { defaultDeparture } from "../lib/datetime";
import { validateDeparture, validateLoad } from "../lib/validation";
import { PlaceField } from "./PlaceField";
import "./SearchForm.css";

const INTERVALS: IntervalMiles[] = [10, 25, 50];
const SAME_PLACE_DEGREES = 1e-4;

interface Props {
  onSubmit: (request: AnalyzeRequest) => void;
  busy: boolean;
  /** Delay before a place search starts. Tests set this to 0. */
  suggestDelayMs?: number;
}

function samePlace(a: Place | null, b: Place | null): boolean {
  return (
    a !== null &&
    b !== null &&
    Math.abs(a.lat - b.lat) < SAME_PLACE_DEGREES &&
    Math.abs(a.lng - b.lng) < SAME_PLACE_DEGREES
  );
}

export function SearchForm({ onSubmit, busy, suggestDelayMs = 300 }: Props) {
  const [origin, setOrigin] = useState<Place | null>(null);
  const [destination, setDestination] = useState<Place | null>(null);
  const [departure, setDeparture] = useState(() => defaultDeparture());
  const [load, setLoad] = useState("");
  const [interval, setInterval] = useState<IntervalMiles>(25);

  const [, setDepartureCheckedAt] = useState(0); // a state change re-renders so the error shows
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const loadResult = validateLoad(load);
  const departureResult = validateDeparture(departure, new Date());
  const duplicate = samePlace(origin, destination);

  const canSubmit =
    !busy &&
    origin !== null &&
    destination !== null &&
    !duplicate &&
    loadResult.value !== undefined &&
    departureResult.iso !== undefined;

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!canSubmit || !origin || !destination) return;
    // Re-check against the clock now: the form may have sat open since it last rendered.
    const freshDeparture = validateDeparture(departure, new Date());
    if (freshDeparture.iso === undefined) {
      setDepartureCheckedAt(Date.now());
      return;
    }
    onSubmit({
      origin,
      destination,
      departure: freshDeparture.iso,
      load_lbs: loadResult.value!,
      interval_miles: interval,
    });
  }

  return (
    <form className="search" onSubmit={handleSubmit} noValidate>
      <div className="search__trip">
        <PlaceField label="Origin" kind="origin" value={origin} onChange={setOrigin} delayMs={suggestDelayMs} />
        <PlaceField
          label="Destination"
          kind="destination"
          value={destination}
          onChange={setDestination}
          delayMs={suggestDelayMs}
          error={duplicate ? "Choose two different places." : undefined}
        />
      </div>

      <div className="search__row">
        <div className="field">
          <label className="field__label" htmlFor="departure">
            Departure
          </label>
          <input
            id="departure"
            className="field__input"
            type="datetime-local"
            value={departure}
            onChange={(event) => setDeparture(event.target.value)}
            aria-invalid={departureResult.error ? true : undefined}
            aria-describedby={departureResult.error ? "departure-error" : "departure-hint"}
          />
          {departureResult.error ? (
            <p className="field__error" id="departure-error">
              {departureResult.error}
            </p>
          ) : (
            <p className="field__hint" id="departure-hint">
              Your local time, {timeZone}
            </p>
          )}
        </div>

        <div className="field">
          <label className="field__label" htmlFor="load">
            Load weight (lb)
          </label>
          <input
            id="load"
            className="field__input figures"
            inputMode="numeric"
            placeholder="42,000"
            value={load}
            onChange={(event) => setLoad(event.target.value)}
            aria-invalid={load !== "" && loadResult.error ? true : undefined}
            aria-describedby={load !== "" && loadResult.error ? "load-error" : undefined}
          />
          {load !== "" && loadResult.error && (
            <p className="field__error" id="load-error">
              {loadResult.error}
            </p>
          )}
        </div>
      </div>

      <fieldset className="spacing">
        <legend className="field__label">Check the weather every</legend>
        <div className="spacing__options">
          {INTERVALS.map((miles) => (
            <label key={miles} className="spacing__option">
              <input
                type="radio"
                name="interval"
                value={miles}
                checked={interval === miles}
                onChange={() => setInterval(miles)}
              />
              <span className="figures">{miles} mi</span>
            </label>
          ))}
        </div>
      </fieldset>

      <button className="search__submit" type="submit" disabled={!canSubmit}>
        {busy ? "Analyzing routes" : "Find safest route"}
      </button>
    </form>
  );
}
