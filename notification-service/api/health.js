export default function handler(_req, res) {
  res.status(200).json({ ok: true, push: Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY), keyConfigured: Boolean(process.env.NOTIFY_API_KEY) });
}
