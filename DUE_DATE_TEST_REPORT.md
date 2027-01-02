# Due-Date Test Report

> Sections 1–6 are the **pre-fix baseline**. Section 7 records an intermediate implementation that was later superseded. Section 8 documents current behavior and verification.

## 1. Baseline test results before the fix

### Environment and method

- Node.js: `v22.13.0`
- Mongoose: `9.13.6`
- Host timezone reported by Node: `Asia/Calcutta` (`process.env.TZ` unset)
- Clock for API tests: frozen at `2026-12-28T06:30:00.000Z`, which is noon on December 28 in `Asia/Kolkata`.
- Command: `node --test test/due-date.test.js`
- No development database was connected to. Create and update used the actual Express routes and authentication middleware, but the model write methods were stubbed. The stubs validated in-memory Mongoose documents; they did not save them.
- Casting-only checks constructed documents and called `validate()`; they did not save or connect to MongoDB.

The project had no existing test files, and `npm test` is a placeholder that exits with “no test specified”. Node.js 22's built-in `node:test` runner was used without installing dependencies. The new suite is [test/due-date.test.js](./test/due-date.test.js).

**Baseline run summary:** 61 TAP tests, 42 passed and 19 failed. The 19 include 15 failed case assertions and the four parent test groups containing those failures. These were the findings that prompted the fix.

### Pre-fix implementation inspected

- Create computes an IST-formatted “today” string and compares it lexically with the unvalidated input, then passes that raw input to Mongoose: [task.controller.js](./src/controller/task.controller.js), create date check around lines 35–50.
- Update performs the same lexical comparison only when `dueDate` is present, then assigns the raw value: [task.controller.js](./src/controller/task.controller.js), update date check around lines 153–164.
- The schema declares `dueDate` as a required Mongoose `Date`: [task.model.js](./src/models/task.model.js), lines 31–34.

### How to read the tables

For successful API responses, the table records the actual HTTP status, response message, and serialized `task.dueDate`. Other task fields were included in the response. For errors, the response message is recorded. “Pass” means the observed outcome matched the requested HTTP acceptance/rejection rule; notes distinguish explicit controller validation from an incidental rejection by lexical comparison or Mongoose casting.

## 2. Mongoose casting behavior

Each input below was assigned to `dueDate` on a valid task document and checked with `validate()`. “Cast” means Mongoose produced a `Date` and no `dueDate` validation error. “CastError” and “ValidatorError” are distinct outcomes.

| Test case | Input | Mongoose result | Actual result/error | Test |
|---|---|---|---|---|
| Valid date | `"2028-12-20"` | Cast | `2028-12-20T00:00:00.000Z` | Pass |
| Slash format | `"2028/12/20"` | Cast | `2028-12-19T18:30:00.000Z` on this host | Pass |
| Invalid string | `"hello"` | CastError | `Cast to date failed ... value "hello" ... path "dueDate"` | Pass |
| Impossible date | `"2026-02-30"` | Cast | Normalized to `2026-03-02T00:00:00.000Z` | Pass |
| Non-leap year | `"2027-02-29"` | Cast | Normalized to `2027-03-01T00:00:00.000Z` | Pass |
| Invalid month | `"2027-13-01"` | CastError | `Cast to date failed ... value "2027-13-01" ... path "dueDate"` | Pass |
| Date with time | `"2028-12-20T00:00:00Z"` | Cast | `2028-12-20T00:00:00.000Z` | Pass |
| Null | `null` | ValidatorError, not CastError | `Due date is required` | Pass |
| Number | `1860883200000` | Cast | `2028-12-20T00:00:00.000Z` | Pass |
| Boolean | `true` | CastError | `Cast to date failed ... value "true" ... path "dueDate"` | Pass |
| Array | `["2028-12-20"]` | Cast | `2028-12-20T00:00:00.000Z` | Pass |
| Object | `{"date":"2028-12-20"}` | CastError | `Cast to date failed ... type Object ... path "dueDate"` | Pass |

These are casting observations, not proof of API validation. In particular, Mongoose normalizes invalid calendar dates, casts non-string values in some cases, and interprets accepted formats according to its casting behavior.

## 3. Pre-fix Create API results

Clock frozen at December 28, 2026 in IST.

### Valid dates and past dates

