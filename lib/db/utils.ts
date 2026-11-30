import { randomBytes } from "node:crypto";
import { genSaltSync, hashSync } from "bcrypt-ts";

export function generateHashedPassword(password: string) {
  const salt = genSaltSync(10);
  const hash = hashSync(password, salt);

  return hash;
}

// The value is thrown away after hashing; it only equalizes login timing.
export function generateDummyPassword() {
  const password = randomBytes(32).toString("base64url");
  const hashedPassword = generateHashedPassword(password);

  return hashedPassword;
}
