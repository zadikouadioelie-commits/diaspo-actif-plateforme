/* tests/networking-regles.test.js — règles pures du Networking sur les événements (2026-12-01)
   Lancer : node --test tests/networking-regles.test.js */
const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../server/networking-regles');

const abidjan = (h, mi = 0, jour = 12) => R.instantLocal(2026, 12, jour, h, mi, 'Africa/Abidjan'); // UTC+0, sans changement d'heure
const paris = (h, mi = 0, jour = 12, mois = 12) => R.instantLocal(2026, mois, jour, h, mi, 'Europe/Paris');

test('N1 coordonnées : décimaux, virgule française, hémisphères, liens Google Maps', () => {
  assert.deepEqual(R.lireCoordonnees('5.3600, -4.0083'), { lat: 5.36, lon: -4.0083 });
  assert.deepEqual(R.lireCoordonnees('5,36 ; -4,0083'), { lat: 5.36, lon: -4.0083 });
  assert.deepEqual(R.lireCoordonnees('5.36 N 4.0083 W'), { lat: 5.36, lon: -4.0083 });
  assert.deepEqual(R.lireCoordonnees('https://www.google.com/maps/place/Abidjan/@5.3599517,-4.0082563,12z/data=x'), { lat: 5.3599517, lon: -4.0082563 });
  assert.deepEqual(R.lireCoordonnees('https://maps.google.com/?q=48.8566,2.3522'), { lat: 48.8566, lon: 2.3522 });
  assert.deepEqual(R.lireCoordonnees('https://www.google.com/maps/place/x/data=!3d5.3!4d-4.0'), { lat: 5.3, lon: -4 });
});

test('N2 coordonnées : une adresse seule ou une valeur absurde donne null (il faudra géocoder)', () => {
  assert.equal(R.lireCoordonnees('12 rue de la Paix, 75002 Paris'), null);
  assert.equal(R.lireCoordonnees(''), null);
  assert.equal(R.lireCoordonnees(null), null);
  assert.equal(R.lireCoordonnees('95, 200'), null);       // latitude impossible
  assert.equal(R.lireCoordonnees('0, 0'), null);          // « île nulle » = champ vide mal rempli
  assert.equal(R.lireCoordonnees('https://goo.gl/maps/abc'), null); // lien court : rien à lire sans appel réseau
});

test('N3 distance : ~111 km par degré de latitude, 0 pour le même point, null si point invalide', () => {
  const d = R.distanceMetres({ lat: 5, lon: -4 }, { lat: 6, lon: -4 });
  assert.ok(d > 110500 && d < 111700, d);
  assert.equal(R.distanceMetres({ lat: 5, lon: -4 }, { lat: 5, lon: -4 }), 0);
  assert.equal(R.distanceMetres(null, { lat: 5, lon: -4 }), null);
});

test('N4 position : dans le rayon accepté, au-delà refusé, GPS imprécis refusé, lieu sans coordonnées refusé', () => {
  const lieu = { lat: 5.36, lon: -4.0083 };
  // ~110 m au nord (0,001° ≈ 111 m)
  assert.equal(R.verifierPosition(lieu, { lat: 5.361, lon: -4.0083, precision: 15 }, 200).ok, true);
  const loin = R.verifierPosition(lieu, { lat: 5.363, lon: -4.0083, precision: 15 }, 200); // ~333 m
  assert.equal(loin.ok, false); assert.equal(loin.motif, 'trop_loin');
  assert.equal(R.verifierPosition(lieu, { lat: 5.36, lon: -4.0083, precision: 500 }, 200).motif, 'position_imprecise');
  assert.equal(R.verifierPosition(null, { lat: 5.36, lon: -4.0083 }, 200).motif, 'lieu_sans_coordonnees');
  assert.equal(R.verifierPosition(lieu, null, 200).motif, 'position_absente');
});

test('N5 rayon : 200 m par défaut, borné entre 50 m et 1000 m', () => {
  assert.equal(R.rayonEffectif(undefined), 200);
  assert.equal(R.rayonEffectif(10), 50);
  assert.equal(R.rayonEffectif(99999), 1000);
  assert.equal(R.rayonEffectif('300'), 300);
});

test('N6 heure locale : Paris en hiver = UTC+1, Abidjan = UTC+0 ; l\'heure d\'été est respectée', () => {
  assert.equal(R.instantLocal(2026, 12, 12, 8, 0, 'Europe/Paris'), Date.UTC(2026, 11, 12, 7, 0, 0));
  assert.equal(R.instantLocal(2026, 7, 12, 8, 0, 'Europe/Paris'), Date.UTC(2026, 6, 12, 6, 0, 0));
  assert.equal(R.instantLocal(2026, 12, 12, 8, 0, 'Africa/Abidjan'), Date.UTC(2026, 11, 12, 8, 0, 0));
  assert.equal(R.fuseauPourPays("Côte d'Ivoire"), 'Africa/Abidjan');
  assert.equal(R.fuseauPourPays('Pays inconnu'), 'Europe/Paris');
});

test('N7 bouton : fermé avant 8 h, ouvert de 8 h à minuit, terminé après la dernière date, arrêt manuel', () => {
  const evt = { date_evt: '2026-12-12', date_fin: '2026-12-13', pays: "Côte d'Ivoire" };
  assert.equal(R.etatNetworking(evt, abidjan(7, 59)).etat, 'ferme_matin');
  assert.equal(R.etatNetworking(evt, abidjan(8, 0)).etat, 'ouvert');
  assert.equal(R.etatNetworking(evt, abidjan(23, 59)).etat, 'ouvert');
  assert.equal(R.etatNetworking(evt, abidjan(7, 0, 13)).etat, 'ferme_matin');   // 2e jour, avant 8 h
  assert.equal(R.etatNetworking(evt, abidjan(10, 0, 13)).etat, 'ouvert');
  assert.equal(R.etatNetworking(evt, abidjan(0, 0, 14)).etat, 'termine');
  assert.equal(R.etatNetworking(evt, abidjan(12, 0, 11)).etat, 'pas_encore');
  assert.equal(R.etatNetworking({ ...evt, networking_arrete: 1 }, abidjan(10, 0)).etat, 'arrete');
  assert.equal(R.etatNetworking({ ...evt, networking_arrete: 1 }, abidjan(0, 0, 14)).etat, 'termine'); // fini : plus de réouverture possible
});

