// Vercel Serverless Function: POST /api/verify-machine
// Phase 2 dedicated AI Image Verification endpoint for Parent-Child machine variants.
// Delegates directly to the shared /api/gemini serverless handler with action="verify_machine_variant_photo".

import geminiHandler from './gemini.js';

export default async function verifyMachineHandler(req, res) {
  if (req && req.method === 'POST') {
    const parsedBody =
      typeof req.body === 'string'
        ? (() => {
            try {
              return JSON.parse(req.body);
            } catch {
              return {};
            }
          })()
        : req.body || {};

    req.body = {
      ...parsedBody,
      action: 'verify_machine_variant_photo'
    };
  }
  return geminiHandler(req, res);
}
