/**
 * Seed script for PubScript.
 *
 * Creates a self-contained demo project — "The Glass Harbor" — so every later
 * chunk has something concrete to show: a book with three chapters of real
 * prose, four linked characters, one world location, and a six-node story
 * board. Idempotent: re-running it leaves the existing demo untouched.
 *
 * Usage:
 *   pnpm --filter server seed
 *
 * The demo is owned by the bootstrap admin user (created by `ensureAdmin` on
 * first boot, or by `PUBSCRIPT_ADMIN_EMAIL` / `PUBSCRIPT_ADMIN_PASSWORD`).
 */
import { ulid } from "ulid";
import { openDb } from "./db.js";
import { ensureAdmin } from "./db.js";
import { hashPassword } from "./auth.js";
import { entityToRow } from "./mapping.js";
import type { Character, WorldItem, Board } from "@pubscript/core";

const DEMO_TITLE = "The Glass Harbor";

/** A single ProseMirror paragraph. */
function para(text: string) {
  return { type: "paragraph", content: [{ type: "text", text }] };
}

/** Build a ProseMirror doc from an array of paragraphs. */
function doc(paras: string[]) {
  return { type: "doc", content: paras.map(para) };
}

/** Insert a chapter with real prose, returning its id. */
function addChapter(db: any, bookId: string, projectId: string, title: string, paras: string[]): string {
  const id = ulid();
  const t = new Date().toISOString();
  db.prepare(
    "INSERT INTO chapters (id, book_id, project_id, title, doc, rev, ord, updated_at) " +
      "VALUES (?, ?, ?, ?, ?, 0, ?, ?)",
  ).run(id, bookId, projectId, title, JSON.stringify(doc(paras)), paras.length, t);
  return id;
}

/** Upsert a character entity. */
function addCharacter(db: any, projectId: string, c: Character): void {
  const row = entityToRow(c);
  const t = new Date().toISOString();
  db.prepare(
    `INSERT INTO entities (id, project_id, kind, name, fields, created_at, updated_at) ` +
      "VALUES (?, ?, ?, ?, ?, ?, ?) " +
      "ON CONFLICT(project_id, kind, id) DO UPDATE SET " +
      "name = excluded.name, fields = excluded.fields, updated_at = excluded.updated_at",
  ).run(row.id, projectId, row.kind, row.name, row.fields, t, t);
}

/** Upsert a world location entity. */
function addWorld(db: any, projectId: string, w: WorldItem): void {
  const row = entityToRow(w);
  const t = new Date().toISOString();
  db.prepare(
    `INSERT INTO entities (id, project_id, kind, name, fields, created_at, updated_at) ` +
      "VALUES (?, ?, ?, ?, ?, ?, ?) " +
      "ON CONFLICT(project_id, kind, id) DO UPDATE SET " +
      "name = excluded.name, fields = excluded.fields, updated_at = excluded.updated_at",
  ).run(row.id, projectId, row.kind, row.name, row.fields, t, t);
}

/** Upsert the story board with six nodes. */
function addBoard(db: any, projectId: string, board: Board): void {
  const t = new Date().toISOString();
  db.prepare(
    `INSERT INTO boards (id, project_id, nodes, edges, updated_at) VALUES (?, ?, ?, ?, ?) ` +
      "ON CONFLICT(id) DO UPDATE SET " +
      "project_id = excluded.project_id, nodes = excluded.nodes, " +
      "edges = excluded.edges, updated_at = excluded.updated_at",
  ).run(board.id, projectId, JSON.stringify(board.nodes), JSON.stringify(board.edges), t);
}

/** Upsert a single plot beat. */
function addBeat(
  db: any,
  projectId: string,
  beat: {
    id: string;
    title: string;
    body: string;
    act: number;
    type: string;
    order: number;
    chapterId?: string;
    entityIds?: string[];
  },
): void {
  const t = new Date().toISOString();
  db.prepare(
    `INSERT INTO plot_beats (id, project_id, title, body, act, type, beat_order, chapter_id, entity_ids, created_at, updated_at) ` +
      "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) " +
      "ON CONFLICT(project_id, id) DO UPDATE SET " +
      "title = excluded.title, body = excluded.body, act = excluded.act, type = excluded.type, " +
      "beat_order = excluded.beat_order, chapter_id = excluded.chapter_id, " +
      "entity_ids = excluded.entity_ids, updated_at = excluded.updated_at",
  ).run(
    beat.id,
    projectId,
    beat.title,
    beat.body,
    beat.act,
    beat.type,
    beat.order,
    beat.chapterId ?? null,
    JSON.stringify(beat.entityIds ?? []),
    t,
    t,
  );
}

