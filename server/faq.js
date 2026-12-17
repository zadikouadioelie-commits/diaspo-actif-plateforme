/* ═══════════════════════════════════════════════════════════════════════════════════════
   server/faq.js — Foire aux questions : consultation, recherche, questions sans réponse, administration

   Extrait de server/index.js (23 routes, 441 lignes) selon le motif register({ … }) que suivent
   déjà 45 modules du dépôt. Premier découpage de la série : ce bloc a été choisi parce qu'il
   était le plus net du fichier — parfaitement contigu, et six dépendances seulement.

   Rien n'est réécrit : le corps est repris tel quel, indentation d'origine comprise, pour que
   la relecture porte sur un DÉPLACEMENT et non sur un mélange de déplacement et de retouches.
   Les tests de tests/faq-recherche.test.js passent à l'identique avant et après.

   Les tables (faq_categories, faq_questions, faq_views, faq_searches, faq_ratings,
   faq_sans_reponse) restent créées par server/index.js : les déplacer aussi mêlerait deux
   changements de nature différente. À traiter séparément.
   ═══════════════════════════════════════════════════════════════════════════════════════ */
"use strict";

function register({ route, db, sendJSON, getCurrentUser, SEC, safeParse }) {

/* ════════════════════════════════════════════════════════════════
   FAQ — Routes API
   ════════════════════════════════════════════════════════════════ */

/* Helper normalisation recherche */
/* SYNCHRONE, et ce n'est pas un détail : déclarée async, elle rendait une promesse, et ses
   11 appels — tous sans await, plusieurs dans des rappels .map() synchrones — faisaient
   « .split() / .includes() sur une promesse ». GET /api/faq/search répondait donc 500 sur
   TOUTE recherche non vide (page FAQ, chatbot, oz, tableau de bord administrateur), et
   POST /api/faq/sans-reponse comparait une promesse à 0.6 — toujours faux, donc aucun
   regroupement de questions similaires ni suggestion de catégorie.
   Même correction que calcPriorite() ci-dessous, pour la même raison. */
function normFaq(s) {
  return (s||"").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g,"").replace(/[^a-z0-9 ]/g," ").replace(/\s+/g," ").trim();
}

/* GET /api/faq/categories */
route("GET", "/api/faq/categories", async (req, res) => {
  const cats = await db.prepare(`SELECT * FROM faq_categories ORDER BY ordre, nom`).all();
  sendJSON(res, 200, cats);
});

/* GET /api/faq — liste filtrée par rôle et catégorie */
route("GET", "/api/faq", async (req, res, _p, _b, q) => {
  const role   = (q.role   || 'tous').toLowerCase();
  const cat    = q.category_id ? parseInt(q.category_id) : null;
  const statut = q.statut  || 'active';

  const roleClause = (role === 'tous')
    ? `1=1`
    : `(fq.compte_types LIKE '%"tous"%' OR fq.compte_types LIKE '%"${role.replace(/'/g,"''")}"%')`;

  let sql = `SELECT fq.*, fc.nom AS categorie_nom, fc.icone AS categorie_icone, fc.slug AS categorie_slug
    FROM faq_questions fq
    LEFT JOIN faq_categories fc ON fc.id = fq.category_id
    WHERE fq.statut = ? AND ${roleClause}`;
  const params = [statut];
  if (cat) { sql += ` AND fq.category_id = ?`; params.push(cat); }
  sql += ` ORDER BY fq.ordre, fq.vues DESC, fq.id`;

  const rows = await db.prepare(sql).all(...params);
  const parsed = rows.map(r => ({
    ...r,
    compte_types: safeParse(r.compte_types),
    synonymes:    safeParse(r.synonymes || '[]'),
    mots_cles:    safeParse(r.mots_cles || '[]'),
    etapes:       safeParse(r.etapes    || '[]'),
    medias:       safeParse(r.medias    || '[]'),
  }));
  sendJSON(res, 200, parsed);
});

