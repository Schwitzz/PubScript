import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Badge, Button, EmptyState, Input, Modal, Select, toast } from "@pubscript/ui";
import { useProjectStore } from "../store/project-store.js";
import { PLOT_TEMPLATES } from "../features/plot/templates.js";
import { ImportDialog } from "../features/import/ImportDialog.js";

type WizardMode = "tutorial" | "manual";

interface TutorialAnswers {
  genreFocus: "commercial" | "character" | "mystery" | "discovery";
  pacingStyle: "detailed-beats" | "classic-acts" | "key-milestones" | "freeform";
  scopeLength: "novella" | "standard-novel" | "epic";
}

const COVER_COLORS = [
  "#7c8bf5",
  "#0f3d3e",
  "#b5793a",
  "#9d7bff",
  "#2e7d4f",
  "#c0392b",
  "#0891b2",
  "#be123c",
];

function recommendMethodology(answers: TutorialAnswers): {
  templateId: string;
  name: string;
  reason: string;
  chapterCount: number;
} {
  const chapterCount =
    answers.scopeLength === "novella"
      ? 6
      : answers.scopeLength === "epic"
        ? 16
        : 10;

  if (answers.pacingStyle === "detailed-beats" || answers.genreFocus === "commercial") {
    return {
      templateId: "save-the-cat",
      name: "Save the Cat! (15-Beat Sheet)",
      reason:
        "Because you want tight commercial momentum or a beat-by-beat roadmap, Blake Snyder's 15-beat structure gives you every key catalyst, midpoint turn, B-story, and finale anchor.",
      chapterCount,
    };
  }

  if (answers.pacingStyle === "key-milestones" || answers.genreFocus === "mystery") {
    return {
      templateId: "seven-point",
      name: "Seven-Point Story Structure",
      reason:
        "Because your story hinges on major twists, revelations, and tentpole milestones, the Seven-Point method (Hook, Plot Turn 1, Pinch 1, Midpoint, Pinch 2, Plot Turn 2, Resolution) anchors your turning points while leaving breathing room between scenes.",
      chapterCount,
    };
  }

  if (answers.pacingStyle === "freeform" || answers.genreFocus === "discovery") {
    return {
      templateId: "custom",
      name: "Discovery / Custom 3-Act Skeleton",
      reason:
        "Because you prefer discovering the story as you write, this lightweight 3-beat compass sets up Act I, Act II, and Act III without locking you into rigid plot formulas.",
      chapterCount,
    };
  }

  return {
    templateId: "three-act",
    name: "Classic Three-Act Structure (12 Beats)",
    reason:
      "Because you value balanced dramatic arcs and character-driven progression, the Classic Three-Act scaffold gives you a time-tested Setup, Confrontation, and Resolution structure.",
    chapterCount,
  };
}