| Test case | Input | Actual response | Result | Explanation |
|---|---|---|---|---|
| Today's IST date | `"2026-12-28"` | HTTP 201; `task created successfully`; dueDate `2026-12-28T00:00:00.000Z` | Pass for acceptance; storage check fails | Accepted, but stored instant is UTC midnight, not IST midnight. |
| Tomorrow | `"2026-12-29"` | HTTP 201; `task created successfully`; dueDate `2026-12-29T00:00:00.000Z` | Pass | Correctly accepted as future. |
| Future date | `"2027-06-15"` | HTTP 201; `task created successfully`; dueDate `2027-06-15T00:00:00.000Z` | Pass | Correctly accepted as future. |
| Valid leap-year date | `"2028-02-29"` | HTTP 201; `task created successfully`; dueDate `2028-02-29T00:00:00.000Z` | Pass | Valid leap day accepted. |
| Yesterday | `"2026-12-27"` | HTTP 400; `{"message":"dueDate should be today's date or future date"}` | Pass | Rejected by the lexical comparison. |
| Previous month | `"2026-11-28"` | HTTP 400; same due-date message | Pass | Rejected as earlier than today's string. |
| Previous year | `"2025-12-28"` | HTTP 400; same due-date message | Pass | Rejected as earlier than today's string. |

### Invalid formats

| Test case | Input | Actual response | Result | Explanation |
|---|---|---|---|---|
| Slash format | `"2028/12/20"` | HTTP 201; `task created successfully`; dueDate `2028-12-19T18:30:00.000Z` | **Fail** | The controller accepts it; Mongoose casts it using host-local date parsing. |
| Day-month-year | `"28-12-2028"` | HTTP 400; message contains `Cast to date failed ... "28-12-2028"` | Pass, incidental | Rejected by Mongoose casting, not a strict controller format check. |
| Compact format | `"20281220"` | HTTP 201; `task created successfully`; dueDate `1970-01-01T05:38:01.220Z` | **Fail** | Mongoose interprets the numeric-like string as a timestamp; controller accepts it. |
| Unpadded month | `"2028-2-20"` | HTTP 201; `task created successfully`; dueDate `2028-02-19T18:30:00.000Z` | **Fail** | Non-canonical format passes the comparison and is cast by Mongoose. |
| Leading/trailing spaces | `" 2028-12-20 "` | HTTP 400; `dueDate should be today's date or future date` | Pass, incidental | The leading space makes the lexical comparison classify it as past; there is no explicit format check. |
| Date with time | `"2028-12-20T00:00:00Z"` | HTTP 201; `task created successfully`; dueDate `2028-12-20T00:00:00.000Z` | **Fail** | Time-bearing input is accepted and cast. |

### Impossible dates

| Test case | Input | Actual response | Result | Explanation |
|---|---|---|---|---|
| February 30, past | `"2026-02-30"` | HTTP 400; due-date message | Pass, not proof of calendar validation | Rejected as lexically past. Mongoose separately casts this value to March 2, 2026. |
| Non-leap February 29 | `"2027-02-29"` | HTTP 201; `task created successfully`; dueDate `2027-03-01T00:00:00.000Z` | **Fail** | Accepted and normalized by Mongoose. |
| April 31, past | `"2026-04-31"` | HTTP 400; due-date message | Pass, not proof of calendar validation | Rejected as lexically past, before calendar validity is checked. |
| Month 13 | `"2027-13-01"` | HTTP 400; message contains Mongoose `Cast to date failed` | Pass, incidental | Rejected by Mongoose casting rather than explicit API validation. |
| Month 00 | `"2027-00-10"` | HTTP 400; message contains Mongoose `Cast to date failed` | Pass, incidental | Rejected by Mongoose casting. |
| Day 00 | `"2027-01-00"` | HTTP 400; message contains Mongoose `Cast to date failed` | Pass, incidental | Rejected by Mongoose casting. |
| Day 32 | `"2027-01-32"` | HTTP 400; message contains Mongoose `Cast to date failed` | Pass, incidental | Rejected by Mongoose casting. |
| Century non-leap day | `"2100-02-29"` | HTTP 201; `task created successfully`; dueDate `2100-03-01T00:00:00.000Z` | **Fail** | Accepted and normalized by Mongoose. |

### Incorrect types and missing value

