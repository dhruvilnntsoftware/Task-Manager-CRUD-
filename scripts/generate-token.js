require("dotenv").config();
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");

const userId = new mongoose.Types.ObjectId().toString();
const token = jwt.sign({id: userId}, process.env.JWT_SECRET, {expiresIn: "1h"});
console.log(process.env.JWT_SECRET);
console.log("User ID:-",userId);
console.log("Token:-",token);