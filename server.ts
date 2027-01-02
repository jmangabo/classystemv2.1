import express from "express";
import http from "http";
import path from "path";
import { createServer as createViteServer } from "vite";
import { requireAuth, AuthRequest } from "./src/middleware/auth.ts";
import { getOrCreateUser } from "./src/db/users.ts";
import { db } from "./src/db/index.ts";
import { students, subjects, sections, schools, attendance, users } from "./src/db/schema.ts";
import { eq, and } from "drizzle-orm";
import { getSmsConfig, sendParentSms } from "./src/lib/sms.ts";
import { GeminiRouteError, generateILAWLessonPlan } from "./src/lib/gemini.ts";

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  const PORT = 3000;

  // Body parsing middleware
  app.use(express.json());

  // 1. API ROUTES FIRST
  app.get("/api/health", (req, res) => {
    res.json({ status: "ok", message: "Class Record Management Enterprise Server" });
  });

  // SMS Gateway status (never exposes secrets)
  app.get("/api/sms/status", requireAuth, (_req: AuthRequest, res) => {
    const config = getSmsConfig();
    res.json({
      configured: Boolean(config.provider),
      provider: config.provider,
    });
  });

  // Send parent attendance SMS notification
  app.post("/api/sms/send", requireAuth, async (req: AuthRequest, res) => {
    try {
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const result = await sendParentSms({
        to: body.to,
        message: body.message,
        studentId: body.studentId,
        studentName: body.studentName,
        scanType: body.scanType,
        force: body.force === true,
        requestedByUid: req.user?.uid,
      });
      res.status(result.status === "invalid_number" ? 400 : 200).json(result);
    } catch {
      res.status(500).json({
        sent: false,
        status: "failed",
        provider: getSmsConfig().provider,
        error: "Unexpected error while sending SMS notification.",
      });
    }
  });

  // Generate ILAW Lesson Plan parts from Learning Competencies via server-side Gemini API
  app.post("/api/ilaw/generate-lesson-plan", requireAuth, async (req: AuthRequest, res) => {
    try {
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const competencyStandards = String(body.competencyStandards || "").trim();
      if (!competencyStandards) {
        return res.status(400).json({
          error: "Please enter a Learning Competency or Curriculum Standard first.",
        });
      }
      if (competencyStandards.length > 4000) {
        return res.status(400).json({
          error: "Learning Competency text is too long. Please keep it under 4,000 characters.",
        });
      }

      const rawCount = Number(body.sessionCount);
      const sessionCount = Number.isFinite(rawCount)
        ? Math.max(1, Math.min(5, Math.floor(rawCount)))
        : 1;
      const language = body.language === "fil" ? "fil" : "en";

      const result = await generateILAWLessonPlan({
        competencyStandards,
        learningArea: String(body.learningArea || "").slice(0, 200),
        gradeSection: String(body.gradeSection || "").slice(0, 200),
        gradeLevel: String(body.gradeLevel || "").slice(0, 100),
        term: String(body.term || "").slice(0, 30),
        week: String(body.week || "").slice(0, 30),
        language,
        flowSequence: String(body.flowSequence || "").slice(0, 80),
        flowSequenceLabel: String(body.flowSequenceLabel || "").slice(0, 200),
        flowSequenceStructure: String(body.flowSequenceStructure || "").slice(0, 2500),
        sessionCount,
        targetSessionNumber: Number.isFinite(Number(body.targetSessionNumber))
          ? Math.max(1, Math.min(10, Math.floor(Number(body.targetSessionNumber))))
          : undefined,
        sessionFocus: String(body.sessionFocus || "").slice(0, 240),
        teacherContext: String(body.teacherContext || "").slice(0, 1500),
        includeSharedFields: body.includeSharedFields !== false,
        includeReflection: body.includeReflection === true,
      });

      res.json(result);
    } catch (error) {
      if (error instanceof GeminiRouteError) {
        return res.status(error.status).json({
          error: error.message,
          ...(error.code ? { code: error.code } : {}),
          ...(error.billingUrl ? { billingUrl: error.billingUrl } : {}),
        });
      }
      console.error("Error generating ILAW lesson plan:", error);
      return res.status(500).json({
        error: "An unexpected error occurred while generating the lesson plan. Please try again.",
      });
    }
  });

  // Sync current user info to database
  app.post("/api/sync-user", requireAuth, async (req: AuthRequest, res) => {
    try {
      const firebaseUser = req.user;
      if (!firebaseUser) {
        return res.status(401).json({ error: "Missing authentication info" });
      }
      const userRecord = await getOrCreateUser(firebaseUser.uid, firebaseUser.email || "");
      res.json({ status: "success", user: userRecord });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Get current user profile
  app.get("/api/user-profile", requireAuth, async (req: AuthRequest, res) => {
    try {
      const firebaseUser = req.user;
      if (!firebaseUser) {
        return res.status(401).json({ error: "Missing authentication info" });
      }
      const dbUsers = await db.select().from(users).where(eq(users.uid, firebaseUser.uid));
      if (dbUsers.length === 0) {
        const userRecord = await getOrCreateUser(firebaseUser.uid, firebaseUser.email || "");
        return res.json(userRecord);
      }
      res.json(dbUsers[0]);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Get schools
  app.get("/api/schools", requireAuth, async (req, res) => {
    try {
      const allSchools = await db.select().from(schools);
      res.json(allSchools);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Create school (system_admin)
  app.post("/api/schools", requireAuth, async (req: AuthRequest, res) => {
    try {
      const { schoolId, name, address } = req.body;
      const newSchool = await db.insert(schools)
        .values({ schoolId, name, address })
        .returning();
      res.json(newSchool[0]);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Get sections
  app.get("/api/sections", requireAuth, async (req, res) => {
    try {
      const allSections = await db.select().from(sections);
      res.json(allSections);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Create section
  app.post("/api/sections", requireAuth, async (req, res) => {
    try {
      const { sectionId, gradeLevel, name, schoolId, adviserEmail } = req.body;
      const newSection = await db.insert(sections)
        .values({ sectionId, gradeLevel, name, schoolId, adviserEmail })
        .returning();
      res.json(newSection[0]);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Get students of a section
  app.get("/api/sections/:sectionId/students", requireAuth, async (req, res) => {
    try {
      const secId = String(req.params.sectionId);
      const secStudents = await db.select().from(students).where(eq(students.sectionId, secId));
      res.json(secStudents);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Get subjects of a section
  app.get("/api/sections/:sectionId/subjects", requireAuth, async (req, res) => {
    try {
      const secId = String(req.params.sectionId);
      const secSubjects = await db.select().from(subjects).where(eq(subjects.sectionId, secId));
      res.json(secSubjects);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // 2. VITE MIDDLEWARE SETUP FOR DEV VS PRODUCTION
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: "spa",
    });
    // Keep all @vite/client exports intact (createHotContext, updateStyle, etc.)
    // while preventing WebSocket auto-connect / disconnected send errors behind the proxy.
    app.get(/\/@vite\/client$/, async (_req, res, next) => {
      try {
        const result = await vite.transformRequest("/@vite/client");
        if (!result?.code) return next();
        const patched = result.code
          .replace(
            "transport.connect(createHMRHandler(handleMessage));",
            "/* HMR WebSocket disabled */"
          )
          .replace(
            "ws.send(JSON.stringify(data));",
            "if (ws && ws.readyState === 1) ws.send(JSON.stringify(data));"
          )
          .replace(
            'throw new Error("send was called before connect");',
            "return;"
          );
        res.setHeader("Content-Type", "application/javascript; charset=utf-8");
        res.setHeader("Cache-Control", "no-store");
        res.send(patched);
      } catch (err) {
        next(err);
      }
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*all', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