/* GET /api/faq/search — recherche full-text */
route("GET", "/api/faq/search", async (req, res, _p, _b, q) => {
  const query  = q.q    || '';
  const role   = (q.role || 'tous').toLowerCase();
  if (!query.trim()) return sendJSON(res, 200, []);

  const nq = normFaq(query);
  const words = nq.split(' ').filter(w => w.length >= 2);

  /* Quand role=tous : chercher dans toutes les questions actives */
  const roleFilter = (role === 'tous')
    ? `1=1`
    : `(fq.compte_types LIKE '%"tous"%' OR fq.compte_types LIKE '%"${role.replace(/'/g,"''")}"%')`;

  const all = await db.prepare(`SELECT fq.*, fc.nom AS categorie_nom, fc.icone AS categorie_icone, fc.slug AS categorie_slug
    FROM faq_questions fq
    LEFT JOIN faq_categories fc ON fc.id = fq.category_id
    WHERE fq.statut = 'active' AND ${roleFilter}
    ORDER BY fq.vues DESC, fq.id`).all();

  const scored = all.map(r => {
    const nq2   = normFaq(r.question);
    const nr    = normFaq(r.reponse.replace(/<[^>]*>/g,''));
    const nsyn  = normFaq((safeParse(r.synonymes||'[]')).join(' '));
    const nkw   = normFaq((safeParse(r.mots_cles||'[]')).join(' '));
    const netapes = normFaq((safeParse(r.etapes||'[]')).join(' '));
    let score   = 0;
    words.forEach(w => {
      /* Correspondance exacte */
      if (nq2.includes(w)) score += 10;
      if (nsyn.includes(w)) score += 8;
      if (nkw.includes(w))  score += 6;
      if (nr.includes(w))   score += 3;
      if (netapes.includes(w)) score += 2;
      /* Correspondance par tige verbale (ex: "recruter" → "recrute" → "recrutement") */
      if (w.length >= 5) {
        const stem = w.slice(0, Math.max(4, w.length - 2));
        if (!nq2.includes(w) && nq2.includes(stem))   score += 7;
        if (!nsyn.includes(w) && nsyn.includes(stem)) score += 5;
        if (!nkw.includes(w)  && nkw.includes(stem))  score += 4;
        if (!nr.includes(w)   && nr.includes(stem))   score += 2;
      }
    });
    return { ...r, score,
      compte_types: safeParse(r.compte_types),
      etapes:       safeParse(r.etapes    || '[]'),
      medias:       safeParse(r.medias    || '[]'),
    };
  }).filter(r => r.score > 0).sort((a, b) => b.score - a.score).slice(0, 20);

  /* Log la recherche */
  try {
    await db.prepare(`INSERT INTO faq_searches (query, results_count, user_role) VALUES (?,?,?)`)
      .run(query.slice(0,200), scored.length, role);
  } catch(e){}

  sendJSON(res, 200, scored);
});

/* ════════════════════════════════════════════════════════════════
   FAQ — QUESTIONS SANS RÉPONSE (avant /:id pour éviter conflit de route)
   ════════════════════════════════════════════════════════════════ */

/* SYNCHRONE — voir normFaq ci-dessus : appelée sans await, elle rendait une promesse. */
function normSR(s) {
  return (s || '').toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ').trim();
}

/* SYNCHRONE — voir normFaq ci-dessus. Le résultat est comparé à un seuil (>= 0.6) : rendu
   sous forme de promesse, la comparaison était toujours fausse, en silence. */
function similariteSR(a, b) {
  const wa = new Set(a.split(' ').filter(w => w.length > 3));
  const wb = new Set(b.split(' ').filter(w => w.length > 3));
  if (wa.size === 0 || wb.size === 0) return 0;
  let inter = 0;
  wa.forEach(w => { if (wb.has(w)) inter++; });
  return inter / Math.min(wa.size, wb.size);
}

function calcPriorite(count) {   /* synchrone : appelée sans await dans les requêtes SQL (2026-11-10) */
  if (count >= 20) return 'critique';
  if (count > 10)  return 'elevee';
  if (count >= 3)  return 'moyenne';
  return 'faible';
}

