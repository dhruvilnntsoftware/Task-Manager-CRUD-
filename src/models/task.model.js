const mongoose = require("mongoose");

const taskSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "users",
      required: [true, "User is required"],
      index: true,
    },
    title: {
      type: String,
      trim: true,
      required: [true, "Title is required"],
      minlength: [3, "Title must be at least 3 characters long"],
      maxlength: [100, "Title must be less than 100 characters long"],
      cast: [false, "Title must be string"],
    },
    description: {
      type: String,
      trim: true,
      required: [true, "Description is required"],
      minlength: [10, "Description must be at least 10 characters long"],
      maxlength: [1000, "Description must be at most 1000 characters long"],
      cast: [false, "Description must be string"],
    },
    status: {
      type: String,
      enum: ["pending", "in-progress", "completed"],
      required: [
        true,
        "Status is required and it must be pending, in-progress, completed",
      ],
      default: "pending",
    },
    dueDate: {
      type: Date,
      required: [true, "Due date is required"],
    },
  },
  {
    timestamps: true,
  },
);

const taskModel = mongoose.model("tasks", taskSchema);
module.exports = taskModel;
