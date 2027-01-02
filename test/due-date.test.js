const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const { once } = require("node:events");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");

const TEST_SECRET = "due-date-test-only-secret";
const USER_ID = "507f1f77bcf86cd799439011";
const TASK_ID = "507f191e810c19729de860ea";
const UTC_MIDNIGHT_2026_12_28 = "2026-12-28T00:00:00.000Z";
const taskModel = require("../src/models/task.model");

process.env.JWT_SECRET = TEST_SECRET;
const app = require("../src/app");

let server;
let baseUrl;

before(async () => {
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) {
    server.close();
    await once(server, "close");
  }
});

function dateOnly(value) {
  return {
    user: new mongoose.Types.ObjectId(USER_ID),
    title: "Test task",
    description: "Description for test task",
    status: "pending",
    dueDate: value,
  };
}

async function withModelOverrides(overrides, operation) {
  const originals = new Map();
  for (const [name, replacement] of Object.entries(overrides)) {
    originals.set(name, taskModel[name]);
    taskModel[name] = replacement;
  }

  try {
    return await operation();
  } finally {
    for (const [name, original] of originals) {
      taskModel[name] = original;
    }
  }
}

function authHeaders() {
  const token = jwt.sign({ id: USER_ID }, TEST_SECRET);
  return {
    cookie: `token=${token}`,
    "content-type": "application/json",
  };
}

async function sendRequest(path, method, body, includeBody = true) {
  const options = {
    method,
    headers: authHeaders(),
  };
  if (includeBody) {
    options.body = JSON.stringify(body);
  }
  const response = await fetch(`${baseUrl}${path}`, options);
  return {
    status: response.status,
    body: await response.json(),
  };
}

async function sendCreate(dueDate, includeDueDate = true) {
  const payload = {
    title: "Test task",
    description: "Description for test task",
    status: "pending",
  };
  if (includeDueDate) {
    payload.dueDate = dueDate;
  }

  return withModelOverrides(
    {
      create: async (data) => {
        const doc = new taskModel(data);
        await doc.validate();
        return doc;
      },
    },
    () => sendRequest("/api/tasks", "POST", payload),
  );
}

async function sendUpdate(body) {
  return withModelOverrides(
    {
      findOne: async () => {
        const doc = new taskModel(
          {
            _id: TASK_ID,
            user: new mongoose.Types.ObjectId(USER_ID),
            title: "Test task",
            description: "Description for test task",
            status: "pending",
            dueDate: "2028-12-20",
          },
        );
        doc.save = async function saveWithoutDatabase() {
          await this.validate();
          return this;
        };
        return doc;
      },
    },
    () =>
      sendRequest(
        `/api/tasks/${TASK_ID}`,
        "PATCH",
        body,
      ),
  );
}

function reportHttpResult(t, input, result) {
  t.diagnostic(
    `input=${JSON.stringify(input)}; actual HTTP=${result.status}; response=${JSON.stringify(result.body)}`,
  );
}

test("Mongoose Date casting without saving", async (t) => {
  const castingCases = [
    ["Valid date", "2028-12-20", "cast"],
    ["Slash format", "2028/12/20", "cast"],
    ["Invalid string", "hello", "CastError"],
    ["Impossible date", "2026-02-30", "cast"],
    ["Non-leap year", "2027-02-29", "cast"],
    ["Invalid month", "2027-13-01", "CastError"],
    ["Date with time", "2028-12-20T00:00:00Z", "cast"],
    ["Null", null, "ValidatorError"],
    ["Number", Date.UTC(2028, 11, 20), "cast"],
    ["Boolean", true, "CastError"],
    ["Array", ["2028-12-20"], "cast"],
    ["Object", { date: "2028-12-20" }, "CastError"],
  ];

  for (const [name, value, expected] of castingCases) {
    await t.test(name, async (t) => {
      const doc = new taskModel(dateOnly(value));
      let actual;
      try {
        await doc.validate();
        actual = {
          kind: "cast",
          value: doc.dueDate instanceof Date ? doc.dueDate.toISOString() : doc.dueDate,
        };
      } catch (error) {
        const pathError = error.errors && error.errors.dueDate;
        actual = {
          kind: pathError ? pathError.name : error.name,
          value: pathError ? pathError.message : error.message,
        };
      }

      t.diagnostic(
        `input=${JSON.stringify(value)}; Mongoose=${actual.kind}; result=${actual.value}`,
      );
      assert.equal(actual.kind, expected);
    });
  }
});