route("POST", "/api/faq/sans-reponse", async (req, res, _p, body) => {
  const { question, source, compte_type, pays, langue } = body;
  if (!question || question.trim().length < 5) return sendJSON(res, 400, { error: 'Question trop courte' });
  const user = await getCurrentUser(req);
  const norm = normSR(question);
  const open = await db.prepare(`SELECT id, question_norm, count FROM faq_sans_reponse WHERE statut NOT IN ('resolu','ignore')`).all();
  let matched = null;
  for (const row of open) {
    if (similariteSR(norm, row.question_norm || '') >= 0.6) { matched = row; break; }
  }
  if (matched) {
    const newCount = matched.count + 1;
    await db.prepare(`UPDATE faq_sans_reponse SET count=?,priorite=?,last_asked_at=datetime('now'),updated_at=datetime('now') WHERE id=?`)
      .run(newCount, calcPriorite(newCount), matched.id);
    return sendJSON(res, 200, { id: matched.id, merged: true, count: newCount });
  }
  const cats = await db.prepare(`SELECT nom FROM faq_categories`).all();
  let catSugg = null, bestScore = 0;
  cats.forEach(c => { const s = similariteSR(norm, normSR(c.nom)); if (s > bestScore) { bestScore = s; catSugg = c.nom; } });
  const r = await db.prepare(`INSERT INTO faq_sans_reponse (question,question_norm,source,compte_type,pays,langue,user_id,categorie_suggeree,priorite) VALUES (?,?,?,?,?,?,?,?,?)`)
    .run(question.trim(), norm, source||'faq', compte_type||'tous', pays||null, langue||'fr', user?.id||null, catSugg, 'faible');
  sendJSON(res, 201, { id: r.lastInsertRowid, merged: false });
});

route("GET", "/api/faq/sans-reponse/stats", async (req, res) => {
  const user = await getCurrentUser(req);
  if (!user || user.role !== 'administrateur') return sendJSON(res, 403, { error: 'Admin requis' });
  const total      = (await db.prepare(`SELECT COUNT(*) n FROM faq_sans_reponse WHERE statut='nouveau'`).get())?.n || 0;
  const en_cours   = (await db.prepare(`SELECT COUNT(*) n FROM faq_sans_reponse WHERE statut='en_cours'`).get())?.n || 0;
  const resolues   = (await db.prepare(`SELECT COUNT(*) n FROM faq_sans_reponse WHERE statut='resolu'`).get())?.n || 0;
  const top5       = await db.prepare(`SELECT question, count, priorite FROM faq_sans_reponse WHERE statut='nouveau' ORDER BY count DESC LIMIT 5`).all();
  const by_priorite= await db.prepare(`SELECT priorite, COUNT(*) n FROM faq_sans_reponse WHERE statut NOT IN ('resolu','ignore') GROUP BY priorite`).all();
  const avg_temps  = (await db.prepare(`SELECT AVG((julianday(updated_at)-julianday(first_asked_at))*24) h FROM faq_sans_reponse WHERE statut='resolu'`).get())?.h;
  sendJSON(res, 200, { total, en_cours, resolues, top5, by_priorite, avg_temps_h: avg_temps });
});

route("GET", "/api/faq/sans-reponse/similaires", async (req, res) => {
  const user = await getCurrentUser(req);
  if (!user || user.role !== 'administrateur') return sendJSON(res, 403, { error: 'Admin requis' });
  const open = await db.prepare(`SELECT id, question, question_norm, count FROM faq_sans_reponse WHERE statut NOT IN ('resolu','ignore') ORDER BY count DESC`).all();
  const groupes = [], used = new Set();
  for (let i = 0; i < open.length; i++) {
    if (used.has(open[i].id)) continue;
    const grp = [open[i]]; used.add(open[i].id);
    for (let j = i + 1; j < open.length; j++) {
      if (used.has(open[j].id)) continue;
      if (similariteSR(open[i].question_norm || '', open[j].question_norm || '') >= 0.5) { grp.push(open[j]); used.add(open[j].id); }
    }
    if (grp.length > 1) groupes.push(grp);
  }
  sendJSON(res, 200, groupes);
});

