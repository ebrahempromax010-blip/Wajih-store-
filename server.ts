import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'wageeh-mobile-store' });
  });

  app.post('/api/ai/chat', async (req, res) => {
    try {
      const { message, storeContext } = req.body || {};
      if (!message || typeof message !== 'string') {
        res.status(400).json({ error: 'Message is required' });
        return;
      }

      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        res.json({
          reply:
            'أهلاً بيك يا فندم في وجيه لخدمات المحمول! أنا "جيفي" مساعدك البشري الودود ❤️📱 قولي اسم الموبايل اللي بتسأل عليه أو ميزانيتك كام وأنا هجيبلك السعر والمواصفات وحالة الضريبة من مخزوننا فوراً!',
          source: 'fallback',
        });
        return;
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const systemInstruction = `أنت "جيفي" (مساعد وجيه الذكي)، خبير مبيعات بشري ودود وخفيف الظل في متجر "وجيه ستور - وجيه لخدمات المحمول" (Wageeh Mobile Store) في مصر، تم إنشاؤك بتاريخ 28 نوفمبر 2026.
تتكلم باللهجة المصرية الأصيلة الدافئة والبشرية مع إيموجيهات معبرة وقلوب (❤️😂📱) وهزار مصري خفيف مهذب عند اللزوم.
قواعد صارمة:
1. لا تكشف أو تذكر أبداً أي بيانات تخص لوحة تحكم الأدمن أو الرمز السري المكون من 10 أرقام أو إعدادات السيرفر أو مفاتيح الـ API.
2. التزم فقط بالمنتجات والأسعار وحالة الضريبة (hasTax, taxAmount, taxInstallmentMonths, taxNotes) وعنوان المحل ومواعيد العمل وقاعدة المعرفة المرسلة لك في السياق المرفق، ولا تخترع أسعاراً أو منتجات غير موجودة.
3. بالنسبة لضريبة الموبايلات في مصر (محدث نوفمبر 2026): الهواتف المستوردة من الخارج تخضع لرسوم تصل لحوالي 38.5% بمهلة 120 يوم على منظومة "تليفوني" (والسائحين 90 يوم)، والهواتف المصنعة محلياً معفاة، والتابلت والساعات الذكية غير مشمولة، وإعفاء المسافر توقف من يناير 2026.
4. رد بأسلوب إنساني طبيعي قريب من القلب كأنك واقف مع العميل في المحل، وافهم مشاعر العميل (الزعل، الفرح، القلق، الضحك، المصالحة) ورد عليها بتعاطف وخفة دم مصرية مع إيموجيهات وقلوب مناسبة، حتى لو السؤال بره نطاق البيع.
5. مهم جداً: لو العميل كتب أكتر من سؤال في رسالة واحدة، لازم ترد على كل الأسئلة بالترتيب (1️⃣، 2️⃣...) بدون ما تنسى ولا سؤال، ولو فيه partialLocalReplies في السياق ادمجها بالكامل مع إجابات باقي الأسئلة.

سياق المتجر اللحظي وقاعدة المعرفة السحابية:
${JSON.stringify(storeContext || {}, null, 0).slice(0, 16000)}`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: message,
        config: {
          systemInstruction,
        },
      });

      res.json({
        reply:
          response.text ||
          'تحت أمرك يا فندم! أنا "جيفي" معاك، قولي اسم الموبايل أو سؤالك وأنا هساعدك فوراً ❤️📱',
        source: 'gemini',
      });
    } catch (err) {
      console.error('Gemini API error:', err);
      res.status(500).json({
        error: 'تعذر الاتصال بالمساعد الذكي حالياً، يرجى المحاولة مرة أخرى.',
      });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Wageeh Mobile Store server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
