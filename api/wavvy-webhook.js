const crypto = require('node:crypto');

// Temporary diagnostic only. No publishing, downloads or database writes.
const fields = new Set(('event eventType type action data payload body message messages msg key messageId id sessionId session fromMe from to sender recipient remoteJid participant chatId isGroup isSelf self timestamp text content caption conversation extendedTextMessage videoMessage imageMessage documentMessage media mediaUrl mediaId downloadUrl url mimetype mimeType fileName fileLength hasMedia quotedMessage quotedMsg quotedMessageId replyTo replyToId contextInfo stanzaId status messageType mediaType').split(' '));
const types = new Set(['video','image','text','chat','document','audio','videoMessage','imageMessage','extendedTextMessage','conversation','message','message.received','message.sent','messages.upsert','message_received','message_sent','incoming_message','outgoing_message','session.status','message.status','notify','append']);

module.exports = function(req,res) {
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  if (req.method !== 'POST') return res.status(405).json({error:'POST required'});
  const secret = process.env.WAVVY_WEBHOOK_SECRET || '';
  if (!/^[A-Za-z0-9+/]{43}=$/.test(secret) || Buffer.from(secret,'base64').length !== 32) return res.status(503).json({error:'Diagnostic unavailable'});
  const expected = Buffer.from(secret,'base64').toString('base64url');
  const given = req.query?.k;
  if (typeof given !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(given) || !crypto.timingSafeEqual(Buffer.from(given),Buffer.from(expected))) return res.status(401).json({error:'Unauthorized'});
  try {
    let body = req.body;
    if (typeof body === 'string') body = JSON.parse(body);
    if (!body || typeof body !== 'object') return res.status(400).json({error:'JSON required'});
    const shape = {}, signals = {};
    let nodes = 0;
    function visit(value,path,depth) {
      if (++nodes > 250 || depth > 9 || !value || typeof value !== 'object') return;
      if (Array.isArray(value)) { value.slice(0,3).forEach((v,i)=>visit(v,`${path}[${i}]`,depth+1)); return; }
      for (const [k,v] of Object.entries(value)) {
        if (!fields.has(k) || nodes > 250) continue;
        const p = path ? `${path}.${k}` : k;
        if (Object.keys(shape).length >= 100) return;
        shape[p] = v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v;
        if (['fromMe','isSelf','self','hasMedia','isGroup'].includes(k) && typeof v === 'boolean') signals[p] = v;
        if (['event','eventType','type','messageType','mediaType','mimetype','mimeType'].includes(k) && typeof v === 'string') signals[p] = types.has(v) || /^(video|image|audio)\/[a-z0-9.+-]{1,30}$/.test(v) ? v : 'other';
        if (['text','content','caption','conversation','message','body'].includes(k) && typeof v === 'string' && v.trim().toLowerCase() === 'auto ai') signals[p+'.isTestApproval'] = true;
        if (v && typeof v === 'object') visit(v,p,depth+1);
      }
    }
    visit(body,'',0);
    const signatureHeaders = ['x-webhook-signature','x-wavvy-signature','x-signature','x-hub-signature-256','x-webhook-timestamp','x-wavvy-timestamp','authorization','x-api-key'].filter(h=>Object.hasOwn(req.headers||{},h));
    console.log('WAVVY_DIAGNOSTIC '+JSON.stringify({shape,signals,signatureHeaders}));
    return res.status(200).json({ok:true,mode:'diagnostic-only'});
  } catch { return res.status(400).json({error:'Invalid JSON'}); }
};
