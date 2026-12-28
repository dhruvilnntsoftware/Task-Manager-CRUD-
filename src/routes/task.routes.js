const express = require("express");
const taskController = require("../controller/task.controller");
const authmiddleware = require("../middleware/auth.middleware");

const router = express.Router();

router.post("/create-task", authmiddleware.authUser, taskController.createTaskController);
router.get("/list-tasks", authmiddleware.authUser, taskController.getAllTasksController);
router.patch("/update-task/:id", authmiddleware.authUser, taskController.updateTaskController);
router.delete("/delete-task/:id", authmiddleware.authUser, taskController.deleteTaskController);

module.exports = router;
