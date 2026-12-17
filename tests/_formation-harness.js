/* Harnais commun aux tests d'intégration « Diaspo'Actif Formation » : un vrai serveur contre une COPIE isolée de la base de dev, sans clé Resend.
   (Fichier sans suffixe .test.js : le lanceur de tests ne l'exécute pas lui-même.) */
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const net = require('node:net');
const { DatabaseSync } = require('node:sqlite');

const REPO_ROOT = path.join(__dirname, '..');
const SOURCE_DB_PATH = path.join(REPO_ROOT, 'server', 'diaspoactif.db');

function portLibre() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, () => { const { port } = srv.address(); srv.close(() => resolve(port)); });
    srv.on('error', reject);
  });
}
function cookieJar() {
  const jar = {};
  return {
    apply(headers) { const c = Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; '); if (c) headers['Cookie'] = c; },
    capture(res) {
      const raw = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
      for (const line of raw) { const [pair] = line.split(';'); const i = pair.indexOf('='); jar[pair.slice(0, i)] = pair.slice(i + 1); }
    },
  };
}

/* Démarre le serveur ; retourne { call, dbPath, stop }. */
async function demarrer(tag) {
  const dbPath = path.join(os.tmpdir(), `diaspoactif-${tag}-${process.pid}-${Date.now()}.db`);
  fs.copyFileSync(SOURCE_DB_PATH, dbPath);
  const port = await portLibre();
  let base, demarre = false, proc;
  await new Promise((resolve, reject) => {
    proc = spawn(process.execPath, ['server/index.js'], {
      cwd: REPO_ROOT,
      env: { ...process.env, PORT: String(port), DIASPOACTIF_TEST_DB_PATH: dbPath, RESEND_API_KEY: '', RESEND_KEY_PROD: '' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    proc.stdout.on('data', c => { out += c.toString(); const m = out.match(/serveur démarré sur http:\/\/localhost:(\d+)/); if (m && !demarre) { demarre = true; base = `http://localhost:${m[1]}`; resolve(); } });
    proc.stderr.on('data', d => { out += d.toString(); });
    proc.on('error', reject);
    proc.once('exit', code => { if (!demarre) reject(new Error('Serveur arrêté avant démarrage (code ' + code + ') :\n' + out)); });
    setTimeout(() => { if (!demarre) reject(new Error('Timeout démarrage serveur de test :\n' + out)); }, 20000);
  });
  let nbInscriptions = 0;
  async function call(jar, method, urlPath, body) {
    /* Aucun remboursement (2026-10-30) : le serveur refuse tout achat payant sans consentement exprès. Les tests le donnent par défaut ;
       pour tester le refus, passer explicitement { accepte_non_remboursable: false } (tests/formation-non-remboursable.test.js). */
    if (method === 'POST' && /^\/api\/formations\/\d+\/(acquerir|inscrire)$/.test(urlPath) && body && typeof body === 'object' && body.accepte_non_remboursable === undefined) body = { ...body, accepte_non_remboursable: true };
    const headers = { 'Content-Type': 'application/json' };
    /* L'inscription est limitée à 5 par heure et par adresse : une adresse distincte par inscription pour les tests qui créent beaucoup de comptes. */
    if (method === 'POST' && urlPath === '/api/auth/signup') { nbInscriptions++; headers['X-Forwarded-For'] = `10.77.${(nbInscriptions >> 8) & 255}.${nbInscriptions & 255}`; }
    if (jar) jar.apply(headers);
    const res = await fetch(base + urlPath, { method, headers, body: body ? JSON.stringify(body) : undefined });
    if (jar) jar.capture(res);
    let data = null; try { data = await res.json(); } catch (e) {}
    return { status: res.status, ok: res.ok, data };
  }
  /* Appel d'une tâche planifiée. Elles refusent désormais tout appel non authentifié :
     le contrôle échoue fermé quand CRON_SECRET est absente, au lieu de s'effacer. Le secret
     doit être posé dans process.env AVANT demarrer() — le serveur est un processus enfant qui
     hérite d'un instantané de l'environnement. */
  async function cron(urlPath, method = 'GET') {
    const res = await fetch(base + urlPath, { method, headers: { Authorization: `Bearer ${process.env.CRON_SECRET || ''}` } });
    let data = null; try { data = await res.json(); } catch (e) {}
    return { status: res.status, ok: res.ok, data };
  }
  return { call, cron, dbPath, base, stop() { try { proc.kill(); } catch (e) {} try { fs.unlinkSync(dbPath); } catch (e) {} } };
}

/* Corps d'inscription valide (les champs obligatoires évoluent : tout est centralisé ici). */
function compte(rnd, nom, role) {
  return { nom, prenom: 'Aminata', email: `test-${role}-${rnd}-${nom.toLowerCase()}@example.com`, password: 'TestPass123!', role, origine1: "Côte d'Ivoire", pays: 'France', telephone: '+33600000000', domaine_principal: 'formation', bio: 'Compte de test pour la formation.', acceptations: ['cgu', 'confidentialite', 'charte'], _form_ts: Date.now() - 5000 };
}

/* Formateur = simple Utilisateur promu Administrateur dans la base ISOLÉE (l'inscription Initiative exige un long formulaire sans rapport ici). */
async function creerFormateur(env, jar, rnd, nom) {
  const c = compte(rnd, nom, 'utilisateur');
  const r = await env.call(jar, 'POST', '/api/auth/signup', c);
  if (r.status !== 201) throw new Error('signup formateur : ' + JSON.stringify(r.data));
  const sq = new DatabaseSync(env.dbPath);
  sq.prepare("UPDATE users SET role='administrateur' WHERE email=?").run(c.email);
  sq.close();
  return c;
}
async function creerApprenant(env, jar, rnd, nom) {
  const c = compte(rnd, nom, 'utilisateur');
  const r = await env.call(jar, 'POST', '/api/auth/signup', c);
  if (r.status !== 201) throw new Error('signup apprenant : ' + JSON.stringify(r.data));
  return c;
}
function publier(env, formationId) {
  const sq = new DatabaseSync(env.dbPath);
  sq.prepare("UPDATE formations SET statut='publiee' WHERE id=?").run(formationId);
  sq.close();
}

/* Le formateur du harnais est ADMINISTRATEUR (donc illimité pour Koffi, décision du 2026-10-31). Pour tester le portefeuille, ce helper en fait un compte ordinaire,
   Premium payant, qui a confirmé sa majorité — à appeler APRÈS les actions réservées à l'administration (budget d'IA, réglages). */
function ordinariser(env, rnd, nom, { majeur = true } = {}) {
  const c = compte(rnd, nom, 'utilisateur');
  const sq = new DatabaseSync(env.dbPath);
  try {
    const u = sq.prepare("SELECT id FROM users WHERE email=?").get(c.email);
    sq.prepare("UPDATE users SET role='utilisateur', created_at=datetime('now','-2 year') WHERE id=?").run(u.id);
    sq.prepare("DELETE FROM user_accreditations WHERE user_id=?").run(u.id);
    sq.prepare("INSERT INTO user_accreditations (user_id, accred_id, statut, date_expiration, type_tarif, montant_paye) VALUES (?, (SELECT id FROM accred_definitions WHERE type='utilisateur_abonne'), 'active', datetime('now','+30 day'), 'mensuel', 9)").run(u.id);
    if (majeur) sq.prepare("INSERT OR IGNORE INTO kofi_majorite (user_id, confirme_le, version) VALUES (?, datetime('now'), 'test')").run(u.id);
    return u.id;
  } finally { sq.close(); }
}

module.exports = { demarrer, cookieJar, compte, creerFormateur, creerApprenant, ordinariser, publier, DatabaseSync };
