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

  const fullName = typeof body.fullName === 'string' ? body.fullName.trim().slice(0, 120) : '';
  const phone = typeof body.phone === 'string' ? body.phone.trim().slice(0, 40) : '';
  const interestedIn =
    typeof body.interestedIn === 'string' ? body.interestedIn.trim().slice(0, 500) : '';

  const errors: Record<string, string> = {};
  if (fullName.length < 2) errors.fullName = 'Please enter your name.';
  if (phone.replace(/\D/g, '').length < 7) errors.phone = 'Please enter a valid phone number.';
  if (!interestedIn) errors.interestedIn = 'Please write what you are interested in.';

  if (Object.keys(errors).length > 0) {
    res.status(400).json({
      error: 'Please check the highlighted fields and try again.',
      errors,
    });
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
  const registration = {
    id: Math.floor(Date.now() / 1000),
    fullName,
    phone,
    interestedIn,
    createdAt: new Date().toISOString(),
  };

  const submittedAt = new Date(registration.createdAt).toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  const text = [
    `${EVENT_NAME} — New Participation`,
    `Name: ${fullName}`,
    `Phone no.: ${phone}`,
    `Interested in: ${interestedIn}`,
    `Submitted: ${submittedAt}`,
    `Submission ID: #${registration.id}`,
  ].join('\n');

  const html = `
    <div style="font-family:Inter,Arial,sans-serif;background:#110A2A;color:#F4F0FF;padding:28px;border-radius:4px;max-width:540px;">
      <h2 style="margin:0 0 6px;font-size:20px;color:#F4F0FF;">New ${escapeHtml(EVENT_NAME)} Participation</h2>
      <p style="margin:0 0 20px;font-size:13px;color:rgba(232,226,255,0.75);">Submission #${registration.id} · ${escapeHtml(submittedAt)}</p>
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
          <td style="padding:10px 14px;color:rgba(232,226,255,0.68);">Interested in</td>
          <td style="padding:10px 14px;color:#FFFFFF;">${escapeHtml(interestedIn)}</td>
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
        subject: `${EVENT_NAME} — New participation: ${fullName}`,
        text,
        html,
      }),
    });

    if (!emailRes.ok) {
      const errText = await emailRes.text().catch(() => '');
      console.error('Resend API rejected email:', emailRes.status, errText.slice(0, 300));
      res.status(502).json({
        error: `Resend rejected the email (${emailRes.status}). Check RESEND_API_KEY and RESEND_FROM_EMAIL in Vercel.`,
      });
      return;
    }

    res.status(201).json({ registration });
  } catch (err) {
    console.error('Resend email request failed:', err);
    res.status(502).json({
      error: 'Could not reach Resend email service. Please try again.',
    });
  }
}
