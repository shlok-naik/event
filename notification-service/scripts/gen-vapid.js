import webpush from 'web-push';
const k = webpush.generateVAPIDKeys();
console.log(`# Add to notification-service/.env  (and to Vercel project env vars)\nVAPID_PUBLIC_KEY=${k.publicKey}\nVAPID_PRIVATE_KEY=${k.privateKey}\n\n# Add to frontend/.env  (public key only – safe to expose)\nVITE_VAPID_PUBLIC_KEY=${k.publicKey}`);
