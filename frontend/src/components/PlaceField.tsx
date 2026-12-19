import { useEffect, useId, useRef, useState } from "react";
import { suggest } from "../api/client";
import type { Place } from "../api/types";
import "./PlaceField.css";

const MIN_QUERY_LENGTH = 2;

type Status = "idle" | "loading" | "ready" | "error";

interface Props {
  label: string;
  kind: "origin" | "destination";
  value: Place | null;
  onChange: (place: Place | null) => void;
  delayMs: number;
  error?: string;
}

export function PlaceField({ label, kind, value, onChange, delayMs, error }: Props) {
  const id = useId();
  const listId = `${id}-list`;
  const errorId = `${id}-error`;
  const wrapperRef = useRef<HTMLDivElement>(null);

  const [text, setText] = useState("");
  const [options, setOptions] = useState<Place[]>([]);
  const [status, setStatus] = useState<Status>("idle");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const query = text.trim();
    if (value || query.length < MIN_QUERY_LENGTH) {
      setOptions([]);
      setStatus("idle");
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setStatus("loading");
      try {
        const places = await suggest(query, controller.signal);
        if (controller.signal.aborted) return;
        setOptions(places);
        setActive(-1);
        setStatus("ready");
      } catch {
        if (!controller.signal.aborted) setStatus("error");
      }
    }, delayMs);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [text, value, delayMs, attempt]);

  function choose(place: Place) {
    setText(place.label);
    setOpen(false);
    setActive(-1);
    onChange(place);
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      setOpen(false);
    } else if (event.key === "ArrowDown" && options.length > 0) {
      event.preventDefault();
      setOpen(true);
      setActive((index) => (index + 1) % options.length);
    } else if (event.key === "ArrowUp" && options.length > 0) {
      event.preventDefault();
      setActive((index) => (index <= 0 ? options.length - 1 : index - 1));
    } else if (event.key === "Enter" && open && active >= 0 && options[active]) {
      event.preventDefault();
      choose(options[active]);
    }
  }

  const showPanel = open && !value && text.trim().length >= MIN_QUERY_LENGTH && status !== "idle";

  return (
    <div
      className={`place place--${kind}`}
      ref={wrapperRef}
      onBlur={(event) => {
        if (!wrapperRef.current?.contains(event.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      <label className="field__label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        className="field__input"
        role="combobox"
        aria-expanded={showPanel && options.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={active >= 0 ? `${id}-option-${active}` : undefined}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        autoComplete="off"
        placeholder="City or address"
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          setOpen(true);
          if (value) onChange(null);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={handleKeyDown}
      />
      {error && (
        <p className="field__error" id={errorId}>
          {error}
        </p>
      )}
      {showPanel && (
        <div className="place__panel">
          {status === "loading" && <p className="place__note">Searching</p>}
          {status === "error" && (
            <p className="place__note">
              Suggestions are unavailable.{" "}
              <button type="button" className="link-button" onClick={() => setAttempt((n) => n + 1)}>
                Retry
              </button>
            </p>
          )}
          {status === "ready" && options.length === 0 && (
            <p className="place__note">No matches. Try a city name or a full address.</p>
          )}
          {status === "ready" && options.length > 0 && (
            <ul className="place__list" role="listbox" id={listId} aria-label={`${label} suggestions`}>
              {options.map((place, index) => (
                <li
                  key={`${place.lat},${place.lng},${place.label}`}
                  id={`${id}-option-${index}`}
                  role="option"
                  aria-selected={index === active}
                  className={index === active ? "place__option is-active" : "place__option"}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => choose(place)}
                >
                  {place.label}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