test("Create API due-date validation matrix", async (t) => {
  const cases = [
    ["Today", "2026-12-28", 201],
    ["Tomorrow", "2026-12-29", 201],
    ["Future date", "2027-06-15", 201],
    ["Valid leap-year date", "2028-02-29", 201],
    ["Valid century leap-year date", "2400-02-29", 201],
    ["Past date", "2026-12-27", 201],
    ["Past month", "2026-11-28", 201],
    ["Past year", "2025-12-28", 201],
    ["Slash format", "2028/12/20", 400],
    ["Day-month-year format", "28-12-2028", 400],
    ["Compact format", "20281220", 400],
    ["Unpadded month", "2028-2-20", 400],
    ["Leading/trailing spaces", " 2028-12-20 ", 400],
    ["Date with time", "2028-12-20T00:00:00Z", 201],
    ["ISO UTC date-time", "2099-12-31T10:00:00Z", 201],
    ["ISO offset date-time", "2099-12-31T10:00:00+05:30", 201],
    ["Lowercase z timezone", "2099-12-31T10:00:00z", 400],
    ["Offset without colon", "2099-12-31T10:00:00+0530", 400],
    ["Date-time without timezone", "2099-12-31T10:00:00", 400],
    ["Date-time with both Z and offset", "2099-12-31T10:00:00Z+05:30", 400],
    ["Impossible February date (past)", "2026-02-30", 400],
    ["Non-leap February date", "2027-02-29", 400],
    ["Impossible April date (past)", "2026-04-31", 400],
    ["Month 13", "2027-13-01", 400],
    ["Month 00", "2027-00-10", 400],
    ["Day 00", "2027-01-00", 400],
    ["Day 32", "2027-01-32", 400],
    ["Century non-leap date", "2100-02-29", 400],
    ["Null", null, 400],
    ["Number", Date.UTC(2028, 11, 20), 400],
    ["Boolean", true, 400],
    ["Empty string", "", 400],
    ["Empty array", [], 400],
    ["Empty object", {}, 400],
    ["Missing dueDate", undefined, 400, false],
  ];

  for (const [name, value, expectedStatus, includeDueDate = true] of cases) {
    await t.test(name, async (t) => {
      const input = includeDueDate ? value : "<missing>";
      const result = await sendCreate(value, includeDueDate);
      reportHttpResult(t, input, result);
      assert.equal(result.status, expectedStatus);
    });
  }
});

test("Update API validation and partial-update matrix", async (t) => {
  const cases = [
    ["Title only, dueDate omitted", { title: "Renamed task" }, 200],
    ["Status only, dueDate omitted", { status: "completed" }, 200],
    ["Due date today", { dueDate: "2026-12-28" }, 200],
    ["Due date future", { dueDate: "2027-01-01" }, 200],
    ["Due date past", { dueDate: "2026-12-27" }, 200],
    ["Slash format", { dueDate: "2028/12/20" }, 400],
    ["Date with time", { dueDate: "2028-12-20T00:00:00Z" }, 200],
    ["ISO UTC date-time", { dueDate: "2099-12-31T10:00:00Z" }, 200],
    ["ISO offset date-time", { dueDate: "2099-12-31T10:00:00+05:30" }, 200],
    ["Lowercase z timezone", { dueDate: "2099-12-31T10:00:00z" }, 400],
    ["Offset without colon", { dueDate: "2099-12-31T10:00:00+0530" }, 400],
    ["Date-time without timezone", { dueDate: "2099-12-31T10:00:00" }, 400],
    ["Date-time with both Z and offset", { dueDate: "2099-12-31T10:00:00Z+05:30" }, 400],
    ["Impossible calendar date", { dueDate: "2027-02-29" }, 400],
    ["Century non-leap date", { dueDate: "2100-02-29" }, 400],
    ["Number dueDate", { dueDate: Date.UTC(2028, 11, 20) }, 400],
    ["Empty dueDate", { dueDate: "" }, 400],
    ["Null dueDate", { dueDate: null }, 400],
  ];

  for (const [name, input, expectedStatus] of cases) {
    await t.test(name, async (t) => {
      const result = await sendUpdate(input);
      reportHttpResult(t, input, result);
      assert.equal(result.status, expectedStatus);
    });
  }
});