/**
 * Seed a set of admin users from env (CHUNK #10).
 *
 * `PUBSCRIPT_SEED_ADMIN_USERS` is a JSON array of
 * `{ email, password, displayName }` objects. Idempotent: an admin with a
 * matching email is left untouched. Passwords must be at least 8 characters.
 */
async function seedAdmins(db: any, hashPassword: (pw: string) => Promise<string>): Promise<void> {
  const raw = process.env.PUBSCRIPT_SEED_ADMIN_USERS;
  if (!raw) return;

  let admins: Array<{ email: string; password: string; displayName: string }>;
  try {
    admins = JSON.parse(raw);
  } catch {
    throw new Error("seed: PUBSCRIPT_SEED_ADMIN_USERS is not valid JSON");
  }
  if (!Array.isArray(admins)) {
    throw new Error("seed: PUBSCRIPT_SEED_ADMIN_USERS must be a JSON array");
  }

  for (const a of admins) {
    const email = a.email?.toLowerCase();
    const password = a.password ?? "";
    const displayName = a.displayName ?? email?.split("@")[0] ?? "Admin";
    if (!email || password.length < 8) {
      throw new Error(`seed: skipping invalid admin entry (email=${email}, password too short)`);
    }

    const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(email) as
      | { id: string }
      | undefined;
    if (existing) continue;

    const id = ulid();
    const now = new Date().toISOString();
    const passHash = await hashPassword(password);
    db.prepare(
      "INSERT INTO users (id, email, pass_hash, display_name, role, disabled, created_at) " +
        "VALUES (?, ?, ?, ?, 'admin', 0, ?)",
    ).run(id, email, passHash, displayName, now);
    db.prepare(
      "INSERT INTO audit (id, at, user_id, action, detail) VALUES (?, ?, ?, 'admin.seed', ?)",
    ).run(ulid(), now, id, JSON.stringify({ email }));
    console.log(`seed: created admin ${displayName} <${email}> (id ${id})`);
  }
}

