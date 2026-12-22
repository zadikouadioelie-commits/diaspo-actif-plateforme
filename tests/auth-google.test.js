/* ═══════════════════════════════════════════════════════════════════════════════════════
   tests/auth-google.test.js — « Continuer avec Google » : ce qui doit être REFUSÉ

   Un jeton d'identité, c'est une affirmation signée. Tout l'intérêt du module est dans ce qu'il
   rejette : un jeton authentiquement signé par Google mais émis pour UNE AUTRE application est
   la faille classique de cette intégration, et elle ne se voit pas à l'œil nu — le jeton est
   valide, la signature est bonne, l'e-mail est vrai. Seul le contrôle de `aud` l'arrête.

   On fabrique donc ici notre propre paire de clés, on signe de vrais jetons, et on sert les clés
   publiques par un `fetch` de substitution : aucun appel réseau, aucun compte Google nécessaire.
   ═══════════════════════════════════════════════════════════════════════════════════════ */
"use strict";

const test = require("node:test");
const assert = require("node:assert");
const crypto = require("node:crypto");

/* Le module lit GOOGLE_AUTH_CLIENT_ID et AUTH_SECRET au chargement : il faut les poser AVANT. */
const CLIENT_ID = "test-client.apps.googleusercontent.com";
process.env.GOOGLE_AUTH_CLIENT_ID = CLIENT_ID;
process.env.AUTH_SECRET = process.env.AUTH_SECRET || "secret-de-test-auth-google";

const AuthGoogle = require("../server/auth-google");

/* ── Atelier de fabrication de jetons ───────────────────────────────────────────────────── */

const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const KID = "cle-de-test-1";

/* Les clés publiques telles que Google les publie (JWKS), avec notre clé de test dedans. */
function jwks() {
  const jwk = publicKey.export({ format: "jwk" });
  return { keys: [{ ...jwk, kid: KID, alg: "RS256", use: "sig" }] };
}

/* `fetch` de substitution : répond le JWKS, sans réseau. */
function fauxFetch(reponse = jwks(), ok = true) {
  return async () => ({
    ok,
    status: ok ? 200 : 500,
    headers: new Map([["cache-control", "max-age=3600"]]),
    json: async () => reponse,
  });
}

const b64 = (o) => Buffer.from(JSON.stringify(o), "utf8").toString("base64url");

/* Fabrique un jeton signé par NOTRE clé de test, avec les claims demandés. */
function jeton(charges = {}, { entete = {}, signerAvec = privateKey } = {}) {
  const maintenantS = Math.floor(Date.now() / 1000);
  const e = b64({ alg: "RS256", kid: KID, typ: "JWT", ...entete });
  const c = b64({
    iss: "https://accounts.google.com",
    aud: CLIENT_ID,
    sub: "1234567890",
    email: "personne@exemple.com",
    email_verified: true,
    given_name: "Awa",
    family_name: "Diallo",
    iat: maintenantS,
    exp: maintenantS + 3600,
    ...charges,
  });
  const signature = crypto.sign("RSA-SHA256", Buffer.from(`${e}.${c}`), signerAvec).toString("base64url");
  return `${e}.${c}.${signature}`;
}

/* Chaque test repart d'un cache de clés vide, sinon le premier remplit le cache pour les suivants
   et l'on ne testerait plus la lecture du JWKS. */
test.beforeEach(() => AuthGoogle.oublierCles());

/* ── Ce qui doit PASSER ─────────────────────────────────────────────────────────────────── */

test("un jeton Google valide est accepté, et rend l'identité attendue", async () => {
  const identite = await AuthGoogle.verifierJetonGoogle(jeton(), { fetchImpl: fauxFetch() });
  assert.strictEqual(identite.sub, "1234567890");
  assert.strictEqual(identite.email, "personne@exemple.com");
  assert.strictEqual(identite.prenom, "Awa");
  assert.strictEqual(identite.nom, "Diallo");
});

test("l'e-mail est normalisé en minuscules — deux casses ne font pas deux comptes", async () => {
  const identite = await AuthGoogle.verifierJetonGoogle(
    jeton({ email: "Personne@Exemple.COM" }), { fetchImpl: fauxFetch() });
  assert.strictEqual(identite.email, "personne@exemple.com");
});

/* ── Ce qui doit être REFUSÉ ────────────────────────────────────────────────────────────── */

test("un jeton émis pour UNE AUTRE application est refusé (contrôle de `aud`)", async () => {
  /* Le piège central : signature parfaite, e-mail réel, émetteur Google — mais le jeton a été
     délivré à une autre application. Sans ce contrôle, n'importe quel site tiers utilisant
     Google pourrait nous présenter les jetons de SES visiteurs et ouvrir leurs comptes ici. */
  await assert.rejects(
    () => AuthGoogle.verifierJetonGoogle(jeton({ aud: "autre-client.apps.googleusercontent.com" }), { fetchImpl: fauxFetch() }),
    /autre application/i
  );
});

