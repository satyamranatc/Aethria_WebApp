import mongoose from "mongoose";

const projectSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true
    },
    name: {
      type: String,
      required: true,
      trim: true
    },
    description: {
      type: String,
      default: ""
    },
    projectType: {
      type: String,
      enum: [
        "frontend",
        "backend",
        "fullstack",
        "mobile",
        "datascience",
        "ml",
        "ai",
        "agent",
        "devops",
        "api",
        "library",
        "automation",
        "research",
        "other"
      ],
      default: "fullstack"
    },
    technologies: [
      {
        type: String
      }
    ],
    workspacePath: {
      type: String,
      default: ""
    },
    framework: {
      type: String,
      default: "React / Node"
    },
    language: {
      type: String,
      default: "typescript"
    },
    gitBranch: {
      type: String,
      default: "main"
    },
    status: {
      type: String,
      enum: ["active", "archived", "completed"],
      default: "active"
    },
    // Filled in by the code quality check. Empty until `audit.scannedAt` is set.
    healthScore: {
      overall: { type: Number },
      quality: { type: Number },
      architecture: { type: Number },
      security: { type: Number },
      testing: { type: Number },
      performance: { type: Number },
      documentation: { type: Number }
    },
    audit: {
      scannedAt: { type: Date },
      filesTotal: { type: Number },
      filesChecked: { type: Number },
      filesReadByAi: { type: Number },
      aiError: { type: String }
    },
    // Last time the VS Code extension synced this project
    workspaceLinkedAt: { type: Date },
    recommendations: [
      {
        id: { type: String },
        title: { type: String },
        priority: { type: String, enum: ["critical", "high", "medium", "low"], default: "high" },
        category: { type: String },
        description: { type: String },
        suggestedFix: { type: String }
      }
    ],
    stats: {
      totalFiles: { type: Number, default: 0 },
      totalFolders: { type: Number, default: 0 },
      totalLinesOfCode: { type: Number, default: 0 },
      codeLines: { type: Number, default: 0 },
      commentLines: { type: Number, default: 0 },
      blankLines: { type: Number, default: 0 },
      totalSize: { type: Number, default: 0 },
      syncedFiles: { type: Number, default: 0 },
      languages: [
        {
          name: { type: String },
          filesCount: { type: Number, default: 0 },
          linesCount: { type: Number, default: 0 },
          percentage: { type: Number, default: 0 }
        }
      ]
    },

    metadata: {
      // Not a Map: Mongoose maps reject keys with dots, such as "socket.io"
      dependencies: { type: mongoose.Schema.Types.Mixed, default: {} },
      envKeys: [{ type: String }],
      entryPoints: [{ type: String }],
      readmeExcerpt: { type: String, default: "" }
    },
    aiAnalysis: {
      overview: { type: String, default: "" },
      techStack: [{ type: String }],
      endpoints: [{ type: String }],
      securityNotes: [{ type: String }],
      analyzedAt: { type: Date }
    },
    lastSyncedAt: {
      type: Date,
      default: Date.now
    }
  },
  { timestamps: true, minimize: false }
);

export default mongoose.model("Project", projectSchema);
