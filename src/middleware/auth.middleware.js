const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");

async function authUser(req, res, next) {
  if (
    typeof process.env.JWT_SECRET !== "string" ||
    process.env.JWT_SECRET.trim().length === 0
  ) {
    console.error("Authentication configuration error: JWT_SECRET is not configured");
    return res.status(500).json({ message: "Internal server error" });
  }

  const token = req.cookies && req.cookies.token;
  if (!token) {
    return res.status(401).json({ message: "Unauthorized access" });
  }

  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET);
  } catch (err) {
    if (
      err instanceof jwt.JsonWebTokenError ||
      err instanceof jwt.NotBeforeError
    ) {
      return res.status(401).json({ message: "Unauthorized access" });
    }

    console.error("JWT verification failed:", err);
    return res.status(500).json({ message: "Internal server error" });
  }

  if (
    !decoded ||
    typeof decoded !== "object" ||
    typeof decoded.id !== "string" ||
    !mongoose.isObjectIdOrHexString(decoded.id)
  ) {
    console.warn("JWT rejected: missing or invalid user ID claim");
    return res.status(401).json({ message: "Unauthorized access" });
  }

  req.user = decoded;
  return next();
}

module.exports = { authUser };