async function main(): Promise<void> {
  const db = openDb();

  // Ensure an admin owner exists (idempotent).
  await ensureAdmin(db, hashPassword);

  // Seed any additional admin users from PUBSCRIPT_SEED_ADMIN_USERS (CHUNK #10).
  await seedAdmins(db, hashPassword);
  const owner = db.prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1").get() as { id: string };
  if (!owner) throw new Error("seed: no admin user to own the demo project");

  // Idempotent: skip if the demo already exists.
  const existing = db.prepare("SELECT id FROM projects WHERE title = ?").get(DEMO_TITLE) as
    | { id: string }
    | undefined;
  if (existing) {
    console.log(`seed: "${DEMO_TITLE}" already exists (id ${existing.id}); leaving it untouched.`);
    db.close();
    return;
  }

  const t = new Date().toISOString();
  const projectId = ulid();

  // Project.
  db.prepare(
    "INSERT INTO projects (id, owner_id, title, settings, cover, created_at, updated_at) VALUES (?, ?, ?, '{}', ?, ?, ?)",
  ).run(projectId, owner.id, DEMO_TITLE, JSON.stringify({ color: "#0f3d3e", emoji: "🌊" }), t, t);

  // Book.
  const bookId = ulid();
  db.prepare("INSERT INTO books (id, project_id, title, ord) VALUES (?, ?, ?, 0)").run(bookId, projectId, DEMO_TITLE);

  // Three chapters of real prose.
  addChapter(
    db,
    bookId,
    projectId,
    "Chapter One — The Arrival",
    [
      "The ferry that carried Mara Vell to the Glass Harbor left the mainland before dawn, and by the time it came to rest the sea had turned the color of a bruised plum.",
      "She pressed her palm against the cold window and watched the lighthouse appear out of the mist — a thin white line standing where the land gave up to the water.",
      "Three years since she had last seen it, and yet it seemed to have shrunk, or perhaps she had simply grown too large for the memory of it.",
      "The harbor master waited for her on the quay, wrapped in oilskin against a wind that did not so much blow as insist. He did not wave. He never waved.",
      '"You came," he said, as if to say he had not expected her, and had been wrong about it all morning.',
      '"The light is failing," he added. "We have had three nights without it. The fish are turning away."',
    ],
  );

  addChapter(
    db,
    bookId,
    projectId,
    "Chapter Two — The Storm",
    [
      "The storm arrived on the second night, and it came the way everything at the Glass Harbor came — without apology and without warning.",
      "Mara climbed the one hundred and fourteen steps to the lamp, each one slick with salt spray, and found that the mechanism had seized with the same stubborn rust that had seized everything else on this rock.",
      "She worked through the small hours with a wrench and her own two hands, coaxing the gears until at last the great beam swung free and threw its light out across the black water.",
      "Below her, in the harbor, the boats threw their lines and danced on them, and she thought of all the sailors who had been lost here when the light was dead.",
      '"Four ships in ten years," said a voice behind her. It was Old Fen, the hermit, half-frozen and grinning as if the storm were a joke only he understood.',
      '"They did not die because the light failed," Fen said. "They died because they forgot that someone had to keep it."',
    ],
  );

  addChapter(
    db,
    bookId,
    projectId,
    "Chapter Three — The Glass in the Dark",
    [
      "In the morning the sea lay flat and exhausted, strewn with the kelp and driftwood the storm had disgorged.",
      "Mara walked the shoreline and found, half-buried in the wrack, a shard of glass the size of her palm — but the glass was warm, and it held inside it a light that did not belong to the rising sun.",
      "This was the secret the Glass Harbor had kept for a hundred years: the light of the lighthouse was not made, it was mined — drawn up from the deep in shards of living glass that only a keeper knew how to kindle.",
      "She understood then why the old keeper had never waved, and why he had never left. Some duties are not chosen. They are inherited, like the tide.",
      "When Tomas Reed returned from his rounds that evening, he found Mara at the lamp, her hands on the warm glass, and he stopped in the doorway with the old grief on his face.",
      '"I can teach you," he said. "If you want it. No one has ever wanted it before."',
      "Mara looked out at the water, at the fragile line of the quay, at the little lights of the town that had welcomed her without asking why she had come.",
      '"I want it," she said, and the light answered for her.',
    ],
  );

  // Four linked characters.
  addCharacter(db, projectId, {
    id: "char-mara-vell",
    projectId,
    name: "Mara Vell",
    role: "The New Keeper",
    bio: "A cartographer who returned to the Glass Harbor she fled three years ago, carrying a grief she has never named. Precise, stubborn, and quietly afraid of being needed.",
    appearance: "Late thirties, salt-short hair, salt-calloused hands, a scar through one eyebrow from a rigging line she did not remember cutting herself on.",
    voice: "Dry, understated, speaks like someone counting the cost of every word.",
    relationships: [
      { targetId: "char-tomas-reed", kind: "family", note: "Uncle; the keeper before her." },
      { targetId: "char-old-fen", kind: "mentor", note: "Taught her to swim in waters too cold for children." },
    ],
    arc: "From someone running from duty to someone who chooses to keep the light.",
    status: "active",
    tags: ["protagonist", "keeper"],
  });

  addCharacter(db, projectId, {
    id: "char-tomas-reed",
    projectId,
    name: "Tomas Reed",
    role: "The Harbor Master",
    bio: "The keeper of the quay and the keeper of the light before Mara. Carries the old grief of a storm he could not save. Does not wave because he believes grief is a full-time job.",
    appearance: "Sixties, weathered like driftwood, one leg that aches before a storm.",
    voice: "Few words. Speaks in the short sentences of a man who has learned words are expensive.",
    relationships: [
      { targetId: "char-mara-vell", kind: "family", note: "Niece; the keeper he is training." },
      { targetId: "char-old-fen", kind: "ally", note: "Oldest friend and only confidant." },
    ],
    arc: "From guarding a secret alone to trusting someone to inherit it.",
    status: "active",
    tags: ["mentor", "keeper"],
  });

  addCharacter(db, projectId, {
    id: "char-iris-kade",
    projectId,
    name: "Iris Kade",
    role: "The Smuggler",
    bio: "Runs the supply boat between the harbor and the mainland, carrying glass as carefully as she carries secrets. Witty, generous, and impossible to trust with a straight face.",
    appearance: "Forties, sun-leathered, a silver ring through each ear, always barefoot even in winter.",
    voice: "Fast, warm, teasing. Lies beautifully and enjoys it.",
    relationships: [
      { targetId: "char-mara-vell", kind: "ally", note: "Funds the lighthouse quietly; becomes Mara's ally on the mainland." },
      { targetId: "char-tomas-reed", kind: "rival", note: "Clashes over how to keep the harbor alive." },
    ],
    arc: "From a self-interested survivor to someone with a place to belong.",
    status: "active",
    tags: ["ally", "rival"],
  });

  addCharacter(db, projectId, {
    id: "char-old-fen",
    projectId,
    name: "Old Fen",
    role: "The Hermit",
    bio: "Lives in a cottage where the land gives up to the water. Has seen four ships lost and never once said how he knew it was coming. Everyone fears him and loves him in the same breath.",
    appearance: "Ageless, thin, eyes the pale gray of the sea before a storm.",
    voice: "Speaks in riddles that turn out to be warnings. Grins at the wrong moments.",
    relationships: [
      { targetId: "char-mara-vell", kind: "mentor", note: "The child he taught to swim; the keeper he is guiding." },
      { targetId: "char-tomas-reed", kind: "ally", note: "Oldest friend; the only one who understands him." },
    ],
    arc: "From keeper of impossible knowledge to the one who finally tells the truth.",
    status: "active",
    tags: ["mysterious", "hermit"],
  });

  // One world location.
  addWorld(db, projectId, {
    id: "world-glass-harbor",
    projectId,
    kind: "location",
    name: "The Glass Harbor",
    fields: {
      kind: "location",
      description:
        "A fishing village on a wind-battered rock at the edge of the mainland shelf, lit by a lighthouse whose beam is fed by shards of living glass drawn from the deep.",
      population: "Under two hundred",
      economy: "Fishing, and the quiet, illegal trade in harbor-glass that keeps the light alive.",
      notable:
        "The Lighthouse (one hundred and fourteen steps to the lamp) · The Quay (where Tomas waits and Iris unloads her cargo) · The Wrack Line (where the sea deposits what the storm has taken).",
    },
  });

  // Story board with six nodes.
  addBoard(db, projectId, {
    id: "board-story",
    projectId,
    nodes: [
      { id: "n1", type: "note", position: { x: 80, y: 120 }, data: { text: "Mara arrives at the harbor" } },
      { id: "n2", type: "note", position: { x: 320, y: 120 }, data: { text: "The light is failing" } },
      { id: "n3", type: "note", position: { x: 560, y: 120 }, data: { text: "The storm arrives" } },
      { id: "n4", type: "note", position: { x: 800, y: 120 }, data: { text: "Mara saves the light" } },
      { id: "n5", type: "note", position: { x: 320, y: 320 }, data: { text: "The secret of the glass" } },
      { id: "n6", type: "note", position: { x: 560, y: 320 }, data: { text: "Mara chooses the duty" } },
    ],
    edges: [
      { id: "e1", source: "n1", target: "n2", type: "leads-to" },
      { id: "e2", source: "n2", target: "n3", type: "leads-to" },
      { id: "e3", source: "n3", target: "n4", type: "leads-to" },
      { id: "e4", source: "n4", target: "n5", type: "causes" },
      { id: "e5", source: "n5", target: "n6", type: "leads-to" },
    ],
  });

  // Plot beats across three acts.
  const c1 = "c1";
  const c2 = "c2";
  const c3 = "c3";
  addBeat(db, projectId, { id: "b1", title: "Mara arrives", body: "The ferry carries Mara Vell to the Glass Harbor before dawn.", act: 1, type: "event", order: 0, chapterId: c1 });
  addBeat(db, projectId, { id: "b2", title: "The failing light", body: "Three nights without the beam; the fish are turning away.", act: 1, type: "event", order: 1, chapterId: c1 });
  addBeat(db, projectId, { id: "b3", title: "The old keeper's silence", body: "Tomas never waves. Mara senses a grief she is not yet allowed to understand.", act: 1, type: "foreshadow", order: 2, chapterId: c1 });
  addBeat(db, projectId, { id: "b4", title: "The storm", body: "The storm arrives on the second night, without apology.", act: 2, type: "turn", order: 0, chapterId: c2 });
  addBeat(db, projectId, { id: "b5", title: "Mara climbs the lamp", body: "One hundred and fourteen steps; she coaxes the seized gears back to life.", act: 2, type: "event", order: 1, chapterId: c2 });
  addBeat(db, projectId, { id: "b6", title: "Fen's warning", body: "They died because they forgot that someone had to keep the light.", act: 2, type: "reveal", order: 2, chapterId: c2 });
  addBeat(db, projectId, { id: "b7", title: "The glass in the dark", body: "A shard of living glass — the light is mined, not made.", act: 2, type: "reveal", order: 3, chapterId: c3 });
  addBeat(db, projectId, { id: "b8", title: "The inherited duty", body: "The old keeper never waved, never left. Some duties are inherited, like the tide.", act: 3, type: "turn", order: 0, chapterId: c3 });
  addBeat(db, projectId, { id: "b9", title: "Mara chooses the light", body: "I want it. She accepts the keepership Tomas is offering.", act: 3, type: "climax", order: 1, chapterId: c3 });
  addBeat(db, projectId, { id: "b10", title: "The light answers", body: "The beam sweeps out across the black water. The harbor is kept.", act: 3, type: "resolution", order: 2, chapterId: c3 });

  console.log(`seed: created demo project "${DEMO_TITLE}" (id ${projectId})`);
  console.log(`seed:   1 book, 3 chapters, 4 characters, 1 world location, 1 board, 10 plot beats`);
  console.log(`seed:   owner: ${owner.id}`);
  console.log(`seed:   login with PUBSCRIPT_ADMIN_EMAIL=${process.env.PUBSCRIPT_ADMIN_EMAIL ?? "admin@pubscript.local"}`);
  db.close();
}

main().catch((err) => {
  console.error("seed failed:", err);
  process.exit(1);
});
