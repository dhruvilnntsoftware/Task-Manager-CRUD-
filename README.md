# Task Manager CRUD API

A Node.js and Express REST API for creating, listing, retrieving, updating, and deleting tasks. Tasks are stored in MongoDB with Mongoose and are scoped to the authenticated user.

## Requirements

- Node.js
- MongoDB (local or hosted)
- A JWT secret and a signed token with a valid MongoDB ObjectId in its `id` claim

## Setup

1. Install dependencies:

   ```sh
   npm install
   ```

2. Create a `.env` file in the project root:

   ```env
   MONGO_URI=mongodb://127.0.0.1:27017/task-manager
   JWT_SECRET=replace-with-a-long-random-secret
   PORT=3000
   ```

   Set `MONGO_URI` to your MongoDB connection string. Keep `.env` and real secrets out of source control.

3. Start the server:

   ```sh
   npm start
   ```

   The API listens on the configured `PORT`, defaulting to `3000`. For development with automatic restarts:

   ```sh
   npm run dev
   ```

## Authentication

Every task endpoint requires a JWT in the `token` cookie. The token must be signed with the configured secret and contain an `id` claim that is a valid MongoDB ObjectId.

For local testing, generate a token from the project root:

```sh
node scripts/generate-token.js
```

The script prints a generated user ID and token. The token expires after one hour. In Postman, open **Cookies** for your local API host, add a cookie named `token`, and paste the printed token as its value. Alternatively, send the cookie header:

```http
Cookie: token=<your-jwt>
```

The script creates a token identity for testing; it does not insert a user document into MongoDB. The API validates the token signature and ObjectId claim without looking up a user document. Missing, invalid, expired, or malformed tokens receive `401 Unauthorized`.

## Task fields

| Field | Type | Rules |
| --- | --- | --- |
| `title` | string | Required on create; 3–100 characters |
| `description` | string | Required on create; 10–1000 characters |
| `status` | string | `pending`, `in-progress`, or `completed`; defaults to `pending` |
| `dueDate` | string | Required on create; valid `YYYY-MM-DD` or ISO 8601 date-time. Allowed timezone forms are uppercase `Z` and colon-separated offsets such as `+05:30` (for example, `2099-12-31T10:00:00Z` or `2099-12-31T10:00:00+05:30`); past dates are allowed |

Date-only values are stored at UTC midnight. Date-times without a timezone are rejected with `400 Bad Request` to avoid interpreting the same input differently across server timezones. Lowercase `z` and offsets without a colon (such as `+0530`) are not accepted. Date-times with uppercase `Z` or an explicit `±HH:MM` offset are stored as their represented instant. On update, `dueDate` is optional if another field is being changed.

## API

All routes are prefixed with `/api/tasks`. Send JSON request bodies with `Content-Type: application/json`.

### Create a task

```http
POST /api/tasks
```

```json
{
  "title": "Prepare release",
  "description": "Complete the final release checklist",
  "status": "pending",
  "dueDate": "2099-12-31T10:00:00Z"
}
```

Returns `201 Created` with a success message and the created task.

### List the current user's tasks

```http
GET /api/tasks
```

Returns `200 OK` with the user's tasks, newest first.

### Get a task by ID

```http
GET /api/tasks/<task-id>
```

Returns `200 OK` with the task if it exists and belongs to the authenticated user. Invalid task IDs return `400 Bad Request`; missing or inaccessible tasks return `404 Not Found`.

### Update a task

```http
PATCH /api/tasks/<task-id>
```

Send one or more of `title`, `description`, `status`, and `dueDate`. Unknown fields and empty update bodies are rejected.

```json
{
  "status": "completed"
}
```

Returns `200 OK` with the updated task.

### Delete a task

```http
DELETE /api/tasks/<task-id>
```

Returns `204 No Content` when the task is deleted.

Task reads, updates, and deletes are restricted to the authenticated user. A task that does not exist or belongs to another user returns `404 Not Found`.

## Example request

Replace `<your-jwt>` and `<task-id>` with valid values:

```sh
curl -X GET http://localhost:3000/api/tasks \
  -H "Cookie: token=<your-jwt>"
```

## Errors

The API uses standard HTTP status codes. Invalid task data, malformed JSON, or invalid task IDs return `400`; missing or invalid authentication returns `401`; missing or inaccessible tasks return `404`; unexpected server failures return a generic `500` response.

## Tests

Run the test suite with npm:

```sh
npm test
```

The tests exercise API validation and error handling using an in-process server and stubbed model operations; they do not require a live MongoDB instance.