import { randomBytes } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";

const example = await readFile(
  new URL("../.env.example", import.meta.url),
  "utf8",
);
const config = example
  .replace(
    /^SOCIAL_DESK_PASSWORD=$/m,
    "SOCIAL_DESK_PASSWORD=" + randomBytes(24).toString("base64url"),
  )
  .replace(
    /^SOCIAL_DESK_ENCRYPTION_KEY=$/m,
    "SOCIAL_DESK_ENCRYPTION_KEY=" + randomBytes(32).toString("hex"),
  );
try {
  await writeFile(new URL("../.env", import.meta.url), config, {
    flag: "wx",
    mode: 0o600,
  });
  console.log(
    "Created private .env. Read SOCIAL_DESK_PASSWORD there to sign in, then run npm start.",
  );
} catch (error) {
  if (error.code !== "EEXIST") throw error;
  console.log("Found an existing .env. Run npm start to use it.");
}
