import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import {
  emptySettings,
  parseChallengeSettings,
  record,
} from "./challenge-settings";
import {
  parseGamificationInput,
  parsePrizeInput,
  webpDimensions,
} from "./gamifications";

type Ctx = Context<{ Bindings: Env }>;
type Admin =
  | { ok: true; principal: { user_public_id: string } }
  | { ok: false; response: Response };
type Challenge = {
  id: number;
  company_id: number;
  public_id: string;
  status: string;
};
type Draft = {
  document_json: string;
  revision: string;
  published_revision: string | null;
};
const fail = (message: string) => {
  throw new Error(message);
};
const text = (value: unknown, limit = 160) =>
  typeof value === "string" && value.trim().length <= limit
    ? value.trim()
    : fail("Texto no válido.");

export function registerAdminRoutes(
  app: Hono<{ Bindings: Env }>,
  requireAdmin: (c: Ctx) => Promise<Admin>,
) {
  app.use(
    "/superuser/*",
    bodyLimit({
      maxSize: 8 * 1024 * 1024,
      onError: (c) =>
        c.json({ error: "La solicitud supera el tamaño permitido." }, 413),
    }),
  );
  const prefix = "/superuser/gamifications/:gamificationPublicId";
  async function access(c: Ctx) {
    const auth = await requireAdmin(c);
    if (!auth.ok) return auth;
    const challenge = await c.env.DB.prepare(
      "SELECT * FROM gamifications WHERE public_id=?",
    )
      .bind(c.req.param("gamificationPublicId"))
      .first<Challenge>();
    return challenge
      ? { ...auth, challenge }
      : {
          ok: false as const,
          response: c.json({ error: "Reto no encontrado." }, 404),
        };
  }
  async function company(c: Ctx) {
    const auth = await requireAdmin(c);
    if (!auth.ok) return auth;
    const row = await c.env.DB.prepare(
      "SELECT id FROM companies WHERE public_id=?",
    )
      .bind(c.req.param("companyPublicId"))
      .first<{ id: number }>();
    return row
      ? { ok: true as const, id: row.id }
      : {
          ok: false as const,
          response: c.json({ error: "Empresa no encontrada." }, 404),
        };
  }
  app.get("/superuser/companies", async (c) => {
    const auth = await requireAdmin(c);
    if (!auth.ok) return auth.response;
    const { results } = await c.env.DB.prepare(
      `SELECT c.public_id, c.name, (SELECT email FROM users WHERE company_id=c.id AND role='company' LIMIT 1) AS email,
      (SELECT COUNT(*) FROM participants WHERE company_id=c.id) AS people,
      (SELECT public_id FROM gamifications WHERE company_id=c.id ORDER BY status='active' DESC, start_at DESC,id DESC LIMIT 1) AS challengeId,
      (SELECT title FROM gamifications WHERE public_id=(SELECT public_id FROM gamifications WHERE company_id=c.id ORDER BY status='active' DESC,start_at DESC,id DESC LIMIT 1)) AS challengeTitle,
      (SELECT status FROM gamifications WHERE public_id=(SELECT public_id FROM gamifications WHERE company_id=c.id ORDER BY status='active' DESC,start_at DESC,id DESC LIMIT 1)) AS challengeStatus,
      (SELECT s.settings_json FROM challenge_settings s JOIN gamifications g ON g.id=s.gamification_id WHERE g.company_id=c.id ORDER BY g.status='active' DESC,g.start_at DESC,g.id DESC LIMIT 1) AS settingsJson,
      (SELECT end_at FROM gamifications WHERE company_id=c.id ORDER BY status='active' DESC,start_at DESC,id DESC LIMIT 1) AS endAt,
      (SELECT MAX(published_at) FROM data_updates u JOIN gamifications g ON g.id=u.gamification_id WHERE g.company_id=c.id AND u.status='published') AS lastUpload
      FROM companies c ORDER BY c.name`,
    ).all();
    return c.json({
      companies: results.map((raw: unknown) => {
        const row = raw as Record<string, unknown>;
        const { settingsJson, ...visible } = row;
        const days = settingsJson
          ? parseChallengeSettings(JSON.parse(String(settingsJson))).updateDays
          : [];
        let nextUpload: string | null = null;
        if (row["challengeStatus"] === "active")
          for (let offset = 0; offset <= 7; offset++) {
            const date = new Date();
            date.setUTCDate(date.getUTCDate() + offset);
            const key = date.toISOString().slice(0, 10);
            if (
              days.includes(date.getUTCDay() || 7) &&
              key <= String(row["endAt"]) &&
              key !== String(row["lastUpload"]).slice(0, 10)
            ) {
              nextUpload = key;
              break;
            }
          }
        return { ...visible, nextUpload };
      }),
    });
  });
  app.get("/superuser/companies/:companyPublicId/teams", async (c) => {
    const a = await company(c);
    if (!a.ok) return a.response;
    return c.json({
      teams: (
        await c.env.DB.prepare(
          "SELECT public_id AS id,name,color,image_key AS imageKey FROM company_teams WHERE company_id=? ORDER BY name",
        )
          .bind(a.id)
          .all()
      ).results,
    });
  });
  app.put("/superuser/companies/:companyPublicId/teams/:teamId", async (c) => {
    const a = await company(c);
    if (!a.ok) return a.response;
    const body = record(await c.req.json().catch(() => null));
    if (
      !body ||
      typeof body["name"] !== "string" ||
      !body["name"].trim() ||
      body["name"].length > 80 ||
      typeof body["color"] !== "string" ||
      !/^#[a-f0-9]{6}$/i.test(body["color"])
    )
      return c.json({ error: "Nombre o color no válido." }, 400);
    const id = c.req.param("teamId");
    const imageKey=body['imageKey']??null;
    if(imageKey!==null && (typeof imageKey!=='string' || !(await c.env.DB.prepare('SELECT 1 FROM admin_media m JOIN gamifications g ON g.id=m.gamification_id WHERE m.object_key=? AND g.company_id=?').bind(imageKey,a.id).first()))) return c.json({error:'Imagen de equipo no válida.'},400);
    const existing = await c.env.DB.prepare(
      "SELECT company_id FROM company_teams WHERE public_id=?",
    )
      .bind(id)
      .first<{ company_id: number }>();
    if (existing && existing.company_id !== a.id)
      return c.json({ error: "Equipo no encontrado." }, 404);
    try {
      await c.env.DB.batch([
        c.env.DB.prepare(
          "INSERT INTO company_teams(public_id,company_id,name,color,image_key) VALUES(?,?,?,?,?) ON CONFLICT(public_id) DO UPDATE SET name=excluded.name,color=excluded.color,image_key=excluded.image_key",
        ).bind(id, a.id, body["name"].trim(), body["color"],imageKey),
        c.env.DB.prepare(
          "UPDATE challenge_members SET zone=? WHERE team_id=?",
        ).bind(body["name"].trim(), id),
        c.env.DB.prepare(
          "UPDATE challenge_settings SET revision=? WHERE gamification_id IN (SELECT id FROM gamifications WHERE company_id=?)",
        ).bind(crypto.randomUUID(), a.id),
      ]);
    } catch {
      return c.json({ error: "Ya existe un equipo con ese nombre." }, 409);
    }
    return c.json({ ok: true });
  });
  app.get("/superuser/companies/:companyPublicId/import-profile", async (c) => {
    const a = await company(c);
    if (!a.ok) return a.response;
    const profile = await c.env.DB.prepare(
      "SELECT columns_json FROM company_import_profiles WHERE company_id=?",
    )
      .bind(a.id)
      .first<{ columns_json: string }>();
    return c.json({ columns: profile ? JSON.parse(profile.columns_json) : {} });
  });
  app.put("/superuser/companies/:companyPublicId/import-profile", async (c) => {
    const a = await company(c);
    if (!a.ok) return a.response;
    const body = record(await c.req.json().catch(() => null));
    const columns = record(body?.["columns"]);
    if (
      !columns ||
      Object.keys(columns).length > 80 ||
      Object.entries(columns).some(
        ([k, v]) =>
          !k || k.length > 80 || typeof v !== "string" || v.length > 80,
      )
    )
      return c.json({ error: "Mapeo no válido." }, 400);
    await c.env.DB.prepare(
      "INSERT INTO company_import_profiles(company_id,columns_json) VALUES(?,?) ON CONFLICT(company_id) DO UPDATE SET columns_json=excluded.columns_json",
    )
      .bind(a.id, JSON.stringify(columns))
      .run();
    return c.json({ ok: true });
  });
  app.post("/superuser/companies/:companyPublicId/access-code", async (c) => {
    const a = await company(c);
    if (!a.ok) return a.response;
    const code = Array.from(crypto.getRandomValues(new Uint8Array(20)), (b) =>
      b.toString(16).padStart(2, "0"),
    ).join("");
    const bytes = new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(code)),
    );
    const hash = btoa(String.fromCharCode(...bytes))
      .replaceAll("+", "-")
      .replaceAll("/", "_")
      .replaceAll("=", "");
    await c.env.DB.batch([
      c.env.DB.prepare(
        "UPDATE users SET access_code_hash=? WHERE company_id=? AND role='company'",
      ).bind(hash, a.id),
      c.env.DB.prepare(
        "INSERT INTO company_session_revisions(company_id,revision) VALUES(?,?) ON CONFLICT(company_id) DO UPDATE SET revision=excluded.revision",
      ).bind(a.id, crypto.randomUUID()),
    ]);
    c.header("Cache-Control", "no-store");
    return c.json({ accessCode: code });
  });
  app.get(`${prefix}/configuration-draft`, async (c) => {
    const a = await access(c);
    if (!a.ok) return a.response;
    let draft = await c.env.DB.prepare(
      "SELECT * FROM configuration_drafts WHERE gamification_id=?",
    )
      .bind(a.challenge.id)
      .first<Draft>();
    if (!draft) {
      const g = await c.env.DB.prepare("SELECT * FROM gamifications WHERE id=?")
        .bind(a.challenge.id)
        .first<Record<string, unknown>>();
      const saved = await c.env.DB.prepare(
        "SELECT settings_json FROM challenge_settings WHERE gamification_id=?",
      )
        .bind(a.challenge.id)
        .first<{ settings_json: string }>();
      const prizes = (
        await c.env.DB.prepare(
          "SELECT * FROM prizes WHERE gamification_id=? ORDER BY sort_order,id",
        )
          .bind(a.challenge.id)
          .all<Record<string, unknown>>()
      ).results;
      const document = {
        general: {
          title: g!["title"],
          description: g!["description"],
          startAt: g!["start_at"],
          endAt: g!["end_at"],
          goal:
            g!["goal_value"] == null
              ? null
              : String(
                  Number(g!["goal_value"]) /
                    10 ** Number(g!["value_precision"]),
                ),
          goalUnit: g!["goal_unit"],
          valuePrecision: g!["value_precision"],
          rankingUnit: g!["ranking_unit"],
          tvEnabled: g!["tv_enabled"] === 1,
        },
        coverKey: g!["image_key"],
        settings: parseChallengeSettings(
          saved ? JSON.parse(saved.settings_json) : emptySettings,
        ),
        prizes: prizes.map((p: Record<string, unknown>) => ({
          publicId: p["public_id"],
          name: p["name"],
          kind: p["kind"],
          description: p["description"],
          parameter: p["parameter"],
          rankingPosition: p["ranking_position"],
          estimatedValue:
            p["estimated_value_cents"] == null
              ? null
              : Number(p["estimated_value_cents"]) / 100,
          pictureKey: p["picture_key"],
        })),
      };
      await c.env.DB.prepare(
        "INSERT OR IGNORE INTO configuration_drafts(gamification_id,document_json,revision) VALUES(?,?,?)",
      )
        .bind(a.challenge.id, JSON.stringify(document), crypto.randomUUID())
        .run();
      draft = await c.env.DB.prepare(
        "SELECT * FROM configuration_drafts WHERE gamification_id=?",
      )
        .bind(a.challenge.id)
        .first<Draft>();
    }
    return c.json({
      document: JSON.parse(draft!.document_json),
      revision: draft!.revision,
      publishedRevision: draft!.published_revision,
    });
  });
  app.put(`${prefix}/configuration-draft`, async (c) => {
    const a = await access(c);
    if (!a.ok) return a.response;
    const body = record(await c.req.json().catch(() => null));
    const doc = record(body?.["document"]);
    if (
      !doc ||
      typeof body?.["revision"] !== "string" ||
      JSON.stringify(doc).length > 180000
    )
      return c.json({ error: "Borrador no válido." }, 400);
    const revision = crypto.randomUUID();
    const result = await c.env.DB.prepare(
      "UPDATE configuration_drafts SET document_json=?,revision=?,updated_at=CURRENT_TIMESTAMP WHERE gamification_id=? AND revision=?",
    )
      .bind(JSON.stringify(doc), revision, a.challenge.id, body["revision"])
      .run();
    if (!result.meta.changes)
      return c.json(
        {
          error:
            "El borrador cambió en otra ventana. Recarga antes de guardar.",
        },
        409,
      );
    return c.json({ revision });
  });
  app.put(`${prefix}/draft-image`, async (c) => {
    const a = await access(c);
    if (!a.ok) return a.response;
    if (c.req.header("content-type") !== "image/webp")
      return c.json({ error: "Usa WebP." }, 415);
    const chunks: Uint8Array[] = [];
    let size = 0;
    if (!c.req.raw.body) return c.json({ error: "Falta la imagen." }, 400);
    const reader = c.req.raw.body.getReader();
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > 2 * 1024 * 1024) {
        await reader.cancel();
        return c.json({ error: "Máximo 2 MB." }, 413);
      }
      chunks.push(chunk.value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
    if (
      size < 12 ||
      String.fromCharCode(...bytes.slice(0, 4)) !== "RIFF" ||
      String.fromCharCode(...bytes.slice(8, 12)) !== "WEBP"
    )
      return c.json({ error: "WebP no válido." }, 415);
    const dimensions = webpDimensions(bytes);
    if (!dimensions || dimensions.width > 2400 || dimensions.height > 2400)
      return c.json({ error: "WebP no válido o mayor de 2400 px." }, 415);
    const key = `admin-media/${a.challenge.public_id}/${crypto.randomUUID()}.webp`;
    await c.env.MEDIA_BUCKET.put(key, bytes, {
      httpMetadata: { contentType: "image/webp" },
    });
    await c.env.DB.prepare(
      "INSERT INTO admin_media(object_key,gamification_id) VALUES(?,?)",
    )
      .bind(key, a.challenge.id)
      .run();
    return c.json({
      key,
      url: `${c.env.ASSET_BASE_URL.replace(/\/$/, "")}/${key}`,
    });
  });
  app.post(`${prefix}/publish-configuration`, async (c) => {
    const a = await access(c);
    if (!a.ok) return a.response;
    const body = record(await c.req.json().catch(() => null));
    const draft = await c.env.DB.prepare(
      "SELECT * FROM configuration_drafts WHERE gamification_id=?",
    )
      .bind(a.challenge.id)
      .first<Draft>();
    if (!draft || body?.["revision"] !== draft.revision)
      return c.json(
        { error: "El borrador cambió. Recarga antes de publicar." },
        409,
      );
    if (draft.revision === draft.published_revision)
      return c.json({ revision: draft.revision });
    try {
      const doc = record(JSON.parse(draft.document_json))!;
      const general = parseGamificationInput(doc["general"]);
      if (!general.ok) return c.json({ error: general.error }, 400);
      const settings = parseChallengeSettings(doc["settings"]);
      if (
        settings.missions.some(
          (m) => m.start < general.value.startAt || m.end > general.value.endAt,
        )
      )
        return c.json(
          { error: "Las misiones deben quedar dentro de las fechas del reto." },
          400,
        );
      if (
        settings.rankingMode !== "individual" &&
        a.challenge.status === "active" &&
        (await c.env.DB.prepare(
          "SELECT 1 FROM challenge_members WHERE gamification_id=? AND active=1 AND (team_id IS NULL OR zone='') LIMIT 1",
        )
          .bind(a.challenge.id)
          .first())
      )
        return c.json(
          { error: "Asigna equipo a todos los participantes activos." },
          409,
        );
      const existing = (
        await c.env.DB.prepare(
          "SELECT public_id,picture_key FROM prizes WHERE gamification_id=?",
        )
          .bind(a.challenge.id)
          .all<{ public_id: string; picture_key: string | null }>()
      ).results;
      const rawPrizes = doc["prizes"];
      if (!Array.isArray(rawPrizes) || rawPrizes.length > 50)
        return c.json({ error: "Premios no válidos." }, 400);
      const prizeInputs = rawPrizes.map((raw) => {
        const p = record(raw);
        const parsed = parsePrizeInput(raw);
        if (!p || !parsed.ok) throw Error("Revisa los premios.");
        return {
          ...parsed.value,
          publicId:
            typeof p["publicId"] === "string"
              ? p["publicId"]
              : crypto.randomUUID(),
          pictureKey: p["pictureKey"] ?? null,
        };
      });
      if (
        new Set(prizeInputs.map((p) => p.publicId)).size !== prizeInputs.length
      )
        throw Error("Premios repetidos.");
      if (![1, 2, 3].every(position => prizeInputs.some(p => p.kind === 'position' && p.rankingPosition === position)))
        throw Error('Configura los premios de los puestos 1, 2 y 3 antes de publicar.');
      const owned = async (key: unknown, old: unknown) =>
        key == null ||
        key === old ||
        (typeof key === "string" &&
          !!(await c.env.DB.prepare(
            "SELECT 1 FROM admin_media WHERE object_key=? AND gamification_id=?",
          )
            .bind(key, a.challenge.id)
            .first()));
      const g = await c.env.DB.prepare(
        "SELECT image_key,value_precision FROM gamifications WHERE id=?",
      )
        .bind(a.challenge.id)
        .first<{ image_key: string | null; value_precision: number }>();
      if (!(await owned(doc["coverKey"], g?.image_key)))
        throw Error("Portada no válida.");
      for (const p of prizeInputs) {
        const previous = existing.find(
          (x: { public_id: string; picture_key: string | null }) =>
            x.public_id === p.publicId,
        );
        if (!(await owned(p.pictureKey, previous?.picture_key)))
          throw Error("Imagen de premio no válida.");
        if (
          !previous &&
          (await c.env.DB.prepare("SELECT 1 FROM prizes WHERE public_id=?")
            .bind(p.publicId)
            .first())
        )
          throw Error("Premio no válido.");
      }
      for (const badge of settings.badges)
        if (badge.imageKey && !(await owned(badge.imageKey, null)))
          throw Error("Imagen de insignia no válida.");
      if (
        g?.value_precision !== general.value.valuePrecision &&
        (await c.env.DB.prepare(
          "SELECT 1 FROM data_updates WHERE gamification_id=? LIMIT 1",
        )
          .bind(a.challenge.id)
          .first())
      )
        throw Error(
          "La precisión no se puede cambiar después de publicar resultados.",
        );
      const revision = crypto.randomUUID();
      const db = c.env.DB;
      const v = general.value;
      const guard =
        "EXISTS(SELECT 1 FROM configuration_drafts WHERE gamification_id=? AND revision=?)";
      const statements = [
        db
          .prepare(
            "UPDATE configuration_drafts SET revision=?,published_revision=? WHERE gamification_id=? AND revision=?",
          )
          .bind(revision, revision, a.challenge.id, draft.revision),
        db
          .prepare(
            `UPDATE gamifications SET title=?,description=?,start_at=?,end_at=?,goal_value=?,goal_unit=?,value_precision=?,ranking_unit=?,tv_enabled=?,image_key=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND ${guard}`,
          )
          .bind(
            v.title,
            v.description,
            v.startAt,
            v.endAt,
            v.goalValue,
            v.goalUnit,
            v.valuePrecision,
            v.rankingUnit,
            Number(v.tvEnabled),
            doc["coverKey"] ?? null,
            a.challenge.id,
            a.challenge.id,
            revision,
          ),
        db
          .prepare(
            `INSERT INTO challenge_settings(gamification_id,settings_json,revision) SELECT ?,?,? WHERE ${guard} ON CONFLICT(gamification_id) DO UPDATE SET settings_json=excluded.settings_json,revision=excluded.revision`,
          )
          .bind(
            a.challenge.id,
            JSON.stringify(settings),
            revision,
            a.challenge.id,
            revision,
          ),
      ];
      statements.push(
        db
          .prepare(
            `UPDATE prizes SET kind='special',ranking_position=NULL WHERE gamification_id=? AND ${guard}`,
          )
          .bind(a.challenge.id, a.challenge.id, revision),
      );
      for (const old of existing.filter(
        (p: { public_id: string; picture_key: string | null }) =>
          !prizeInputs.some((n) => n.publicId === p.public_id),
      ))
        statements.push(
          db
            .prepare(`DELETE FROM prizes WHERE public_id=? AND ${guard}`)
            .bind(old.public_id, a.challenge.id, revision),
        );
      for (const [index, p] of prizeInputs.entries())
        statements.push(
          db
            .prepare(
              `INSERT INTO prizes(public_id,gamification_id,name,kind,description,parameter,ranking_position,estimated_value_cents,picture_key,sort_order) SELECT ?,?,?,?,?,?,?,?,?,? WHERE ${guard} ON CONFLICT(public_id) DO UPDATE SET name=excluded.name,kind=excluded.kind,description=excluded.description,parameter=excluded.parameter,ranking_position=excluded.ranking_position,estimated_value_cents=excluded.estimated_value_cents,picture_key=excluded.picture_key,sort_order=excluded.sort_order`,
            )
            .bind(
              p.publicId,
              a.challenge.id,
              p.name,
              p.kind,
              p.description,
              p.parameter,
              p.rankingPosition,
              p.estimatedValueCents,
              p.pictureKey,
              index,
              a.challenge.id,
              revision,
            ),
        );
      const [result] = await db.batch(statements);
      if (!result.meta.changes)
        return c.json({ error: "El borrador cambió. Vuelve a publicar." }, 409);
      return c.json({ revision });
    } catch (error) {
      return c.json(
        {
          error:
            error instanceof Error ? error.message : "Configuración no válida.",
        },
        400,
      );
    }
  });
  app.post(`${prefix}/manual-badges`, async (c) => {
    const a = await access(c);
    if (!a.ok) return a.response;
    const body = record(await c.req.json().catch(() => null));
    const badge = text(body?.["badgeId"]);
    const code = text(body?.["code"], 128);
    const settings = await c.env.DB.prepare(
      "SELECT settings_json FROM challenge_settings WHERE gamification_id=?",
    )
      .bind(a.challenge.id)
      .first<{ settings_json: string }>();
    if (
      !settings ||
      !parseChallengeSettings(JSON.parse(settings.settings_json)).badges.some(
        (b) => b.id === badge && b.rule === "manual" && b.active,
      )
    )
      return c.json({ error: "Insignia manual no válida." }, 400);
    await c.env.DB.batch([
      c.env.DB.prepare(
        "INSERT OR IGNORE INTO manual_badge_awards(gamification_id,participant_id,badge_id) SELECT ?,participant_id,? FROM challenge_members m JOIN participants p ON p.id=m.participant_id WHERE m.gamification_id=? AND p.participant_code=?",
      ).bind(a.challenge.id, badge, a.challenge.id, code),
      c.env.DB.prepare(
        "UPDATE challenge_settings SET revision=? WHERE gamification_id=?",
      ).bind(crypto.randomUUID(), a.challenge.id),
    ]);
    return c.json({ ok: true });
  });
}
