const RESEND_ENDPOINT = 'https://api.resend.com/emails';
const EVENT_NAME = 'Velocity 6.0';
const DEFAULT_OWNER_EMAIL = 'sumitabasu2407@gmail.com';
const DEFAULT_FROM = `${EVENT_NAME} <onboarding@resend.dev>`;

interface VercelRequestLike {
  method?: string;
  body?: unknown;
}

interface VercelResponseLike {
  status: (code: number) => VercelResponseLike;
  json: (payload: unknown) => void;
  setHeader: (name: string, value: string) => void;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function parseBody(rawBody: unknown): Record<string, unknown> | null {
  if (rawBody === undefined || rawBody === null) return {};
  if (typeof rawBody === 'string') {
    try {
      const parsed = JSON.parse(rawBody);
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
    } catch {
      return null;
    }
  }
  if (typeof rawBody === 'object') return rawBody as Record<string, unknown>;
  return {};
}

export default async function handler(req: VercelRequestLike, res: VercelResponseLike) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({ error: 'Method not allowed.' });
    return;
  }

  const body = parseBody(req.body);
  if (!body) {
    res.status(400).json({ error: 'Invalid JSON request body.' });
    return;
  }

  const message = typeof body.message === 'string' ? body.message.trim() : '';
  const rawId = Number.parseInt(String(body.registrationId ?? ''), 10);
  const registrationId = Number.isFinite(rawId) && rawId > 0 ? rawId : null;
  const fullName =
    typeof body.fullName === 'string' && body.fullName.trim()
      ? body.fullName.trim().slice(0, 120)
      : 'Participant';
  const phone =
    typeof body.phone === 'string' && body.phone.trim()
      ? body.phone.trim().slice(0, 40)
      : 'Not provided';

  if (!message) {
    res.status(400).json({ error: 'Please write what you would like to change or add.' });
    return;
  }
  if (message.length > 1000) {
    res.status(400).json({ error: 'Please keep your request under 1000 characters.' });
    return;
  }

  const apiKey = (process.env.RESEND_API_KEY || '').trim();
  if (!apiKey) {
    res.status(503).json({
      error:
        'Email service is not configured yet. Add RESEND_API_KEY in Vercel Settings > Environment Variables and redeploy.',
    });
    return;
  }

  const ownerEmail = (process.env.OWNER_EMAIL || DEFAULT_OWNER_EMAIL).trim().toLowerCase();
  const fromEmail = (process.env.RESEND_FROM_EMAIL || '').trim() || DEFAULT_FROM;
  const refLabel = registrationId ? `Submission #${registrationId}` : 'Registered participant';
  const sentAt = new Date().toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  const text = [
    `${EVENT_NAME} — Change / Addition Request`,
    `Reference: ${refLabel}`,
    `Name: ${fullName}`,
    `Phone no.: ${phone}`,
    `Sent: ${sentAt}`,
    '',
    'Requested change / addition:',
    message,
  ].join('\n');

  const html = `
    <div style="font-family:Inter,Arial,sans-serif;background:#110A2A;color:#F4F0FF;padding:28px;border-radius:4px;max-width:540px;">
      <h2 style="margin:0 0 6px;font-size:20px;color:#F4F0FF;">${escapeHtml(EVENT_NAME)} — Change or Addition Request</h2>
      <p style="margin:0 0 20px;font-size:13px;color:rgba(232,226,255,0.75);">${escapeHtml(refLabel)} · ${escapeHtml(sentAt)}</p>
      <table style="width:100%;border-collapse:collapse;font-size:14px;background:rgba(255,255,255,0.04);border:1px solid rgba(244,240,255,0.18);">
        <tr>
          <td style="padding:10px 14px;color:rgba(232,226,255,0.68);border-bottom:1px solid rgba(244,240,255,0.12);width:140px;">Name</td>
          <td style="padding:10px 14px;color:#FFFFFF;font-weight:600;border-bottom:1px solid rgba(244,240,255,0.12);">${escapeHtml(fullName)}</td>
        </tr>
        <tr>
          <td style="padding:10px 14px;color:rgba(232,226,255,0.68);border-bottom:1px solid rgba(244,240,255,0.12);">Phone no.</td>
          <td style="padding:10px 14px;color:#FFFFFF;border-bottom:1px solid rgba(244,240,255,0.12);">${escapeHtml(phone)}</td>
        </tr>
        <tr>
          <td style="padding:10px 14px;color:rgba(232,226,255,0.68);vertical-align:top;">Request</td>
          <td style="padding:10px 14px;color:#FFFFFF;line-height:1.5;">${escapeHtml(message).replace(/\n/g, '<br />')}</td>
        </tr>
      </table>
    </div>
  `.trim();

  try {
    const emailRes = await fetch(RESEND_ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [ownerEmail],
        subject: `${EVENT_NAME} — Change / addition: ${fullName}`,
        text,
        html,
      }),
    });

    if (!emailRes.ok) {
      const errText = await emailRes.text().catch(() => '');
      console.error('Resend API rejected change-request email:', emailRes.status, errText.slice(0, 300));
      res.status(502).json({
        error: `Resend rejected the request (${emailRes.status}). Check RESEND_API_KEY and RESEND_FROM_EMAIL in Vercel.`,
      });
      return;
    }

    res.status(201).json({ received: true });
  } catch (err) {
    console.error('Resend change-request email failed:', err);
    res.status(502).json({
      error: 'Could not reach Resend email service. Please try again.',
    });
  }
}