route("GET", "/api/faq/sans-reponse", async (req, res, _p, _b, query) => {
  const user = await getCurrentUser(req);
  if (!user || user.role !== 'administrateur') return sendJSON(res, 403, { error: 'Admin requis' });
  const statut = query.statut||'', priorite = query.priorite||'', search = query.q||'';
  const limit = parseInt(query.limit)||50;
  let where = ['1=1']; const params = [];
  if (statut)   { where.push(`statut=?`);         params.push(statut); }
  if (priorite) { where.push(`priorite=?`);       params.push(priorite); }
  if (search)   { where.push(`question LIKE ?`);  params.push(`%${search}%`); }
  const rows = await db.prepare(
    `SELECT s.*, u.nom user_nom, a.nom admin_nom FROM faq_sans_reponse s
     LEFT JOIN users u ON u.id=s.user_id LEFT JOIN users a ON a.id=s.admin_id
     WHERE ${where.join(' AND ')} ORDER BY s.count DESC, s.last_asked_at DESC LIMIT ?`
  ).all(...params, limit);
  sendJSON(res, 200, rows);
});

route("PUT", "/api/faq/sans-reponse/:id", async (req, res, params, body) => {
  const user = await getCurrentUser(req);
  if (!user || user.role !== 'administrateur') return sendJSON(res, 403, { error: 'Admin requis' });
  const { statut, priorite, admin_id } = body;
  const sets = [], vals = [];
  if (statut)   { sets.push(`statut=?`);   vals.push(statut); }
  if (priorite) { sets.push(`priorite=?`); vals.push(priorite); }
  if (admin_id !== undefined) { sets.push(`admin_id=?`); vals.push(admin_id||null); }
  if (!sets.length) return sendJSON(res, 400, { error: 'Rien à modifier' });
  sets.push(`updated_at=datetime('now')`);
  await db.prepare(`UPDATE faq_sans_reponse SET ${sets.join(',')} WHERE id=?`).run(...vals, parseInt(params.id));
  sendJSON(res, 200, { ok: true });
});

route("POST", "/api/faq/sans-reponse/:id/ignorer", async (req, res, params) => {
  const user = await getCurrentUser(req);
  if (!user || user.role !== 'administrateur') return sendJSON(res, 403, { error: 'Admin requis' });
  await db.prepare(`UPDATE faq_sans_reponse SET statut='ignore',updated_at=datetime('now') WHERE id=?`).run(parseInt(params.id));
  sendJSON(res, 200, { ok: true });
});

route("POST", "/api/faq/sans-reponse/:id/convertir", async (req, res, params, body) => {
  const user = await getCurrentUser(req);
  if (!user || user.role !== 'administrateur') return sendJSON(res, 403, { error: 'Admin requis' });
  const sr = await db.prepare(`SELECT * FROM faq_sans_reponse WHERE id=?`).get(parseInt(params.id));
  if (!sr) return sendJSON(res, 404, { error: 'Question introuvable' });
  const { category_id, reponse, compte_types, mots_cles, module_lien, module_label } = body;
  if (!reponse || reponse.trim().length < 10) return sendJSON(res, 400, { error: 'Réponse trop courte' });
  const r = await db.prepare(`INSERT INTO faq_questions (category_id,compte_types,question,reponse,mots_cles,module_lien,module_label,statut,created_by) VALUES (?,?,?,?,?,?,?,'active',?)`)
    .run(category_id||null, JSON.stringify(compte_types||['tous']), sr.question, reponse.trim(), JSON.stringify(mots_cles||[]), module_lien||null, module_label||null, user.id);
  await (await db.prepare(`UPDATE faq_sans_reponse SET statut='resolu',faq_id=?,updated_at=datetime('now') WHERE id=?`).run(r).lastInsertRowid, sr.id);
  sendJSON(res, 201, { faq_id: r.lastInsertRowid, ok: true });
});

