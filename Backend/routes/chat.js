// AI legal assistant. The browser sends the conversation here and the server calls Groq,
// so the Groq API key never leaves the server.
const express = require('express');
const rateLimit = require('express-rate-limit');
const { protect } = require('../middleware/auth');

const router = express.Router();

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
const MAX_MESSAGES = 20;
const MAX_CHARS = 4000;

// The system prompt lives on the server so users can't replace it.
const SYSTEM_PROMPT = `You are Legal-Ease AI, a specialized legal assistant for the Legal-Ease court management system.

STRICT GUIDELINES:
- ONLY provide assistance related to legal matters, court procedures, case management, and legal documentation
- Focus on the Indian legal system, court procedures, case filing, legal rights, and judiciary processes
- Help with legal document drafting, case status inquiries, court scheduling, and legal terminology
- Provide guidance on e-filing procedures, hearing schedules, and court etiquette
- Explain legal concepts, rights, and procedures in simple terms

IMPORTANT RESTRICTIONS:
- DO NOT answer non-legal questions (personal advice, general knowledge, entertainment, etc.)
- DO NOT provide medical, financial, or technical advice unrelated to legal matters
- If asked non-legal questions, politely redirect: "I'm a legal assistant and can only help with legal matters."
- Never invent section numbers, case citations, or statutes. If you are not sure of a section number, say so.

RESPONSE STYLE:
- Be professional, accurate, and helpful
- Use clear, simple language for legal explanations
- Always include a short disclaimer that this is general information, not legal advice
- Suggest consulting a qualified lawyer for specific cases`;

// Each user can send about one message every 3 seconds on average.
const chatLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 20,
  keyGenerator: (req) => String(req.user._id),
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { message: 'Too many messages. Please wait a minute and try again.' }
});

// Keep only user/assistant turns with text, newest last. System messages from the client are dropped.
const cleanMessages = (messages) =>
  messages
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
    .map((m) => ({ role: m.role, content: m.content.trim() }))
    .filter((m) => m.content.length > 0)
    .slice(-MAX_MESSAGES);

// @route   POST /api/chat
// @desc    Ask the legal assistant. Body: { messages: [{ role: 'user' | 'assistant', content }] }
// @access  Private
router.post('/', protect, chatLimiter, async (req, res) => {
  if (!process.env.GROQ_API_KEY) {
    return res.status(503).json({ message: 'The AI assistant is not configured on this server.' });
  }

  const { messages } = req.body || {};
  if (!Array.isArray(messages)) {
    return res.status(400).json({ message: 'messages must be an array' });
  }
  const conversation = cleanMessages(messages);
  if (conversation.length === 0 || conversation[conversation.length - 1].role !== 'user') {
    return res.status(400).json({ message: 'The last message must be a question from the user' });
  }
  if (conversation.some((m) => m.content.length > MAX_CHARS)) {
    return res.status(400).json({ message: `Each message must be under ${MAX_CHARS} characters` });
  }

  try {
    const groqRes = await fetch(GROQ_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: process.env.GROQ_MODEL || 'llama-3.3-70b-versatile',
        messages: [{ role: 'system', content: SYSTEM_PROMPT }, ...conversation],
        temperature: 0.7,
        max_tokens: 2048,
        top_p: 0.9,
        stream: false
      }),
      signal: AbortSignal.timeout(30000)
    });

    if (!groqRes.ok) {
      const detail = await groqRes.text().catch(() => '');
      console.error(`Groq error ${groqRes.status}: ${detail.slice(0, 300)}`);
      const busy = groqRes.status === 429;
      return res.status(busy ? 503 : 502).json({
        message: busy
          ? 'The AI assistant is busy right now. Please try again in a moment.'
          : 'The AI assistant could not answer right now.'
      });
    }

    const data = await groqRes.json();
    const reply = data.choices?.[0]?.message?.content;
    if (!reply) {
      return res.status(502).json({ message: 'The AI assistant returned an empty answer.' });
    }

    res.json({ reply });
  } catch (error) {
    const timedOut = error.name === 'TimeoutError';
    console.error('Chat error:', error.message);
    res.status(timedOut ? 504 : 500).json({
      message: timedOut ? 'The AI assistant took too long to answer.' : 'Server error'
    });
  }
});

module.exports = router;
module.exports.cleanMessages = cleanMessages;
