const mongoose = require("mongoose");
const taskModel = require("../models/task.model");

function handleTaskControllerError(res, error, operation) {
  if (
    error instanceof mongoose.Error.ValidationError ||
    error instanceof mongoose.Error.CastError
  ) {
    console.warn(
      `${operation} rejected due to invalid task data:`,
      error.message,
    );
    return res.status(400).json({ message: "Invalid task data" });
  }

  console.error(`${operation} failed:`, error);
  return res.status(500).json({ message: "Internal server error" });
}

function isValidDueDateFormat(dueDate) {
  let datePart = dueDate.split("T")[0];
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(datePart);

  if (!match) {
    return false;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  const isLeapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);

  const daysInMonth = [
    31,
    isLeapYear ? 29 : 28,
    31,
    30,
    31,
    30,
    31,
    31,
    30,
    31,
    30,
    31,
  ];

  return month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth[month - 1];
}

async function createTaskController(req, res) {
  try {
    const allowedFields = ["title", "description", "status", "dueDate"];
    const providedFields = Object.keys(req.body || {});

    const invalidFields = providedFields.filter(
      (fields) => !allowedFields.includes(fields),
    );
    if (invalidFields.length > 0) {
      return res.status(400).json({ message: "invalid fields provided" });
    }

    const { title, description, status, dueDate } = req.body;
    if (!title || !description || !dueDate) {
      return res.status(400).json({ message: "All fields are required" });
    } else if (
      typeof title !== "string" ||
      title.trim().length < 3 ||
      title.trim().length > 100
    ) {
      return res.status(400).json({
        message:
          "title must be string and it's characters should be between 3 to 100",
      });
    } else if (
      typeof description !== "string" ||
      description.trim().length < 10 ||
      description.trim().length > 1000
    ) {
      return res.status(400).json({
        message: "description must be a string with 10 to 1000 characters",
      });
    } else if (
      status !== undefined &&
      !["pending", "in-progress", "completed"].includes(status)
    ) {
      return res.status(400).json({
        message: "status should be pending, in-progress or completed",
      });
    }

    if (typeof dueDate !== "string") {
      return res.status(400).json({ message: "due date must be a string" });
    }

    const selectedDueDate = new Date(dueDate);
    if (
      Number.isNaN(selectedDueDate.getTime()) ||
      !isValidDueDateFormat(dueDate)
    ) {
      return res.status(400).json({ message: "invalid due date or format" });
    }

    const task = await taskModel.create({
      user: req.user.id,
      title: title.trim(),
      description: description.trim(),
      status,
      dueDate: selectedDueDate,
    });

    return res.status(201).json({
      message: "task created successfully",
      task,
    });
  } catch (err) {
    return handleTaskControllerError(res, err, "Creating task");
  }
}

async function getAllTasksController(req, res) {
  try {
    const tasks = await taskModel
      .find({ user: req.user.id })
      .sort({ createdAt: -1 });

    return res.status(200).json({
      message: "tasks retrieved successfully",
      tasks,
    });
  } catch (err) {
    return handleTaskControllerError(res, err, "Listing tasks");
  }
}

async function getTaskController(req, res) {
  try {
    const taskID = req.params.id;
    if (!taskID) {
      return res.status(400).json({ message: "task ID is required" });
    } else if (!mongoose.isObjectIdOrHexString(taskID)) {
      return res.status(400).json({ message: "invalid task ID" });
    }
    const task = await taskModel.findOne({ _id: taskID, user: req.user.id });
    if (!task) {
      return res.status(404).json({ message: "task not found" });
    }
    return res
      .status(200)
      .json({ message: "task retrieved successfully", task });
  } catch (err) {
    return handleTaskControllerError(res, err, "Retrieving task");
  }
}

async function updateTaskController(req, res) {
  try {
    const taskID = req.params.id;
    const { title, description, status, dueDate } = req.body;
    const allowedFields = ["title", "description", "status", "dueDate"];
    const providedFields = Object.keys(req.body || {});

    if (providedFields.length === 0) {
      return res.status(400).json({
        message: "At least one field is required",
      });
    }

    const invalidFields = providedFields.filter(
      (field) => !allowedFields.includes(field),
    );
    if (invalidFields.length > 0) {
      return res.status(400).json({
        message: "Invalid fields provided",
      });
    }

    if (!taskID) {
      return res.status(400).json({
        message: "task ID is required",
      });
    } else if (!mongoose.isObjectIdOrHexString(taskID)) {
      return res.status(400).json({ message: "invalid task ID" });
    }

    const task = await taskModel.findOne({ _id: taskID, user: req.user.id });
    if (!task) {
      return res.status(404).json({ message: "task not found" });
    }

    if (title !== undefined) {
      if (
        typeof title !== "string" ||
        title.trim().length < 3 ||
        title.trim().length > 100
      ) {
        return res.status(400).json({
          message:
            "title must be string and it's characters should be between 3 to 100",
        });
      }
      task.title = title.trim();
    }

    if (description !== undefined) {
      if (
        typeof description !== "string" ||
        description.trim().length < 10 ||
        description.trim().length > 1000
      ) {
        return res.status(400).json({
          message: "description must be a string with 10 to 1000 characters",
        });
      }
      task.description = description.trim();
    }

    if (status !== undefined) {
      if (!["pending", "in-progress", "completed"].includes(status)) {
        return res.status(400).json({
          message: "status should be pending, in-progress or completed",
        });
      }
      task.status = status;
    }

    if (dueDate !== undefined) {
      if (typeof dueDate !== "string") {
        return res.status(400).json({ message: "due date must be a string" });
      }
      const updatedDueDate = new Date(dueDate);
      if (
        Number.isNaN(updatedDueDate.getTime()) ||
        !isValidDueDateFormat(dueDate)
      ) {
        return res.status(400).json({ message: "invalid due date or format" });
      }
      task.dueDate = updatedDueDate;
    }

    const updateTask = await task.save();

    return res
      .status(200)
      .json({ message: "task updated successfully", task: updateTask });
  } catch (err) {
    return handleTaskControllerError(res, err, "Updating task");
  }
}

async function deleteTaskController(req, res) {
  try {
    const taskID = req.params.id;

    if (!taskID) {
      return res.status(400).json({
        message: "task ID is required",
      });
    } else if (!mongoose.isObjectIdOrHexString(taskID)) {
      return res.status(400).json({ message: "invalid task ID" });
    }

    const task = await taskModel.findOne({ _id: taskID, user: req.user.id });
    if (!task) {
      return res.status(404).json({ message: "task not found" });
    }

    await taskModel.deleteOne({ _id: taskID, user: req.user.id });

    return res.status(204).end();
  } catch (err) {
    return handleTaskControllerError(res, err, "Deleting task");
  }
}

module.exports = {
  createTaskController,
  getAllTasksController,
  getTaskController,
  updateTaskController,
  deleteTaskController,
};