test("une adresse non vérifiée par Google est refusée", async () => {
  await assert.rejects(
    () => AuthGoogle.verifierJetonGoogle(jeton({ email_verified: false }), { fetchImpl: fauxFetch() }),
    /n'est pas vérifiée/i
  );
});

test("un jeton expiré est refusé", async () => {
  const vieux = Math.floor(Date.now() / 1000) - 7200;
  await assert.rejects(
    () => AuthGoogle.verifierJetonGoogle(jeton({ iat: vieux, exp: vieux + 3600 }), { fetchImpl: fauxFetch() }),
    /expiré/i
  );
});

test("un jeton signé par une autre clé est refusé", async () => {
  const intrus = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  await assert.rejects(
    () => AuthGoogle.verifierJetonGoogle(jeton({}, { signerAvec: intrus.privateKey }), { fetchImpl: fauxFetch() }),
    /signature/i
  );
});

test("un émetteur inattendu est refusé", async () => {
  await assert.rejects(
    () => AuthGoogle.verifierJetonGoogle(jeton({ iss: "https://accounts.exemple.com" }), { fetchImpl: fauxFetch() }),
    /émetteur/i
  );
});

test("un algorithme autre que RS256 est refusé (pas d'alg:none)", async () => {
  /* « alg: none » est l'attaque la plus ancienne sur les JWT : si on faisait confiance à l'en-tête
     pour choisir la vérification, un jeton sans signature passerait. */
  const e = b64({ alg: "none", kid: KID });
  const c = b64({ iss: "https://accounts.google.com", aud: CLIENT_ID, sub: "x", email: "a@b.c", email_verified: true, exp: Math.floor(Date.now() / 1000) + 600 });
  await assert.rejects(
    () => AuthGoogle.verifierJetonGoogle(`${e}.${c}.`, { fetchImpl: fauxFetch() }),
    /type inattendu/i
  );
});

test("un jeton mal formé est refusé proprement, sans exception brute", async () => {
  await assert.rejects(() => AuthGoogle.verifierJetonGoogle("pas-un-jeton", { fetchImpl: fauxFetch() }), /mal formé/i);
  await assert.rejects(() => AuthGoogle.verifierJetonGoogle("", { fetchImpl: fauxFetch() }), /absent/i);
  await assert.rejects(() => AuthGoogle.verifierJetonGoogle(null, { fetchImpl: fauxFetch() }), /absent/i);
});

/* ── Le scellé de pré-inscription ───────────────────────────────────────────────────────── */

test("le scellé de pré-inscription fait l'aller-retour", () => {
  const scelle = AuthGoogle.signerPreInscription({ sub: "42", email: "a@b.c", prenom: "Awa", nom: "Diallo" });
  const relu = AuthGoogle.verifierPreInscription(scelle);
  assert.strictEqual(relu.sub, "42");
  assert.strictEqual(relu.email, "a@b.c");
  assert.strictEqual(relu.prenom, "Awa");
});

test("un scellé modifié est refusé — on ne change pas l'e-mail en route", () => {
  /* Le cas qui compte : quelqu'un intercepte son propre scellé et y remplace l'adresse par celle
     d'un tiers pour créer un compte en son nom. La signature doit l'arrêter. */
  const scelle = AuthGoogle.signerPreInscription({ sub: "42", email: "a@b.c" });
  const charge = JSON.parse(Buffer.from(scelle.split(".")[0], "base64url").toString("utf8"));
  charge.email = "victime@exemple.com";
  const falsifie = Buffer.from(JSON.stringify(charge), "utf8").toString("base64url") + "." + scelle.split(".")[1];
  assert.throws(() => AuthGoogle.verifierPreInscription(falsifie), /expirée|Recommencez/i);
});

test("un scellé expiré est refusé", () => {
  const ilYAVingtMinutes = () => Date.now() - 20 * 60 * 1000;
  const scelle = AuthGoogle.signerPreInscription({ sub: "42", email: "a@b.c" }, { maintenant: ilYAVingtMinutes });
  assert.throws(() => AuthGoogle.verifierPreInscription(scelle), /expirée/i);
});

test("un scellé vide ou tronqué est refusé proprement", () => {
  assert.throws(() => AuthGoogle.verifierPreInscription(""), /Recommencez/i);
  assert.throws(() => AuthGoogle.verifierPreInscription("abc"), /Recommencez/i);
  assert.throws(() => AuthGoogle.verifierPreInscription("abc.def"), /Recommencez/i);
});
