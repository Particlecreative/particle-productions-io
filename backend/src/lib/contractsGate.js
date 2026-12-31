/**
 * In front of /api/contracts (31 Dec 2026). A contract is read and changed by people signed in to CP; the only doors
 * without a sign-in are the signer's own: /sign/<contract>/<their token>… and sending the signed PDF (checked by
 * lib/signedPdf.js). Changing one also needs Editor or Admin — before, being signed in was enough to delete a contract.
 */
const { verifyJWT, requireEditor } = require('../middleware/auth');

const SIGNER = /^\/sign\/[^/]+\/[^/]+(\/completed|\/pdf)?\/?$/;
const SIGNED_PDF = /^\/[^/]+\/upload-signed-pdf\/?$/;
const isSigner = (method, path) => SIGNER.test(path) || (method === 'POST' && SIGNED_PDF.test(path));

module.exports = function contractsGate(req, res, next) {
  if (req.method === 'OPTIONS' || isSigner(req.method, req.path)) return next();
  verifyJWT(req, res, () => (/^(GET|HEAD)$/.test(req.method) ? next() : requireEditor(req, res, next)));
};
module.exports.isSigner = isSigner;
