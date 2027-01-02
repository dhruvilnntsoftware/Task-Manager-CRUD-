const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const { once } = require("node:events");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");

const TEST_SECRET = "task-validation-test-only-secret";
const USER_ID = "507f1f77bcf86cd799439011";
const TASK_ID = "507f191e810c19729de860ea";
const INVALID_TASK_DATA_MESSAGE = "Invalid task data";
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

async function sendRequest(path, method, body) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: authHeaders(),
    body: JSON.stringify(body),
  });
  return {
    status: response.status,
    body: await response.json(),
  };
}

function createPayload(overrides = {}) {
  return {
    title: "Test task",
    description: "Description for test task",
    dueDate: "2999-12-31",
    ...overrides,
  };
}

async function sendCreate(payload) {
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
        const doc = new taskModel({
          _id: TASK_ID,
          user: new mongoose.Types.ObjectId(USER_ID),
          title: "Test task",
          description: "Description for test task",
          status: "pending",
          dueDate: "2999-12-31",
        });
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

test("Create without status uses the schema default", async () => {
  const result = await sendCreate(createPayload());

  assert.equal(result.status, 201);
  assert.equal(result.body.task.status, "pending");
});

test("Create rejects fields that are not supported", async () => {
  const result = await sendCreate(
    createPayload({ unexpected: "not allowed" }),
  );

  assert.equal(result.status, 400);
  assert.deepEqual(result.body, { message: "invalid fields provided" });
});

test("Create accepts each supported status and rejects invalid status", async (t) => {
  for (const status of ["pending", "in-progress", "completed"]) {
    await t.test(`status=${status}`, async () => {
      const result = await sendCreate(createPayload({ status }));

      assert.equal(result.status, 201);
      assert.equal(result.body.task.status, status);
    });
  }

  await t.test("invalid status", async () => {
    const result = await sendCreate(createPayload({ status: "done" }));

    assert.equal(result.status, 400);
    assert.equal(result.body.message, INVALID_TASK_DATA_MESSAGE);
  });
});

test("Create and PATCH reject invalid status and field types", async (t) => {
  const cases = [
    ["Create with null status", () => sendCreate(createPayload({ status: null }))],
    ["PATCH with null status", () => sendUpdate({ status: null })],
    ["Create with numeric title", () => sendCreate(createPayload({ title: 123 }))],
    ["PATCH with numeric title", () => sendUpdate({ title: 123 })],
    ["Create with boolean title", () => sendCreate(createPayload({ title: true }))],
    ["PATCH with boolean title", () => sendUpdate({ title: true })],
    ["Create with numeric description", () => sendCreate(createPayload({ description: 123 }))],
    ["PATCH with numeric description", () => sendUpdate({ description: 123 })],
    ["Create with array description", () => sendCreate(createPayload({ description: [] }))],
    ["PATCH with array description", () => sendUpdate({ description: [] })],
    ["Create with object description", () => sendCreate(createPayload({ description: {} }))],
    ["PATCH with object description", () => sendUpdate({ description: {} })],
  ];

  for (const [name, sendRequestForCase] of cases) {
    await t.test(name, async () => {
      const result = await sendRequestForCase();

      assert.equal(result.status, 400);
      assert.equal(result.body.message, INVALID_TASK_DATA_MESSAGE);
    });
  }
});

test("Create description length boundaries", async (t) => {
  const cases = [
    ["10 characters", "x".repeat(10), 201],
    ["1000 characters", "x".repeat(1000), 201],
    ["9 characters", "x".repeat(9), 400],
    ["1001 characters", "x".repeat(1001), 400],
  ];

  for (const [name, description, expectedStatus] of cases) {
    await t.test(name, async () => {
      const result = await sendCreate(createPayload({ description }));

      assert.equal(result.status, expectedStatus);
      if (expectedStatus === 201) {
        assert.equal(result.body.task.description.length, description.length);
      } else {
        assert.equal(result.body.message, INVALID_TASK_DATA_MESSAGE);
      }
    });
  }
});

test("PATCH description length boundaries", async (t) => {
  const cases = [
    ["valid 10-character description", "x".repeat(10), 200],
    ["valid 1000-character description", "x".repeat(1000), 200],
    ["invalid 9-character description", "x".repeat(9), 400],
    ["invalid 1001-character description", "x".repeat(1001), 400],
  ];

  for (const [name, description, expectedStatus] of cases) {
    await t.test(name, async () => {
      const result = await sendUpdate({ description });

      assert.equal(result.status, expectedStatus);
      if (expectedStatus === 200) {
        assert.equal(result.body.task.description.length, description.length);
      } else {
        assert.equal(result.body.message, INVALID_TASK_DATA_MESSAGE);
      }
    });
  }
});

test("Mongoose description limits and error messages", async (t) => {
  const cases = [
    ["minimum valid", "x".repeat(10), null],
    ["maximum valid", "x".repeat(1000), null],
    ["below minimum", "x".repeat(9), "Description must be at least 10 characters long"],
    ["above maximum", "x".repeat(1001), "Description must be at most 1000 characters long"],
  ];

  for (const [name, description, expectedMessage] of cases) {
    await t.test(name, async () => {
      const doc = new taskModel({
        user: new mongoose.Types.ObjectId(USER_ID),
        title: "Test task",
        description,
        status: "pending",
        dueDate: new Date(),
      });

      let actualMessage = null;
      try {
        await doc.validate();
      } catch (error) {
        actualMessage = error.errors.description.message;
      }

      assert.equal(actualMessage, expectedMessage);
    });
  }
});