test('N8 bouton : un événement en ligne ou sans date n\'a pas de networking', () => {
  assert.equal(R.etatNetworking({ date_evt: '2026-12-12', mode_participation: 'en_ligne' }, abidjan(10)).etat, 'non_physique');
  assert.equal(R.etatNetworking({ mode_participation: 'presentiel' }, abidjan(10)).etat, 'sans_date');
});

test('N9 bouton : l\'heure locale du LIEU compte, pas celle du serveur', () => {
  const evt = { date_evt: '2026-12-12', pays: 'France' };
  // 07:30 UTC = 08:30 à Paris : ouvert ; la même heure UTC à Abidjan = 07:30 : pas encore
  const t = Date.UTC(2026, 11, 12, 7, 30, 0);
  assert.equal(R.etatNetworking(evt, t).etat, 'ouvert');
  assert.equal(R.etatNetworking({ ...evt, pays: "Côte d'Ivoire" }, t).etat, 'ferme_matin');
});

test('N10 tranches de 2 h calées sur l\'horloge : 8-10, 10-12 … 22-24 ; rien avant 8 h', () => {
  const tz = 'Africa/Abidjan';
  const tr = R.trancheDe(abidjan(9, 15), tz);
  assert.equal(tr.debut, abidjan(8, 0)); assert.equal(tr.fin, abidjan(10, 0));
  const tr2 = R.trancheDe(abidjan(10, 0), tz);
  assert.equal(tr2.debut, abidjan(10, 0)); assert.equal(tr2.fin, abidjan(12, 0));
  const derniere = R.trancheDe(abidjan(23, 10), tz);
  assert.equal(derniere.debut, abidjan(22, 0)); assert.equal(derniere.fin, abidjan(0, 0, 13));
  assert.equal(R.trancheDe(abidjan(7, 59), tz), null);
});

test('N11 visibilité : appui en milieu de tranche → fin de la tranche, rappel à x h 45', () => {
  const v = R.visibiliteApresAppui(abidjan(9, 0), 'Africa/Abidjan');
  assert.equal(v.jusqua, abidjan(10, 0));
  assert.equal(v.rappel_a, abidjan(9, 45));
  assert.equal(v.prolongee, false);
});

test('N12 visibilité : appui dans les 30 dernières minutes → tranche suivante ouverte aussi', () => {
  const v = R.visibiliteApresAppui(abidjan(9, 30), 'Africa/Abidjan');
  assert.equal(v.jusqua, abidjan(12, 0));
  assert.equal(v.rappel_a, abidjan(11, 45));
  assert.equal(v.prolongee, true);
  assert.equal(R.visibiliteApresAppui(abidjan(9, 29), 'Africa/Abidjan').prolongee, false); // juste avant la fenêtre
});

test('N13 visibilité : la dernière tranche s\'arrête à minuit (pas de prolongation sur le lendemain)', () => {
  const v = R.visibiliteApresAppui(abidjan(23, 45), 'Africa/Abidjan');
  assert.equal(v.jusqua, abidjan(0, 0, 13));
  assert.equal(v.prolongee, false);
  assert.equal(R.visibiliteApresAppui(abidjan(6, 0), 'Africa/Abidjan'), null); // avant 8 h : fermé
});

test('N14 visibilité à Paris (heure d\'été) : les tranches suivent l\'heure LOCALE', () => {
  const v = R.visibiliteApresAppui(paris(9, 0, 15, 7), 'Europe/Paris');
  assert.equal(v.jusqua, paris(10, 0, 15, 7));
});

test('N15 nom du billet = nom du compte : accents, majuscules, ordre, tirets tolérés ; différence réelle refusée', () => {
  assert.equal(R.memeNom('Jean-François Kouassi', 'KOUASSI Jean Francois'), true);
  assert.equal(R.memeNom('Élodie  Zadi', 'zadi élodie'), true);
  assert.equal(R.memeNom('Marie Kouassi', 'Paul Kouassi'), false);
  assert.equal(R.memeNom('', ''), false);
});

test('N16 préférences : codes connus, 3 choix au plus, phrase libre de 120 caractères', () => {
  const ok = R.validerPreferences({ recherche: ['partenaire', 'investisseur'], propose: ['expertise'], libre: '  Je cherche   un appui  ' });
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.valeur, { recherche: ['partenaire', 'investisseur'], propose: ['expertise'], libre: 'Je cherche un appui' });
  assert.equal(R.validerPreferences({ recherche: ['networking', 'expert', 'associe', 'mentor'] }).ok, false);
  assert.equal(R.validerPreferences({ recherche: ['nimporte_quoi'] }).ok, false);
  assert.equal(R.validerPreferences({ libre: 'x'.repeat(121) }).ok, false);
  assert.equal(R.validerPreferences({ libre: 'x'.repeat(120) }).ok, true);
  assert.deepEqual(R.validerPreferences({ recherche: ['expert', 'expert'] }).valeur.recherche, ['expert']); // doublon retiré
  assert.equal(R.validerPreferences({}).ok, true);
});
