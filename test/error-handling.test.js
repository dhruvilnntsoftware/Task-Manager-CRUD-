const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const { once } = require("node:events");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");

const TEST_SECRET = "error-handling-test-only-secret";
const USER_ID = "507f1f77bcf86cd799439011";
const TASK_ID = "507f191e810c19729de860ea";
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

function makeToken(payload = { id: USER_ID }, options) {
  return jwt.sign(payload, TEST_SECRET, options);
}

async function request(path, { method = "GET", token, body, rawBody } = {}) {
  const headers = {};
  if (token !== undefined) {
    headers.cookie = `token=${token}`;
  }
  if (body !== undefined || rawBody !== undefined) {
    headers["content-type"] = "application/json";
  }

  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: rawBody !== undefined ? rawBody : JSON.stringify(body),
  });
  return {
    status: response.status,
    body: response.status === 204 ? null : await response.json(),
  };
}

function validTaskInput(overrides = {}) {
  return {
    title: "Valid task",
    description: "A valid task description",
    status: "pending",
    dueDate: "2999-12-31",
    ...overrides,
  };
}

async function sendCreate(input, overrides = {}) {
  return withModelOverrides(
    {
      create: async (data) => {
        const doc = new taskModel(data);
        await doc.validate();
        return doc;
      },
      ...overrides,
    },
    () =>
      request("/api/tasks", {
        method: "POST",
        token: makeToken(),
        body: input,
      }),
  );
}

test("Missing JWT token returns 401", async () => {
  const result = await request("/api/tasks");

  assert.equal(result.status, 401);
  assert.equal(result.body.message, "Unauthorized access");
});

test("Invalid JWT token returns 401 without leaking token errors", async () => {
  const result = await request("/api/tasks", { token: "not-a-jwt" });

  assert.equal(result.status, 401);
  assert.equal(result.body.message, "Unauthorized access");
  assert.equal(JSON.stringify(result.body).includes("jwt malformed"), false);
});

test("Expired JWT token returns 401", async () => {
  const result = await request("/api/tasks", {
    token: makeToken({ id: USER_ID }, { expiresIn: -1 }),
  });

  assert.equal(result.status, 401);
  assert.equal(result.body.message, "Unauthorized access");
});

test("Task list uses the owner filter and sorts newest first", async () => {
  let queryFilter;
  let sortOrder;
  const tasks = [
    { _id: "newer-task", createdAt: "2027-01-02T10:00:00.000Z" },
    { _id: "older-task", createdAt: "2027-01-01T10:00:00.000Z" },
  ];
  const result = await withModelOverrides(
    {
      find: (filter) => {
        queryFilter = filter;
        return {
          sort: async (order) => {
            sortOrder = order;
            return tasks;
          },
        };
      },
    },
    () =>
      request("/api/tasks", {
        token: makeToken(),
      }),
  );

  assert.equal(result.status, 200);
  assert.deepEqual(result.body.tasks, tasks);
  assert.deepEqual(queryFilter, { user: USER_ID });
  assert.deepEqual(sortOrder, { createdAt: -1 });
});

test("GET task by ID returns the task using the owner filter", async () => {
  let queryFilter;
  const task = { _id: TASK_ID, title: "Owned task" };
  const result = await withModelOverrides(
    {
      findOne: async (filter) => {
        queryFilter = filter;
        return task;
      },
    },
    () =>
      request(`/api/tasks/${TASK_ID}`, {
        token: makeToken(),
      }),
  );

  assert.equal(result.status, 200);
  assert.deepEqual(result.body.task, task);
  assert.deepEqual(queryFilter, { _id: TASK_ID, user: USER_ID });
});

test("GET task by ID rejects an invalid ID", async () => {
  const result = await request("/api/tasks/not-an-object-id", {
    token: makeToken(),
  });

  assert.equal(result.status, 400);
  assert.deepEqual(result.body, { message: "invalid task ID" });
});

test("GET task by ID returns 404 when the task is not found", async () => {
  const result = await withModelOverrides(
    { findOne: async () => null },
    () =>
      request(`/api/tasks/${TASK_ID}`, {
        token: makeToken(),
      }),
  );

  assert.equal(result.status, 404);
  assert.deepEqual(result.body, { message: "task not found" });
});

test("JWT without a valid user ID claim returns 401", async () => {
  const result = await request("/api/tasks", {
    token: makeToken({ id: "not-an-object-id" }),
  });

  assert.equal(result.status, 401);
  assert.equal(result.body.message, "Unauthorized access");
});

test("Missing JWT_SECRET is a server configuration error", async () => {
  const originalSecret = process.env.JWT_SECRET;
  const logCalls = [];
  const originalConsoleError = console.error;
  process.env.JWT_SECRET = "";
  console.error = (...args) => logCalls.push(args);

  try {
    const result = await request("/api/tasks", {
      token: makeToken(),
    });

    assert.equal(result.status, 500);
    assert.equal(result.body.message, "Internal server error");
    assert.ok(logCalls.some((args) => args.join(" ").includes("JWT_SECRET")));
    assert.equal(JSON.stringify(result.body).includes("JWT_SECRET"), false);
  } finally {
    console.error = originalConsoleError;
    if (originalSecret === undefined) {
      delete process.env.JWT_SECRET;
    } else {
      process.env.JWT_SECRET = originalSecret;
    }
  }
});

test("Schema validation rejects invalid request data with 400", async () => {
  const result = await sendCreate(validTaskInput({ description: "short" }));

  assert.equal(result.status, 400);
  assert.deepEqual(result.body, { message: "Invalid task data" });
});