| Test case | Input | Actual response | Result | Explanation |
|---|---|---|---|---|
| Null | `null` | HTTP 400; `{"message":"All fields are required"}` | Pass | Rejected by the controller's required-fields check. |
| Number | `1860883200000` | HTTP 201; `task created successfully`; dueDate `2028-12-20T00:00:00.000Z` | **Fail** | The numeric value passes the comparison and Mongoose casts it to a Date. |
| Boolean | `true` | HTTP 400; message contains Mongoose `Cast to date failed ... "true"` | Pass, incidental | Rejected by Mongoose casting. |
| Empty string | `""` | HTTP 400; `{"message":"All fields are required"}` | Pass | Rejected by the required-fields check. |
| Empty array | `[]` | HTTP 400; due-date message | Pass, incidental | JavaScript comparison coerces the array to an empty string, which compares as earlier than today's date. |
| Empty object | `{}` | HTTP 400; message contains Mongoose `Cast to date failed ... type Object` | Pass, incidental | Rejected by Mongoose casting. |
| Missing dueDate | Omitted | HTTP 400; `{"message":"All fields are required"}` | Pass | Required on Create. |

## 4. Pre-fix Update API results

| Test case | Input | Actual response | Result | Explanation |
|---|---|---|---|---|
| Title only, dueDate omitted | `{"title":"Renamed task"}` | HTTP 200; `task updated successfully`; existing dueDate remains `2028-12-20T00:00:00.000Z` | Pass | PATCH allows the date to be omitted when another valid field is changed. |
| Status only, dueDate omitted | `{"status":"completed"}` | HTTP 200; `task updated successfully`; existing dueDate remains `2028-12-20T00:00:00.000Z` | Pass | PATCH allows the date to be omitted when another valid field is changed. |
| Due date today | `{"dueDate":"2026-12-28"}` | HTTP 200; `task updated successfully`; dueDate `2026-12-28T00:00:00.000Z` | Pass for acceptance; storage check fails | Accepted, but not stored at midnight IST. |
| Due date future | `{"dueDate":"2027-01-01"}` | HTTP 200; `task updated successfully`; dueDate `2027-01-01T00:00:00.000Z` | Pass | Correctly accepted as future. |
| Due date past | `{"dueDate":"2026-12-27"}` | HTTP 400; due-date message | Pass | Rejected by lexical comparison. |
| Slash format | `{"dueDate":"2028/12/20"}` | HTTP 200; `task updated successfully`; dueDate `2028-12-19T18:30:00.000Z` | **Fail** | Invalid format passes controller comparison and is cast on assignment. |
| Impossible date | `{"dueDate":"2027-02-29"}` | HTTP 200; `task updated successfully`; dueDate `2027-03-01T00:00:00.000Z` | **Fail** | Mongoose normalizes and accepts the impossible date. |
| Null dueDate | `{"dueDate":null}` | HTTP 500; `{"message":"tasks validation failed: dueDate: Due date is required"}` | **Fail** | Null is assigned; schema validation fails at save and the controller reports 500 instead of 400. |

## 5. Pre-fix IST and MongoDB storage results

With the clock frozen at `2026-12-28T06:30:00.000Z`:

| Check | Input/condition | Actual result | Expected | Result |
|---|---|---|---|---|
| Today's IST date | Frozen instant above | `2026-12-28` | `2026-12-28` | Pass |
| Previous IST date | Create `2026-12-27` | HTTP 400; due-date message | Reject | Pass |
| Today | Create `2026-12-28` | HTTP 201; stored/serialized value `2026-12-28T00:00:00.000Z` | `2026-12-27T18:30:00.000Z` | **Fail** |
| Tomorrow | Create `2026-12-29` | HTTP 201 | Accept | Pass |
| Today on update | PATCH `{"dueDate":"2026-12-28"}` | HTTP 200; stored/serialized value `2026-12-28T00:00:00.000Z` | `2026-12-27T18:30:00.000Z` | **Fail** |
| Create/update consistency | Same canonical date on both paths | Both produce UTC midnight for the date | Both should represent IST midnight | Same behavior, but both are wrong for the required storage semantics |

The date-only ISO string is cast by Mongoose to UTC midnight. A MongoDB `Date` is an instant; to represent midnight IST on December 28, the stored UTC instant must be `2026-12-27T18:30:00.000Z`. The current controller passes the date string through without that conversion.

### Operating-system timezone check

The same canonical Create request (`2026-12-28`) was run under process timezones `UTC`, `America/Los_Angeles`, and `Asia/Kolkata`. All returned HTTP 201 and `2026-12-28T00:00:00.000Z`. Thus the lexical comparison for canonical date strings used an explicit IST display timezone and did not vary in these tests, but storage is UTC midnight rather than IST midnight.