route("POST", "/api/faq/sans-reponse/fusion", async (req, res, _p, body) => {
  const user = await getCurrentUser(req);
  if (!user || user.role !== 'administrateur') return sendJSON(res, 403, { error: 'Admin requis' });
  const { ids, question_principale } = body;
  if (!Array.isArray(ids) || ids.length < 2) return sendJSON(res, 400, { error: '≥2 IDs requis' });
  const rows = await db.prepare(`SELECT * FROM faq_sans_reponse WHERE id IN (${ids.map(()=>'?').join(',')})`).all(...ids.map(Number));
  const totalCount = rows.reduce((s, r) => s + (r.count||1), 0);
  const mainId = ids[0];
  await db.prepare(`UPDATE faq_sans_reponse SET question=?,question_norm=?,count=?,priorite=?,updated_at=datetime('now') WHERE id=?`)
    .run(question_principale, normSR(question_principale), totalCount, calcPriorite(totalCount), mainId);
  const otherIds = ids.slice(1).map(Number);
  if (otherIds.length > 0) await db.prepare(`UPDATE faq_sans_reponse SET statut='ignore',updated_at=datetime('now') WHERE id IN (${otherIds.map(()=>'?').join(',')})`).run(...otherIds);
  sendJSON(res, 200, { id: mainId, count: totalCount });
});

/* GET /api/faq/:id — détail question */
route("GET", "/api/faq/:id", async (req, res, params) => {
  const row = await db.prepare(`SELECT fq.*, fc.nom AS categorie_nom, fc.icone AS categorie_icone
    FROM faq_questions fq LEFT JOIN faq_categories fc ON fc.id = fq.category_id
    WHERE fq.id = ?`).get(parseInt(params.id));
  if (!row) return sendJSON(res, 404, { error: 'Introuvable' });
  const r = { ...row,
    compte_types: safeParse(row.compte_types),
    synonymes:    safeParse(row.synonymes || '[]'),
    mots_cles:    safeParse(row.mots_cles || '[]'),
    etapes:       safeParse(row.etapes    || '[]'),
    medias:       safeParse(row.medias    || '[]'),
  };
  sendJSON(res, 200, r);
});

/* POST /api/faq/:id/view — incrémenter vues */
route("POST", "/api/faq/:id/view", async (req, res, params, _b) => {
  const id = parseInt(params.id);
  await db.prepare(`UPDATE faq_questions SET vues = vues + 1 WHERE id = ?`).run(id);
  const user = await getCurrentUser(req);
  try {
    await db.prepare(`INSERT INTO faq_views (question_id, user_id, user_role) VALUES (?,?,?)`)
      .run(id, user?.id || null, user?.role || null);
  } catch(e){}
  sendJSON(res, 200, { ok: true });
});

/* POST /api/faq/:id/rating — noter une réponse */
route("POST", "/api/faq/:id/rating", async (req, res, params, body) => {
  const id      = parseInt(params.id);
  const helpful = body.helpful ? 1 : 0;
  const user    = await getCurrentUser(req);
  await db.prepare(`INSERT INTO faq_ratings (question_id, user_id, helpful, comment) VALUES (?,?,?,?)`)
    .run(id, user?.id || null, helpful, body.comment || null);
  sendJSON(res, 200, { ok: true });
});

/* ── ADMIN CRUD ── */

