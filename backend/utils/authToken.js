import crypto from "crypto";
import jwt from "jsonwebtoken";

const KNOWN_FALLBACK = "voicebox_jwt_fallback_key";
let temporarySecret = null;

// Read on use, because dotenv loads after the imports
function getSecret() {
  const configured = process.env.JWT_SECRET;
  if (configured && configured !== KNOWN_FALLBACK) return configured;
  if (process.env.NODE_ENV !== "production") return KNOWN_FALLBACK;
  if (!temporarySecret) {
    // The fallback is in the source code, so anyone could sign tokens with it
    temporarySecret = crypto.randomBytes(48).toString("hex");
    console.error("[SECURITY] JWT_SECRET is not set. Using a temporary key: everyone is signed out on each restart.");
  }
  return temporarySecret;
}

export const signToken = (id) => jwt.sign({ id }, getSecret(), { expiresIn: "30d" });
export const verifyToken = (token) => jwt.verify(token, getSecret());
