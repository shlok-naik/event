// Vercel serverless entry: POST https://<your-project>.vercel.app/api/notify
import { handleNotify } from '../lib/handle.js';

export default async function handler(req, res) {
  const r = await handleNotify({ method: req.method, headers: req.headers, body: req.body }, { env: process.env });
  res.status(r.status).json(r.json);
}
