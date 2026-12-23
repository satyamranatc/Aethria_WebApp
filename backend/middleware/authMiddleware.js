import { verifyToken } from "../utils/authToken.js";
import User from "../models/User.js";

export const protect = async (req, res, next) => {
  let token;

  if (req.headers.authorization && req.headers.authorization.startsWith("Bearer")) {
    try {
      token = req.headers.authorization.split(" ")[1];
      const decoded = verifyToken(token);

      req.user = await User.findById(decoded.id).select("-password");
      if (!req.user) {
        return res.status(401).json({ error: "User not found with this token." });
      }

      next();
    } catch (error) {
      console.error("Auth middleware verification error:", error.message);
      return res.status(401).json({ error: "Not authorized, token failed or expired." });
    }
  } else {
    return res.status(401).json({ error: "Not authorized, no token provided." });
  }
};
