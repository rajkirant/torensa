import type React from "react";
import CloseIcon from "@mui/icons-material/Close";
import SearchIcon from "@mui/icons-material/Search";
import IconButton from "@mui/material/IconButton";
import InputAdornment from "@mui/material/InputAdornment";
import TextField from "@mui/material/TextField";

type SearchFieldProps = {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  /** Extra key handling, e.g. Enter to open the first result. Esc still clears the box. */
  onKeyDown?: (event: React.KeyboardEvent<HTMLDivElement>) => void;
  /** Label for the Enter key on phone keyboards, e.g. "go" when Enter opens a result. */
  enterKeyHint?: React.InputHTMLAttributes<HTMLInputElement>["enterKeyHint"];
};

/** Small search box with a clear button; Esc also clears it. */
export default function SearchField({
  value,
  onChange,
  placeholder,
  onKeyDown,
  enterKeyHint,
}: SearchFieldProps) {
  return (
    <TextField
      placeholder={placeholder}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === "Escape") onChange("");
        onKeyDown?.(event);
      }}
      size="small"
      fullWidth
      inputProps={{ "aria-label": placeholder, ...(enterKeyHint ? { enterKeyHint } : {}) }}
      InputProps={{
        startAdornment: (
          <InputAdornment position="start">
            <SearchIcon fontSize="small" />
          </InputAdornment>
        ),
        endAdornment: value ? (
          <InputAdornment position="end">
            <IconButton
              size="small"
              onClick={() => onChange("")}
              aria-label="Clear search"
            >
              <CloseIcon fontSize="small" />
            </IconButton>
          </InputAdornment>
        ) : null,
      }}
    />
  );
}