test("Malformed JSON returns a generic JSON 400 response", async () => {
  const result = await request("/api/tasks", {
    method: "POST",
    token: makeToken(),
    rawBody: '{"title":',
  });

  assert.equal(result.status, 400);
  assert.deepEqual(result.body, { message: "Invalid JSON request body" });
});

test("Unknown routes return JSON 404", async () => {
  const result = await request("/not-a-route");

  assert.equal(result.status, 404);
  assert.deepEqual(result.body, { message: "Route not found" });
});

test("A non-existent task returns 404", async () => {
  const result = await withModelOverrides(
    { findOne: async () => null },
    () =>
      request(`/api/tasks/${TASK_ID}`, {
        method: "PATCH",
        token: makeToken(),
        body: { title: "Updated title" },
      }),
  );

  assert.equal(result.status, 404);
  assert.deepEqual(result.body, { message: "task not found" });
});

test("PATCH rejects an invalid task ID without looking up a task", async () => {
  let lookupCalled = false;
  const result = await withModelOverrides(
    {
      findOne: async () => {
        lookupCalled = true;
        return null;
      },
    },
    () =>
      request("/api/tasks/not-an-object-id", {
        method: "PATCH",
        token: makeToken(),
        body: { title: "Updated title" },
      }),
  );

  assert.equal(result.status, 400);
  assert.deepEqual(result.body, { message: "invalid task ID" });
  assert.equal(lookupCalled, false);
});

test("PATCH scopes task lookup to the authenticated user", async () => {
  let queryFilter;
  const task = {
    _id: TASK_ID,
    status: "pending",
    save: async function saveWithoutDatabase() {
      return this;
    },
  };
  const result = await withModelOverrides(
    {
      findOne: async (filter) => {
        queryFilter = filter;
        return task;
      },
    },
    () =>
      request(`/api/tasks/${TASK_ID}`, {
        method: "PATCH",
        token: makeToken(),
        body: { status: "completed" },
      }),
  );

  assert.equal(result.status, 200);
  assert.deepEqual(queryFilter, { _id: TASK_ID, user: USER_ID });
});

test("DELETE task returns 204 when the task is deleted", async () => {
  let deleteFilter;
  const result = await withModelOverrides(
    {
      findOneAndDelete: async (filter) => {
        deleteFilter = filter;
        return { _id: TASK_ID };
      },
    },
    () =>
      request(`/api/tasks/${TASK_ID}`, {
        method: "DELETE",
        token: makeToken(),
      }),
  );

  assert.equal(result.status, 204);
  assert.equal(result.body, null);
  assert.deepEqual(deleteFilter, { _id: TASK_ID, user: USER_ID });
});

test("DELETE task returns 404 when the task does not exist", async () => {
  const result = await withModelOverrides(
    { findOneAndDelete: async () => null },
    () =>
      request(`/api/tasks/${TASK_ID}`, {
        method: "DELETE",
        token: makeToken(),
      }),
  );

  assert.equal(result.status, 404);
  assert.deepEqual(result.body, { message: "task not found" });
});

test("DELETE rejects an invalid task ID without deleting a task", async () => {
  let deleteCalled = false;
  const result = await withModelOverrides(
    {
      findOneAndDelete: async () => {
        deleteCalled = true;
        return null;
      },
    },
    () =>
      request("/api/tasks/not-an-object-id", {
        method: "DELETE",
        token: makeToken(),
      }),
  );

  assert.equal(result.status, 400);
  assert.deepEqual(result.body, { message: "invalid task ID" });
  assert.equal(deleteCalled, false);
});

test("Mongoose ValidationError returns 400 without exposing its message", async () => {
  const invalidDoc = new taskModel({
    user: new mongoose.Types.ObjectId(USER_ID),
    title: "Valid title",
    description: "short",
    status: "pending",
    dueDate: new Date(),
  });
  let validationError;
  try {
    await invalidDoc.validate();
  } catch (error) {
    validationError = error;
  }
  assert.ok(validationError instanceof mongoose.Error.ValidationError);

  const result = await sendCreate(validTaskInput(), {
    create: async () => {
      throw validationError;
    },
  });

  assert.equal(result.status, 400);
  assert.deepEqual(result.body, { message: "Invalid task data" });
  assert.equal(JSON.stringify(result.body).includes("short"), false);
});

test("Mongoose CastError returns 400 without exposing its message", async () => {
  const castError = new mongoose.Error.CastError(
    "Date",
    "private-invalid-value",
    "dueDate",
  );
  const result = await sendCreate(validTaskInput(), {
    create: async () => {
      throw castError;
    },
  });

  assert.equal(result.status, 400);
  assert.deepEqual(result.body, { message: "Invalid task data" });
  assert.equal(
    JSON.stringify(result.body).includes("private-invalid-value"),
    false,
  );
});

test("Unexpected database errors return generic 500 and are logged", async () => {
  const logCalls = [];
  const originalConsoleError = console.error;
  console.error = (...args) => logCalls.push(args);

  try {
    const result = await sendCreate(validTaskInput(), {
      create: async () => {
        throw new Error("database credentials and host details");
      },
    });

    assert.equal(result.status, 500);
    assert.deepEqual(result.body, { message: "Internal server error" });
    assert.equal(
      JSON.stringify(result.body).includes("credentials"),
      false,
    );
    assert.ok(
      logCalls.some((args) =>
        args.join(" ").includes("database credentials and host details"),
      ),
    );
  } finally {
    console.error = originalConsoleError;
  }
});