test("Date-only input stores UTC midnight and past dates are accepted", async (t) => {
  const pastDate = "2026-12-27";

  await t.test("Create accepts a past date-only value", async (t) => {
    const result = await sendCreate(pastDate);
    reportHttpResult(t, pastDate, result);
    assert.equal(result.status, 201);
    assert.equal(result.body.task.dueDate, "2026-12-27T00:00:00.000Z");
  });

  await t.test("Update accepts a past date-only value", async (t) => {
    const result = await sendUpdate({ dueDate: pastDate });
    reportHttpResult(t, { dueDate: pastDate }, result);
    assert.equal(result.status, 200);
    assert.equal(result.body.task.dueDate, "2026-12-27T00:00:00.000Z");
  });

  await t.test("ISO timestamp preserves its UTC instant", async (t) => {
    const dueDate = "2099-12-31T10:00:00Z";
    const result = await sendCreate(dueDate);
    reportHttpResult(t, dueDate, result);
    assert.equal(result.status, 201);
    assert.equal(result.body.task.dueDate, "2099-12-31T10:00:00.000Z");
  });

  await t.test("Explicit offset preserves its represented instant", async (t) => {
    const dueDate = "2099-12-31T10:00:00+05:30";
    const result = await sendCreate(dueDate);
    reportHttpResult(t, dueDate, result);
    assert.equal(result.status, 201);
    assert.equal(result.body.task.dueDate, "2099-12-31T04:30:00.000Z");
  });
});

test("Date-only due dates are timezone-independent", async (t) => {
  const originalTimezone = process.env.TZ;
  const storedDates = [];

  try {
    for (const timezone of ["UTC", "America/Los_Angeles", "Asia/Kolkata"]) {
      process.env.TZ = timezone;
      await t.test(timezone, async (t) => {
        const result = await sendCreate("2026-12-28");
        reportHttpResult(t, `2026-12-28 (${timezone})`, result);
        assert.equal(result.status, 201);
        storedDates.push(result.body.task.dueDate);
        assert.equal(result.body.task.dueDate, UTC_MIDNIGHT_2026_12_28);
      });
    }
  } finally {
    if (originalTimezone === undefined) {
      delete process.env.TZ;
    } else {
      process.env.TZ = originalTimezone;
    }
  }

  assert.equal(new Set(storedDates).size, 1);
});

test("Offset date-times resolve to the same instant across server timezones", async (t) => {
  const originalTimezone = process.env.TZ;
  const dueDate = "2099-12-31T10:00:00+05:30";
  const expectedInstant = "2099-12-31T04:30:00.000Z";

  try {
    for (const timezone of ["UTC", "Asia/Kolkata"]) {
      process.env.TZ = timezone;
      await t.test(timezone, async (t) => {
        const createResult = await sendCreate(dueDate);
        reportHttpResult(t, `${dueDate} (${timezone})`, createResult);
        assert.equal(createResult.status, 201);
        assert.equal(createResult.body.task.dueDate, expectedInstant);

        const updateResult = await sendUpdate({ dueDate });
        reportHttpResult(t, { dueDate, timezone }, updateResult);
        assert.equal(updateResult.status, 200);
        assert.equal(updateResult.body.task.dueDate, expectedInstant);
      });
    }
  } finally {
    if (originalTimezone === undefined) {
      delete process.env.TZ;
    } else {
      process.env.TZ = originalTimezone;
    }
  }
});

test("Mongoose slash-date casting varies with process timezone", async (t) => {
  const originalTimezone = process.env.TZ;
  const results = [];

  try {
    for (const timezone of ["UTC", "America/Los_Angeles", "Asia/Kolkata"]) {
      process.env.TZ = timezone;
      const doc = new taskModel(dateOnly("2028/12/20"));
      await doc.validate();
      results.push([timezone, doc.dueDate.toISOString()]);
    }
  } finally {
    if (originalTimezone === undefined) {
      delete process.env.TZ;
    } else {
      process.env.TZ = originalTimezone;
    }
  }

  t.diagnostic(
    `Mongoose slash-date casts by timezone: ${JSON.stringify(results)}`,
  );
  assert.equal(new Set(results.map(([, value]) => value)).size, 3);
});