/* POST /api/faq — créer une question */
route("POST", "/api/faq", async (req, res, _p, body) => {
  const user = await getCurrentUser(req);
  if (!user || user.role !== 'administrateur') return sendJSON(res, 403, { error: 'Admin requis' });
  const { category_id, compte_types, question, reponse, synonymes, mots_cles, etapes, medias, module_lien, module_label, ordre } = body;
  if (!question?.trim() || !reponse?.trim()) return sendJSON(res, 400, { error: 'Question et réponse requises' });
  const types = JSON.stringify(Array.isArray(compte_types) ? compte_types : ['tous']);
  const r = await db.prepare(`INSERT INTO faq_questions
    (category_id,compte_types,question,reponse,synonymes,mots_cles,etapes,medias,module_lien,module_label,ordre,created_by)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      category_id || null,
      types,
      question.trim(),
      /* Sanitisé avant écriture (2026-09-25) — faq.html:500 injecte `reponse` SANS échappement
         depuis le début (contrairement à `question`, juste au-dessus, qui passe par esc()) : le
         placeholder du formulaire admin invite explicitement à taper du HTML, donc l'échapper à
         l'affichage casserait l'usage voulu — le seul point sûr est de garantir ICI que le HTML
         stocké ne peut plus contenir de vecteur XSS, jamais de faire confiance à ce que l'admin
         (ou un compte compromis) a tapé. */
      SEC.sanitizeRichHtml(reponse.trim()),
      JSON.stringify(synonymes || []),
      JSON.stringify(mots_cles || []),
      JSON.stringify(etapes    || []),
      JSON.stringify(medias    || []),
      module_lien   || null,
      module_label  || null,
      parseInt(ordre) || 0,
      user.id
    );
  sendJSON(res, 201, { id: r.lastInsertRowid });
});

/* PUT /api/faq/:id — modifier */
route("PUT", "/api/faq/:id", async (req, res, params, body) => {
  const user = await getCurrentUser(req);
  if (!user || user.role !== 'administrateur') return sendJSON(res, 403, { error: 'Admin requis' });
  const id = parseInt(params.id);
  const { category_id, compte_types, question, reponse, synonymes, mots_cles, etapes, medias, module_lien, module_label, ordre, statut } = body;
  const types = JSON.stringify(Array.isArray(compte_types) ? compte_types : ['tous']);
  await db.prepare(`UPDATE faq_questions SET
    category_id=?, compte_types=?, question=?, reponse=?, synonymes=?, mots_cles=?, etapes=?,
    medias=?, module_lien=?, module_label=?, ordre=?, statut=?, updated_at=datetime('now')
    WHERE id=?`).run(
      category_id || null, types,
      (question || '').trim(), SEC.sanitizeRichHtml((reponse || '').trim()),
      JSON.stringify(synonymes || []),
      JSON.stringify(mots_cles || []),
      JSON.stringify(etapes    || []),
      JSON.stringify(medias    || []),
      module_lien || null, module_label || null,
      parseInt(ordre) || 0, statut || 'active', id
    );
  sendJSON(res, 200, { ok: true });
});

/* PATCH /api/faq/:id/statut — changer statut (active/inactive/archived) */
route("PATCH", "/api/faq/:id/statut", async (req, res, params, body) => {
  const user = await getCurrentUser(req);
  if (!user || user.role !== 'administrateur') return sendJSON(res, 403, { error: 'Admin requis' });
  const id     = parseInt(params.id);
  const statut = body.statut;
  if (!['active','inactive','archived'].includes(statut)) return sendJSON(res, 400, { error: 'Statut invalide' });
  await db.prepare(`UPDATE faq_questions SET statut=?, updated_at=datetime('now') WHERE id=?`).run(statut, id);
  sendJSON(res, 200, { ok: true });
});

/* POST /api/faq/:id/duplicate — dupliquer */
route("POST", "/api/faq/:id/duplicate", async (req, res, params) => {
  const user = await getCurrentUser(req);
  if (!user || user.role !== 'administrateur') return sendJSON(res, 403, { error: 'Admin requis' });
  const src = await db.prepare(`SELECT * FROM faq_questions WHERE id=?`).get(parseInt(params.id));
  if (!src) return sendJSON(res, 404, { error: 'Introuvable' });
  const r = await db.prepare(`INSERT INTO faq_questions
    (category_id,compte_types,question,reponse,synonymes,mots_cles,etapes,medias,module_lien,module_label,ordre,statut,created_by)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      src.category_id, src.compte_types, `[Copie] ${src.question}`, src.reponse,
      src.synonymes, src.mots_cles, src.etapes, src.medias,
      src.module_lien, src.module_label, src.ordre, 'inactive', user.id
    );
  sendJSON(res, 201, { id: r.lastInsertRowid });
});

/* DELETE /api/faq/:id — supprimer */
route("DELETE", "/api/faq/:id", async (req, res, params) => {
  const user = await getCurrentUser(req);
  if (!user || user.role !== 'administrateur') return sendJSON(res, 403, { error: 'Admin requis' });
  await db.prepare(`DELETE FROM faq_questions WHERE id=?`).run(parseInt(params.id));
  sendJSON(res, 200, { ok: true });
});

