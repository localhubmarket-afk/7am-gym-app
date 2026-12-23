---
trigger: glob
globs: "*.js, *.jsx, *.html"
---
# Behavioral UX Principles
- Always hide long lists of tasks behind micro-start screens.
- Do not use text inputs for workout logging. Always use large + and - buttons.
- Only show session recovery banners if a saved workout exists in the local database.
- Always let the user manually override suggested numbers.

# Mobile Layout Guardrails (360px–390px)
- Never place multi-button action bars in the same horizontal flex row as title or metadata text on mobile (`< 640px`).
- Never apply `break-all` or `overflow-wrap: anywhere` to exercise titles or metadata labels; use standard word wrapping (`whitespace-normal break-normal`).
- Always stack card sections vertically (`flex-col`) on mobile so text blocks retain full card width (`>= 200px`).
- Always verify mobile rendering at `360px` width after any CSS or card layout change to confirm zero horizontal overflow, zero overlapping controls, and readable full-width headings.
