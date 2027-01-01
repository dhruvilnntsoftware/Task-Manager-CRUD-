require("dotenv").config();
const app = require("./src/app");
const connectToDB = require("./src/config/db");

const PORT = Number(process.env.PORT || 3000)

async function start() {
  if (
    typeof process.env.JWT_SECRET !== "string" ||
    process.env.JWT_SECRET.trim().length === 0
  ) {
    throw new Error("JWT_SECRET must be configured");
  }

  await connectToDB();

  app.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
  });
}

start().catch((error) => {
  console.error("Server startup failed:", error);
  process.exitCode = 1;
});