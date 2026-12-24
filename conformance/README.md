# Conformance fixtures

`cases.json` describes behaviour that every Skipper port must share. Each port keeps a copy in
`conformance/cases.json`, runs it in its test suite, and its CI fails when the copy differs from this one.

- `normalize`: test ID → the form used for matching.
- `dates`: a `disabledUntil` cell → the instant the test is enabled again (`null`: enabled).
- `merge`: primary and reference sheets (rows of `testId`, `disabledUntil`) → entries by normalized ID.
- `fallback`: what `initialize` does with each cache state and API outcome. The test row is disabled
  far in the future; `enabled` is the decision for it. `expired` is a cache older than `SKIPPER_CACHE_TTL`.
- `sync`: rows of the primary and reference sheets plus discovered IDs → 0-based sheet rows deleted
  (in request order, header is row 0) and IDs appended.

To change a case, change it here first, then copy the file to the ports.
