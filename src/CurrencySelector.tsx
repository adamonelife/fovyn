import { useId, useMemo, useRef, useState } from "react";
import { Check, Search } from "lucide-react";
import {
  currencyCodes,
  currencyLabel,
  currencySearchText,
  isCurrencyCode,
  type CurrencyCode,
} from "./currencies";

export default function CurrencySelector({
  value,
  onChange,
  disabled = false,
  label = "Currency",
}: {
  value: string;
  onChange: (value: CurrencyCode) => void;
  disabled?: boolean;
  label?: string;
}) {
  const menuId = useId(), trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false),
    [query, setQuery] = useState("");
  const options = useMemo(() => {
    const term = query.trim().toLowerCase(),
      matches = currencyCodes.filter(
        (code) => !term || currencySearchText(code).includes(term),
      );
    return [
      value,
      ...matches.filter((code) => code !== value),
    ] as CurrencyCode[];
  }, [query, value]);
  const selected = isCurrencyCode(value)
    ? currencyLabel(value)
    : "Choose a currency";
  return (
    <div className="currency-selector" role="group" aria-label={label} onKeyDown={event=>{
      if(open&&event.key==='Escape'){event.preventDefault();event.stopPropagation();setOpen(false);trigger.current?.focus();}
    }}>
      <span>{label}</span>
      <button
        ref={trigger}
        type="button"
        className="currency-selector-trigger"
        disabled={disabled}
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-label={`${label}: ${selected}`}
        aria-controls={open ? menuId : undefined}
      >
        {selected}
      </button>
      {open && !disabled && (
        <div className="currency-selector-menu" id={menuId}>
          <label>
            <Search aria-hidden="true" />
            <input
              type="search"
              aria-label="Search currencies"
              autoFocus
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search name, code or country"
            />
          </label>
          <div role="group" aria-label="Currencies">
            {options.map((code) => (
              <button
                type="button"
                aria-pressed={code === value}
                onClick={() => {
                  onChange(code);
                  setOpen(false);
                  setQuery("");
                  trigger.current?.focus();
                }}
                key={code}
              >
                <span>{currencyLabel(code)}</span>
                {code === value && <Check />}
              </button>
            ))}
          </div>
        </div>
      )}
      {disabled && (
        <small>
          Currency cannot be changed after transactions have been recorded.
        </small>
      )}
    </div>
  );
}
