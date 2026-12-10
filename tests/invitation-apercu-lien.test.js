/* ===========================================================
   tests/invitation-apercu-lien.test.js — aperçu WhatsApp d'un lien d'invitation /join/CODE (2026-12-10)
   « Diaspo'Actif Officiel vous invite à créer votre compte et contribuer à l'écosystème de la diaspora engagée », avec la miniature choisie à la
   création du lien ; à défaut le logo du compte qui invite ; en dernier recours l'image du site.
   Lancer : node --test tests/invitation-apercu-lien.test.js
   =========================================================== */
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./_formation-harness.js');

let env, jar, rnd, domaineId;
const UA_ROBOT = 'WhatsApp/2.23.20.0 A';
const balise = (html, nom) => { const m = new RegExp(`<meta (?:property|name)="${nom}" content="([^"]*)">`).exec(html); return m ? m[1] : null; };
const lire = async (code, ua) => (await fetch(`${env.base}/join/${code}`, { headers: { 'User-Agent': ua } })).text();

test.before(async () => {
  env = await H.demarrer('invit-apercu'); rnd = Date.now().toString(36);
  jar = H.cookieJar(); const a = await H.creerFormateur(env, jar, rnd, 'Resp');
  const sq = new H.DatabaseSync(env.dbPath);
  sq.prepare("UPDATE users SET role='initiative', is_demo=1 WHERE email=?").run(a.email);
  const uid = sq.prepare('SELECT id FROM users WHERE email=?').get(a.email).id;
  sq.prepare("INSERT INTO initiatives (slug, nom, type, owner_user_id, logo_url) VALUES (?,?,?,?,?)").run('moov-to-learn', 'Moov To Learn', 'Association', uid, '/uploads/logo-moov.png');
  domaineId = sq.prepare('SELECT id FROM parrainage_domaines WHERE actif=1 LIMIT 1').get().id;
  sq.close();
});
test.after(() => { if (env) env.stop(); });

test('I1 le robot WhatsApp reçoit « X vous invite à créer votre compte », la description de l\'écosystème et la miniature choisie à la création', async () => {
  const r = await env.call(jar, 'POST', '/api/parrainage/invitations', { domaine_id: domaineId, banniere_url: '/uploads/miniature-choisie.jpg' });
  assert.equal(r.status, 201);
  const code = r.data.invitation.code, html = await lire(code, UA_ROBOT);
  assert.equal(balise(html, 'og:title'), 'Moov To Learn vous invite à créer votre compte');
  assert.match(balise(html, 'og:description'), /^Créez votre compte et contribuez à l'écosystème de la diaspora engagée/);
  assert.equal(balise(html, 'og:image'), 'https://diaspoactif.com/uploads/miniature-choisie.jpg');
  assert.equal(balise(html, 'og:url'), `https://diaspoactif.com/join/${code}`);
  assert.equal(balise(html, 'twitter:image'), 'https://diaspoactif.com/uploads/miniature-choisie.jpg');
  assert.ok(html.length < 5000, 'le robot reçoit un petit document, pas la page entière');
});

test('I2 sans miniature choisie : le logo du compte qui invite ; une adresse complète est gardée telle quelle', async () => {
  const r = await env.call(jar, 'POST', '/api/parrainage/invitations', { domaine_id: domaineId });
  assert.equal(balise(await lire(r.data.invitation.code, UA_ROBOT), 'og:image'), 'https://diaspoactif.com/uploads/logo-moov.png');
  const r2 = await env.call(jar, 'POST', '/api/parrainage/invitations', { domaine_id: domaineId, banniere_url: 'https://diaspoactif-media.b-cdn.net/x/photo.jpg' });
  assert.equal(balise(await lire(r2.data.invitation.code, UA_ROBOT), 'og:image'), 'https://diaspoactif-media.b-cdn.net/x/photo.jpg');
});

test('I3 une image illisible par un robot (data:) ou un code inconnu retombent sur une image / un titre sûrs ; le visiteur normal a les mêmes balises', async () => {
  const r = await env.call(jar, 'POST', '/api/parrainage/invitations', { domaine_id: domaineId, banniere_url: 'data:image/png;base64,AAAA' });
  const code = r.data.invitation.code;
  assert.equal(balise(await lire(code, UA_ROBOT), 'og:image'), 'https://diaspoactif.com/uploads/logo-moov.png', 'data: écarté, repli sur le logo');
  const normal = await lire(code, 'Mozilla/5.0');
  assert.equal(balise(normal, 'og:title'), 'Moov To Learn vous invite à créer votre compte');
  assert.match(normal, /<title>Moov To Learn vous invite à créer votre compte<\/title>/);
  assert.match(balise(await lire('INV-XX-INCONNU', UA_ROBOT), 'og:title'), /Vous êtes invité/);
});
