import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import fetch from 'node-fetch';
import { nanoid } from 'nanoid';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;
const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN || '*';
const PROVIDER_API_URL = process.env.PROVIDER_API_URL || '';
const PROVIDER_API_KEY = process.env.PROVIDER_API_KEY || '';

app.use(cors({ origin: ALLOWED_ORIGIN === '*' ? true : ALLOWED_ORIGIN }));
app.use(express.json({ limit: '1mb' }));
app.use(express.static('public'));

function isValidUrl(value) {
  try {
    const parsed = new URL(value);
    return ['http:', 'https:'].includes(parsed.protocol);
  } catch {
    return false;
  }
}

function detectPlatform(url) {
  const host = new URL(url).hostname.replace(/^www\./, '').toLowerCase();
  if (host.includes('youtube.com') || host.includes('youtu.be')) return 'youtube';
  if (host.includes('instagram.com')) return 'instagram';
  if (host.includes('tiktok.com')) return 'tiktok';
  if (url.match(/\.(mp4|webm|mov|m4v|mp3|m4a|wav)(\?|$)/i)) return 'direct';
  return 'unknown';
}

async function callProvider({ url, action }) {
  if (!PROVIDER_API_URL) {
    return {
      ok: false,
      code: 'PROVIDER_NOT_CONFIGURED',
      message: 'A API de processamento ainda nao foi configurada no servidor.'
    };
  }

  const response = await fetch(PROVIDER_API_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(PROVIDER_API_KEY ? { Authorization: `Bearer ${PROVIDER_API_KEY}` } : {})
    },
    body: JSON.stringify({ url, action })
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    return {
      ok: false,
      code: 'PROVIDER_ERROR',
      message: data.message || 'Nao foi possivel processar o link com a API configurada.'
    };
  }

  return {
    ok: true,
    ...data
  };
}

app.get('/api/health', (req, res) => {
  res.json({ ok: true, app: process.env.APP_NAME || 'Criador Video Saver', providerConfigured: Boolean(PROVIDER_API_URL) });
});

app.post('/api/process', async (req, res) => {
  const { url, action } = req.body || {};
  const allowedActions = ['video', 'audio', 'subtitle'];

  if (!url || !isValidUrl(url)) {
    return res.status(400).json({ ok: false, message: 'Cole um link valido começando com http ou https.' });
  }

  if (!allowedActions.includes(action)) {
    return res.status(400).json({ ok: false, message: 'Escolha uma acao valida: video, audio ou subtitle.' });
  }

  const platform = detectPlatform(url);
  const requestId = nanoid(10);

  try {
    if (platform === 'direct') {
      return res.json({
        ok: true,
        requestId,
        platform,
        action,
        title: 'Arquivo direto',
        message: action === 'subtitle'
          ? 'Para arquivo direto, conecte uma API de transcricao para extrair legenda.'
          : 'Link direto pronto para abrir ou baixar.',
        downloadUrl: action === 'subtitle' ? null : url,
        subtitleText: action === 'subtitle' ? '' : null
      });
    }

    const providerResult = await callProvider({ url, action });

    if (!providerResult.ok) {
      return res.status(501).json({
        ok: false,
        requestId,
        platform,
        action,
        code: providerResult.code,
        message: providerResult.message,
        setup: 'Configure PROVIDER_API_URL e PROVIDER_API_KEY no arquivo .env ou nas variaveis do Render.'
      });
    }

    return res.json({ ok: true, requestId, platform, action, ...providerResult });
  } catch (error) {
    return res.status(500).json({ ok: false, requestId, message: 'Erro interno ao processar o pedido.' });
  }
});

app.listen(PORT, () => {
  console.log(`Servidor rodando na porta ${PORT}`);
});