export function Projects() {
  const navigate = useNavigate();
  const {
    projects,
    projectStats,
    project: activeProject,
    loadProjects,
    openProject,
    createProjectWithScaffold,
    deleteProject,
  } = useProjectStore();

  const [wizardOpen, setWizardOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [wizardMode, setWizardMode] = useState<WizardMode>("tutorial");
  const [tutorialStep, setTutorialStep] = useState<1 | 2 | 3 | 4>(1);
  const [answers, setAnswers] = useState<TutorialAnswers>({
    genreFocus: "commercial",
    pacingStyle: "classic-acts",
    scopeLength: "standard-novel",
  });

  // Shared new-project fields
  const [title, setTitle] = useState("");
  const [premiseNote, setPremiseNote] = useState("");
  const [coverColor, setCoverColor] = useState(COVER_COLORS[0]!);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>("three-act");
  const [chapterCount, setChapterCount] = useState<number>(6);
  const [customChapterList, setCustomChapterList] = useState<string>(
    "Chapter One — Opening\nChapter Two — Rising Action\nChapter Three — Turning Point",
  );
  const [useCustomChapterNames, setUseCustomChapterNames] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    void loadProjects();
  }, [loadProjects]);

  const recommendation = useMemo(() => recommendMethodology(answers), [answers]);

  const openWizard = () => {
    setTitle("");
    setPremiseNote("");
    setCoverColor(COVER_COLORS[0]!);
    setWizardMode("tutorial");
    setTutorialStep(1);
    setSelectedTemplateId("three-act");
    setChapterCount(6);
    setUseCustomChapterNames(false);
    setWizardOpen(true);
  };

  const switchToManual = () => {
    setWizardMode("manual");
  };

  const applyRecommendationToForm = () => {
    setSelectedTemplateId(recommendation.templateId);
    setChapterCount(recommendation.chapterCount);
    setTutorialStep(4);
  };

  const handleCreateProject = async () => {
    if (!title.trim()) {
      toast.error("Please enter a title for your project.");
      return;
    }
    setCreating(true);
    try {
      const chapterTitles = useCustomChapterNames
        ? customChapterList
            .split("\n")
            .map((s) => s.trim())
            .filter(Boolean)
        : undefined;
      const created = await createProjectWithScaffold({
        title: title.trim(),
        coverColor,
        templateId: selectedTemplateId,
        ...(chapterTitles && chapterTitles.length > 0
          ? { chapterTitles }
          : { chapterCount }),
        ...(premiseNote.trim() ? { premiseNote: premiseNote.trim() } : {}),
      });
      toast.success(`Created project "${created.title}"`);
      setWizardOpen(false);
      navigate("/");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to create project");
    } finally {
      setCreating(false);
    }
  };

  const handleOpenProject = async (id: string) => {
    await openProject(id);
    const opened = useProjectStore.getState().project;
    toast.info(`Opened "${opened?.title ?? "Project"}"`);
    navigate("/");
  };

  const handleDeleteProject = async (id: string) => {
    const target = projects.find((p) => p.id === id);
    await deleteProject(id);
    setConfirmDeleteId(null);
    toast.info(`Deleted "${target?.title ?? "Project"}"`);
  };

  return (
    <div className="ps-page-container">
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          marginBottom: 20,
          gap: 16,
        }}
      >
        <div>
          <h1 className="heading">Projects</h1>
          <p className="muted">
            Switch between manuscripts, start a guided story template, or manage existing projects.
          </p>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <Button variant="secondary" onClick={() => setImportOpen(true)}>
            📥 Import from File
          </Button>
          <Button variant="primary" onClick={openWizard}>
            + New project
          </Button>
        </div>
      </div>

      {projects.length === 0 ? (
        <EmptyState
          icon="📚"
          title="No projects yet"
          description="Start a new manuscript with our guided structure tutorial or build a skeleton manually."
          action={
            <Button variant="primary" onClick={openWizard}>
              + New project
            </Button>
          }
        />
      ) : (
        <div className="ps-projects-grid">
          {projects.map((p) => {
            const isActive = activeProject?.id === p.id;
            const stats = projectStats[p.id] ?? { wordCount: 0, chapterCount: 0 };
            return (
              <div
                key={p.id}
                className={`ps-project-card${isActive ? " is-active" : ""}`}
                onClick={() => void handleOpenProject(p.id)}
              >
                <div
                  className="ps-project-cover"
                  style={{ background: p.cover?.color || "var(--ps-accent)" }}
                />
                <div className="ps-project-body">
                  <div className="ps-project-top">
                    <div className="ps-project-title">{p.title}</div>
                    {isActive ? (
                      <Badge variant="success">Active</Badge>
                    ) : (
                      <Badge variant="neutral">Manuscript</Badge>
                    )}
                  </div>
                  <div className="ps-project-meta">
                    {stats.chapterCount} chapter{stats.chapterCount === 1 ? "" : "s"} ·{" "}
                    {stats.wordCount.toLocaleString()} words · Updated{" "}
                    {new Date(p.updatedAt).toLocaleDateString()}
                  </div>
                  <div
                    className="ps-project-actions"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <Button
                      variant={isActive ? "secondary" : "primary"}
                      size="sm"
                      onClick={() => void handleOpenProject(p.id)}
                    >
                      {isActive ? "Continue Writing" : "Open Project"}
                    </Button>
                    <Button
                      variant="danger"
                      size="sm"
                      onClick={() => setConfirmDeleteId(p.id)}
                    >
                      Delete
                    </Button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {confirmDeleteId && (
        <Modal
          open={confirmDeleteId !== null}
          title="Delete Project"
          onClose={() => setConfirmDeleteId(null)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setConfirmDeleteId(null)}>
                Cancel
              </Button>
              <Button
                variant="danger"
                onClick={() => void handleDeleteProject(confirmDeleteId)}
              >
                Delete Permanently
              </Button>
            </>
          }
        >
          <p style={{ margin: 0 }}>
            Are you sure you want to delete{" "}
            <strong>
              {projects.find((p) => p.id === confirmDeleteId)?.title ?? "this project"}
            </strong>
            ? All chapters, characters, world items, and plot beats in this project will be removed.
          </p>
        </Modal>
      )}

      {wizardOpen && (
        <Modal
          open={wizardOpen}
          title={
            wizardMode === "tutorial"
              ? "New Project — Story Structure Tutorial"
              : "New Project — Manual Skeleton Builder"
          }
          onClose={() => setWizardOpen(false)}
          footer={
            wizardMode === "tutorial" && tutorialStep < 4 ? (
              <div style={{ display: "flex", width: "100%", justifyContent: "space-between", alignItems: "center" }}>
                <Button variant="ghost" size="sm" onClick={switchToManual}>
                  Skip Tutorial → Build Manually
                </Button>
                <div style={{ display: "flex", gap: 8 }}>
                  {tutorialStep > 1 && (
                    <Button
                      variant="secondary"
                      onClick={() => setTutorialStep((s) => (s - 1) as 1 | 2 | 3)}
                    >
                      ← Back
                    </Button>
                  )}
                  {tutorialStep < 3 ? (
                    <Button
                      variant="primary"
                      onClick={() => setTutorialStep((s) => (s + 1) as 2 | 3)}
                    >
                      Next Question →
                    </Button>
                  ) : (
                    <Button variant="primary" onClick={applyRecommendationToForm}>
                      See Recommended Template →
                    </Button>
                  )}
                </div>
              </div>
            ) : (
              <div style={{ display: "flex", width: "100%", justifyContent: "space-between", alignItems: "center" }}>
                {wizardMode === "manual" ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setWizardMode("tutorial");
                      setTutorialStep(1);
                    }}
                  >
                    ← Use Guided Tutorial
                  </Button>
                ) : (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setTutorialStep(3)}
                  >
                    ← Back to Questions
                  </Button>
                )}
                <div style={{ display: "flex", gap: 8 }}>
                  <Button variant="ghost" onClick={() => setWizardOpen(false)}>
                    Cancel
                  </Button>
                  <Button
                    variant="primary"
                    onClick={() => void handleCreateProject()}
                    disabled={creating}
                  >
                    {creating ? "Creating…" : "Create Project"}
                  </Button>
                </div>
              </div>
            )
          }
        >
          {wizardMode === "tutorial" && tutorialStep < 4 ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              <div className="ps-wizard-banner">
                <div>
                  <strong>Step {tutorialStep} of 3</strong> — Answer three quick questions about your story to find the best Act &amp; Beat methodology, or{" "}
                  <button
                    type="button"
                    className="wf__link"
                    onClick={switchToManual}
                  >
                    skip tutorial and build your skeleton manually
                  </button>
                  .
                </div>
              </div>

              {tutorialStep === 1 && (
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  <div style={{ fontWeight: 600, fontSize: 15 }}>
                    1. What kind of story and narrative drive are you writing?
                  </div>
                  {[
                    {
                      id: "commercial" as const,
                      title: "High-Concept / Genre Fiction (Sci-Fi, Fantasy, Thriller, Romance)",
                      desc: "Strong hook, clear external stakes, and propulsive scene-by-scene momentum.",
                    },
                    {
                      id: "character" as const,
                      title: "Character-Driven / Literary & Dramatic Fiction",
                      desc: "Deep internal transformation, relationship arcs, and classic dramatic structure.",
                    },
                    {
                      id: "mystery" as const,
                      title: "Mystery / Investigation / Twist-Driven Plot",
                      desc: "Built around major reveals, clues, midpoint reversals, and pressure pinches.",
                    },
                    {
                      id: "discovery" as const,
                      title: "Exploratory / Discovery Writing (Pantser)",
                      desc: "I start with a character or image and discover the plot as I write.",
                    },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      className={`ps-wizard-option${answers.genreFocus === opt.id ? " is-selected" : ""}`}
                      onClick={() => setAnswers((a) => ({ ...a, genreFocus: opt.id }))}
                    >
                      <div style={{ fontWeight: 600 }}>{opt.title}</div>
                      <div className="ps-settings-desc">{opt.desc}</div>
                    </button>
                  ))}
                </div>
              )}

              {tutorialStep === 2 && (
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  <div style={{ fontWeight: 600, fontSize: 15 }}>
                    2. How granular do you want your plot beat board to be?
                  </div>
                  {[
                    {
                      id: "detailed-beats" as const,
                      title: "Complete Beat Sheet (15 Beats — Save the Cat!)",
                      desc: "Map every key beat: Opening Image, Catalyst, Debate, B-Story, Midpoint, All Is Lost, Finale.",
                    },
                    {
                      id: "classic-acts" as const,
                      title: "Balanced Three-Act Arc (12 Beats — Three-Act Structure)",
                      desc: "Traditional Act I Setup, Act II Rising Action & Complications, Act III Climax & Resolution.",
                    },
                    {
                      id: "key-milestones" as const,
                      title: "Tentpole Hinges Only (7 Beats — Seven-Point Structure)",
                      desc: "Just the 7 essential structural hinges (Hook, Plot Turns, Pinches, Midpoint, Resolution).",
                    },
                    {
                      id: "freeform" as const,
                      title: "Minimal Compass (3 Act Anchors / Custom)",
                      desc: "Give me a clean 3-act skeleton so I can invent my own beats as the draft evolves.",
                    },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      className={`ps-wizard-option${answers.pacingStyle === opt.id ? " is-selected" : ""}`}
                      onClick={() => setAnswers((a) => ({ ...a, pacingStyle: opt.id }))}
                    >
                      <div style={{ fontWeight: 600 }}>{opt.title}</div>
                      <div className="ps-settings-desc">{opt.desc}</div>
                    </button>
                  ))}
                </div>
              )}

              {tutorialStep === 3 && (
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  <div style={{ fontWeight: 600, fontSize: 15 }}>
                    3. What is the target scope of this manuscript?
                  </div>
                  {[
                    {
                      id: "novella" as const,
                      title: "Short Fiction / Tight Novella (6 starter chapters)",
                      desc: "Focused cast, single main plotline, 20k–50k words.",
                    },
                    {
                      id: "standard-novel" as const,
                      title: "Standard Full-Length Novel (10 starter chapters)",
                      desc: "Main plot + subplots, 70k–100k words.",
                    },
                    {
                      id: "epic" as const,
                      title: "Epic / Multi-POV Novel (16 starter chapters)",
                      desc: "Expansive world-building, multiple viewpoints, 100k+ words.",
                    },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      className={`ps-wizard-option${answers.scopeLength === opt.id ? " is-selected" : ""}`}
                      onClick={() => setAnswers((a) => ({ ...a, scopeLength: opt.id }))}
                    >
                      <div style={{ fontWeight: 600 }}>{opt.title}</div>
                      <div className="ps-settings-desc">{opt.desc}</div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              {wizardMode === "tutorial" && (
                <div className="ps-wizard-recommendation">
                  <div style={{ fontSize: 12, textTransform: "uppercase", letterSpacing: "0.05em", color: "var(--ps-accent)", fontWeight: 700 }}>
                    Recommended Methodology
                  </div>
                  <div style={{ fontWeight: 700, fontSize: 16, marginTop: 2 }}>
                    {recommendation.name}
                  </div>
                  <p className="ps-settings-desc" style={{ marginTop: 4 }}>
                    {recommendation.reason}
                  </p>
                </div>
              )}

              <Input
                label="Project Title"
                placeholder="e.g. The Clockwork Meridian"
                value={title}
                autoFocus
                onChange={(e) => setTitle(e.target.value)}
              />

              <div className="ps-field">
                <span className="ps-field-label">Cover Accent Color</span>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  {COVER_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setCoverColor(c)}
                      style={{
                        width: 28,
                        height: 28,
                        borderRadius: 6,
                        background: c,
                        border: coverColor === c ? "2px solid var(--ps-text)" : "1px solid var(--ps-border)",
                        cursor: "pointer",
                      }}
                      title={c}
                    />
                  ))}
                </div>
              </div>

              <Select
                label="Act / Beat Methodology Template"
                value={selectedTemplateId}
                onChange={(e) => setSelectedTemplateId(e.target.value)}
                options={[
                  ...PLOT_TEMPLATES.map((t) => ({
                    value: t.id,
                    label: `${t.name} (${t.beats.length} beats)`,
                  })),
                  { value: "custom", label: "Custom / Discovery 3-Act Compass (3 beats)" },
                  { value: "none", label: "Blank Plot Board (0 beats — build from scratch)" },
                ]}
              />

              <div className="ps-field">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span className="ps-field-label">Chapter Skeleton</span>
                  <label style={{ fontSize: 12, display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
                    <input
                      type="checkbox"
                      checked={useCustomChapterNames}
                      onChange={(e) => setUseCustomChapterNames(e.target.checked)}
                    />
                    Define custom chapter titles
                  </label>
                </div>
                {useCustomChapterNames ? (
                  <textarea
                    className="ps-input"
                    rows={4}
                    placeholder="One chapter title per line…"
                    value={customChapterList}
                    onChange={(e) => setCustomChapterList(e.target.value)}
                  />
                ) : (
                  <Select
                    value={String(chapterCount)}
                    onChange={(e) => setChapterCount(Number(e.target.value))}
                    options={[1, 3, 5, 6, 8, 10, 12, 16, 20, 24].map((n) => ({
                      value: String(n),
                      label: `${n} starter chapter${n === 1 ? "" : "s"}`,
                    }))}
                  />
                )}
              </div>

              <div className="ps-field">
                <span className="ps-field-label">Story Premise / Logline (optional)</span>
                <textarea
                  className="ps-input"
                  rows={3}
                  placeholder="A brief summary of your protagonist, conflict, or core idea (saved as a pinned project note)…"
                  value={premiseNote}
                  onChange={(e) => setPremiseNote(e.target.value)}
                />
              </div>
            </div>
          )}
        </Modal>
      )}
      <ImportDialog
        open={importOpen}
        onClose={() => setImportOpen(false)}
        defaultMode="new-project"
      />
    </div>
  );
}