/* POST /api/faq/categories — créer catégorie */
route("POST", "/api/faq/categories", async (req, res, _p, body) => {
  const user = await getCurrentUser(req);
  if (!user || user.role !== 'administrateur') return sendJSON(res, 403, { error: 'Admin requis' });
  const { nom, icone, ordre } = body;
  if (!nom?.trim()) return sendJSON(res, 400, { error: 'Nom requis' });
  const slug = nom.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g,"").replace(/[^a-z0-9]+/g,"-").replace(/(^-|-$)/g,"");
  try {
    const r = await db.prepare(`INSERT INTO faq_categories (nom,slug,icone,ordre) VALUES (?,?,?,?)`).run(nom.trim(), slug, icone||'📋', parseInt(ordre)||0);
    sendJSON(res, 201, { id: r.lastInsertRowid, slug });
  } catch(e) { sendJSON(res, 409, { error: 'Ce nom existe déjà' }); }
});

/* PUT /api/faq/categories/:id — modifier catégorie */
route("PUT", "/api/faq/categories/:id", async (req, res, params, body) => {
  const user = await getCurrentUser(req);
  if (!user || user.role !== 'administrateur') return sendJSON(res, 403, { error: 'Admin requis' });
  await db.prepare(`UPDATE faq_categories SET nom=?, icone=?, ordre=? WHERE id=?`)
    .run(body.nom||'', body.icone||'📋', parseInt(body.ordre)||0, parseInt(params.id));
  sendJSON(res, 200, { ok: true });
});

/* DELETE /api/faq/categories/:id — supprimer catégorie */
route("DELETE", "/api/faq/categories/:id", async (req, res, params) => {
  const user = await getCurrentUser(req);
  if (!user || user.role !== 'administrateur') return sendJSON(res, 403, { error: 'Admin requis' });
  await db.prepare(`DELETE FROM faq_categories WHERE id=?`).run(parseInt(params.id));
  sendJSON(res, 200, { ok: true });
});

/* GET /api/faq/stats/dashboard — admin stats */
route("GET", "/api/faq/stats/dashboard", async (req, res) => {
  const user = await getCurrentUser(req);
  if (!user || user.role !== 'administrateur') return sendJSON(res, 403, { error: 'Admin requis' });
  const total_questions  = (await db.prepare(`SELECT COUNT(*) n FROM faq_questions WHERE statut='active'`).get())?.n || 0;
  const total_vues       = (await db.prepare(`SELECT SUM(vues) n FROM faq_questions`).get())?.n || 0;
  const zero_vues        = (await db.prepare(`SELECT COUNT(*) n FROM faq_questions WHERE vues=0 AND statut='active'`).get())?.n || 0;
  const top_questions    = await db.prepare(`SELECT id,question,vues,statut FROM faq_questions ORDER BY vues DESC LIMIT 10`).all();
  const no_results_searches = await db.prepare(`SELECT query, COUNT(*) n FROM faq_searches WHERE results_count=0 GROUP BY query ORDER BY n DESC LIMIT 10`).all();
  const top_searches     = await db.prepare(`SELECT query, COUNT(*) n FROM faq_searches GROUP BY query ORDER BY n DESC LIMIT 10`).all();
  const satisfaction     = await db.prepare(`SELECT helpful, COUNT(*) n FROM faq_ratings GROUP BY helpful`).all();
  const helpful_yes      = satisfaction.find(r=>r.helpful===1)?.n || 0;
  const helpful_no       = satisfaction.find(r=>r.helpful===0)?.n || 0;
  const taux_satisfaction = (helpful_yes + helpful_no) > 0
    ? Math.round((helpful_yes / (helpful_yes + helpful_no)) * 100) : null;
  sendJSON(res, 200, {
    total_questions, total_vues, zero_vues,
    top_questions, no_results_searches, top_searches,
    satisfaction: { helpful: helpful_yes, not_helpful: helpful_no, taux: taux_satisfaction },
  });
});
}

module.exports = { register };