Mongoose casting of the non-canonical slash value varied by process timezone:

| Process timezone | Input | Mongoose cast result |
|---|---|---|
| UTC | `"2028/12/20"` | `2028-12-20T00:00:00.000Z` |
| America/Los_Angeles | `"2028/12/20"` | `2028-12-20T08:00:00.000Z` |
| Asia/Kolkata | `"2028/12/20"` | `2028-12-19T18:30:00.000Z` |

Because the API currently accepts this format, its persisted instant can depend on the backend's timezone for such inputs.

## 6. Failed baseline test cases

The 15 failed case assertions were:

1. Create accepts `"2028/12/20"` (HTTP 201).
2. Create accepts `"20281220"` and casts it as a timestamp (HTTP 201).
3. Create accepts `"2028-2-20"` (HTTP 201).
4. Create accepts a datetime string (HTTP 201).
5. Create accepts and normalizes `"2027-02-29"` (HTTP 201).
6. Create accepts and normalizes `"2100-02-29"` (HTTP 201).
7. Create accepts a numeric dueDate (HTTP 201).
8. Update accepts `"2028/12/20"` (HTTP 200).
9. Update accepts and normalizes `"2027-02-29"` (HTTP 200).
10. Update with `dueDate: null` returns HTTP 500 rather than HTTP 400.
11. Create for December 28 returns UTC midnight rather than `2026-12-27T18:30:00.000Z`.
12. Update for December 28 returns UTC midnight rather than `2026-12-27T18:30:00.000Z`.
13–15. The expected IST storage timestamp fails under each tested process timezone (`UTC`, `America/Los_Angeles`, and `Asia/Kolkata`).

The four corresponding parent test groups also fail in TAP because their child assertions failed. This is why the runner reports 19 failed tests while there are 15 individual failing case assertions.

## 7. Earlier intermediate implementation (superseded)

1. An earlier intermediate version added one shared validator for Create and Update. It required a string matching `YYYY-MM-DD`, checked calendar validity, and rejected dates before today's `Asia/Kolkata` date. The current implementation instead permits past dates and accepts ISO date-time strings.
2. That version stored dates at midnight IST. The current implementation stores date-only values at UTC midnight and preserves the instant represented by ISO date-time values.
3. That version routed missing and invalid due-date values through a shared validation response. Current behavior is described and tested in section 8.
4. Mongoose casting checks remain separate from API input validation.

## 8. Post-fix verification

- Command: `npm test`
- Current result: **137 tests passed, 0 failed**.
- Create and Update accept valid `YYYY-MM-DD` and ISO 8601 date-time strings with uppercase `Z` or a colon-separated offset, including past dates. Missing timezones, lowercase `z`, offsets without a colon, combined `Z` plus offset suffixes, malformed formats, impossible calendar dates, and non-string values are rejected with HTTP 400.
- Create rejects a missing dueDate. PATCH allows title-only and status-only updates without dueDate; an explicitly supplied invalid dueDate is rejected.
- Date-only values are serialized at UTC midnight. ISO date-time values preserve their represented instant. Date-only handling passes under `UTC`, `America/Los_Angeles`, and `Asia/Kolkata` process timezones.
- Title, description, and status constraints are enforced by the Mongoose schema. API regression tests verify that `status: null`, numeric and boolean titles, and numeric, array, and object descriptions are rejected with HTTP 400 on both Create and PATCH. DELETE regression tests verify `204 No Content` on success and `404 Not Found` when the task does not exist. The controller handles request field filtering and due-date string/format validation, and converts Mongoose validation/cast failures into HTTP 400 responses.
- CRUD API tests verify invalid task IDs are rejected for GET, PATCH, and DELETE; task-list queries sort by newest first; and GET, PATCH, and DELETE operations apply the authenticated user's ID filter.
- API tests use an ephemeral HTTP listener and stubbed model writes; no development database is required. The Mongoose casting checks use in-memory document validation only.

Sections 1–6 above document the pre-fix baseline; section 7 documents an intermediate implementation that was superseded. Section 8 reflects the current behavior. Regression coverage is maintained in [test/due-date.test.js](./test/due-date.test.js), [test/error-handling.test.js](./test/error-handling.test.js), and [test/task-validation.test.js](./test/task-validation.test.js).
