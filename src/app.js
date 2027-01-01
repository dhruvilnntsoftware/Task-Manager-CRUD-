const express = require("express");
const cookieParser = require("cookie-parser");
// Task routes
const taskRouter = require("./routes/task.routes");

const app = express();

app.use(express.json());
app.use(cookieParser());

app.use("/api/tasks", taskRouter);

app.use((req, res, next) => {
  res.status(404).json({ message: "Route not found" });
  next();
});

app.use((error, _req, res, next) => {
  if (res.headersSent) {
    return next(error);
  }

  if (error && error.type === "entity.parse.failed") {
    return res.status(400).json({ message: "Invalid JSON request body" });
  }

  console.error("Unhandled request error:", error);
  return res.status(500).json({ message: "Internal server error" });
});

module.exports = app;
