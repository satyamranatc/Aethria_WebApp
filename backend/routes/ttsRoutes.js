import express from "express";
import { generateStudioSpeech, generateTTS } from "../controllers/ttsController.js";
import { protect } from "../middleware/authMiddleware.js";

const router = express.Router();

router.post("/generate", generateTTS);
router.post("/studio", protect, generateStudioSpeech);

export default router;
