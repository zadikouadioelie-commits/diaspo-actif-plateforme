/* tests/networking-lieu.test.js — situer le lieu d'un événement (2026-12-10)
   Lancer : node --test tests/networking-lieu.test.js */
const test = require('node:test');
const assert = require('node:assert/strict');
const { situerLieu, hoteAutorise } = require('../server/networking-lieu');

const faux = (reponse) => { const appels = []; const f = async (url, o) => { appels.push(url); return typeof reponse === 'function' ? reponse(url, o) : reponse; }; f.appels = appels; return f; };
const temps = () => 0;

test('L1 position envoyée depuis WhatsApp / lien Google Maps : coordonnées EXACTES, aucun appel réseau', async () => {
  const f = faux(null);
  const r = await situerLieu('https://maps.google.com/?q=5.3599517,-4.0082563', { fetchImpl: f });
  assert.deepEqual([r.lat, r.lon, r.source, r.exact], [5.3599517, -4.0082563, 'coordonnees', true]);
  assert.equal(f.appels.length, 0);
  const r2 = await situerLieu('5.36, -4.0083', { fetchImpl: f });
  assert.equal(r2.source, 'coordonnees');
  assert.equal(f.appels.length, 0);
});

test('L2 lien court Google Maps : la redirection est suivie et les coordonnées lues', async () => {
  const f = faux({ ok: true, url: 'https://www.google.com/maps/place/Salle/@5.3012,-3.9876,17z/data=x' });
  const r = await situerLieu('https://maps.app.goo.gl/AbCdEf123', { fetchImpl: f });
  assert.deepEqual([r.lat, r.lon, r.source, r.exact], [5.3012, -3.9876, 'lien_court', true]);
  assert.equal(f.appels.length, 1);
});

test('L3 lien quelconque : jamais suivi (aucun appel), même s\'il ressemble à un lien de carte', async () => {
  const f = faux({ ok: true, url: 'https://exemple.test/@5,-4' });
  assert.equal(await situerLieu('https://exemple.test/lien', { fetchImpl: f }), null);
  assert.equal(await situerLieu('http://maps.app.goo.gl/x', { fetchImpl: f }), null); // pas en https
  assert.equal(await situerLieu('https://127.0.0.1/admin', { fetchImpl: f }), null);
  assert.equal(f.appels.length, 0);
});

test('L4 lien court dont la redirection sort de la liste blanche ou ne contient pas de coordonnées : null', async () => {
  assert.equal(await situerLieu('https://maps.app.goo.gl/x', { fetchImpl: faux({ ok: true, url: 'https://autre.test/@5,-4' }) }), null);
  assert.equal(await situerLieu('https://maps.app.goo.gl/x', { fetchImpl: faux({ ok: true, url: 'https://www.google.com/maps/place/Salle' }) }), null);
});

test('L5 adresse écrite : géocodeur public, résultat APPROCHÉ (à confirmer par l\'organisateur)', async () => {
  const f = faux({ ok: true, json: async () => [{ lat: '5.3167', lon: '-4.0333' }] });
  const r = await situerLieu('Boulevard de Marseille, Abidjan', { fetchImpl: f, maintenant: temps });
  assert.deepEqual([r.lat, r.lon, r.source, r.exact], [5.3167, -4.0333, 'adresse', false]);
  assert.match(f.appels[0], /^https:\/\/nominatim\.openstreetmap\.org\/search\?/);
  assert.match(f.appels[0], /q=Boulevard%20de%20Marseille%2C%20Abidjan/);
});

test('L6 adresse introuvable, service en panne, réponse absurde, texte trop court ou vide : null, jamais d\'erreur', async () => {
  assert.equal(await situerLieu('Rue inconnue de nulle part', { fetchImpl: faux({ ok: true, json: async () => [] }), maintenant: temps }), null);
  assert.equal(await situerLieu('Rue inconnue de nulle part', { fetchImpl: faux({ ok: false }), maintenant: temps }), null);
  assert.equal(await situerLieu('Rue inconnue de nulle part', { fetchImpl: async () => { throw new Error('réseau'); }, maintenant: temps }), null);
  assert.equal(await situerLieu('Rue inconnue de nulle part', { fetchImpl: faux({ ok: true, json: async () => [{ lat: 'x', lon: 'y' }] }), maintenant: temps }), null);
  assert.equal(await situerLieu('12', { fetchImpl: faux(null) }), null);
  assert.equal(await situerLieu('', { fetchImpl: faux(null) }), null);
  assert.equal(await situerLieu(null, { fetchImpl: faux(null) }), null);
});

test('L7 sans fonction réseau disponible : seules les coordonnées écrites passent', async () => {
  assert.equal(await situerLieu('Boulevard de Marseille, Abidjan', { fetchImpl: null }), null);
  assert.equal((await situerLieu('5.36, -4.0083', { fetchImpl: null })).exact, true);
});

test('L8 liste blanche : hôtes Google en https seulement ; google.com seulement sous /maps', () => {
  assert.equal(hoteAutorise('https://maps.app.goo.gl/x'), true);
  assert.equal(hoteAutorise('https://www.google.com/maps/place/x'), true);
  assert.equal(hoteAutorise('https://www.google.com/search?q=x'), false);
  assert.equal(hoteAutorise('https://evil-google.com/maps'), false);
  assert.equal(hoteAutorise('https://maps.app.goo.gl.evil.test/x'), false);
  assert.equal(hoteAutorise('not a url'), false);
});
