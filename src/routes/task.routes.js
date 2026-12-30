const express = require("express");
const taskController = require("../controller/task.controller");
const authmiddleware = require("../middleware/auth.middleware");

const router = express.Router();

router.post("/", authmiddleware.authUser, taskController.createTaskController);
router.get("/", authmiddleware.authUser, taskController.getAllTasksController);
router.get("/:id", authmiddleware.authUser, taskController.getTaskController);
router.patch("/:id", authmiddleware.authUser, taskController.updateTaskController);
router.delete("/:id", authmiddleware.authUser, taskController.deleteTaskController);

module.exports = router;
