import type {
  WanAspectRatio,
  WanBlueprintRequest,
  WanBrandContext,
  WanReelBlueprint,
  WanReelScene,
} from './types.ts';

const GROQ_ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions';

const DEFAULT_NEGATIVE =
  'blurry, distorted, low quality, jittery motion, watermark, unreadable text, extra limbs, deformed';

function frameDescription(aspectRatio: WanAspectRatio): string {
  if (aspectRatio === '16:9') return '16:9 horizontal widescreen cinema framing';
  if (aspectRatio === '1:1') return '1:1 balanced square framing';
  return '9:16 vertical portrait Reel framing';
}

function buildFallbackBlueprint(
  brand: WanBrandContext,
  concept: string,
  sceneCount: number,
  aspectRatio: WanAspectRatio
): WanReelBlueprint {
  const safeCount = Math.max(1, Math.min(5, sceneCount));
  const summary = brand.summary?.trim() || `${brand.name} signature craft`;
  const tone = brand.tone?.trim() || 'Editorial luxury minimalism';
  const differentiator = brand.differentiator?.trim() || summary;
  const topic = concept.trim() || `${brand.name} showcase`;
  const framing = frameDescription(aspectRatio);
  const tagBase =
    brand.name.toLowerCase().replace(/[^a-z0-9]/g, '') || 'brandreel';

  const templates: WanReelScene[] = [
    {
      index: 1,
      durationSec: 4,
      visualPrompt: `Cinematic macro shot introducing ${topic} for ${brand.name}, warm sculptural rim lighting, slow dolly push-in, crisp surface texture, ${tone} mood, ${framing}, smooth natural motion`,
      negativePrompt: DEFAULT_NEGATIVE,
      onScreenText: `Meet ${brand.name}`,
      cameraNote: 'Slow push-in · 50mm macro',
    },
    {
      index: 2,
      durationSec: 4,
      visualPrompt: `Smooth lateral tracking shot revealing ${summary} made with ${differentiator}, warm natural highlights and tactile reflections, ${framing}, clean studio depth`,
      negativePrompt: DEFAULT_NEGATIVE,
      onScreenText: differentiator.slice(0, 44),
      cameraNote: 'Smooth lateral glide',
    },
    {
      index: 3,
      durationSec: 4,
      visualPrompt: `Atmospheric closing hero shot of ${brand.name} centerpiece in soft ambient light with subtle floating dust motes, gentle orbital camera settle, refined commercial finish, ${framing}`,
      negativePrompt: DEFAULT_NEGATIVE,
      onScreenText: 'Explore now',
      cameraNote: 'Gentle orbital settle',
    },
    {
      index: 4,
      durationSec: 4,
      visualPrompt: `Architectural close-up highlighting material craftsmanship and warm shadow play for ${brand.name}, steady slow tilt upward, ultra clean composition, ${framing}`,
      negativePrompt: DEFAULT_NEGATIVE,
      onScreenText: 'Crafted differently',
      cameraNote: 'Slow upward tilt',
    },
    {
      index: 5,
      durationSec: 4,
      visualPrompt: `Final wide editorial lifestyle frame featuring ${brand.name} in warm golden light, calm camera pull-back, clean breathing space, ${framing}`,
      negativePrompt: DEFAULT_NEGATIVE,
      onScreenText: brand.name,
      cameraNote: 'Smooth pull-back',
    },
  ];

  return {
    title: `${brand.name} · ${topic.slice(0, 44)}`,
    hook: `Why ${brand.name} feels unmistakably different.`,
    voiceoverScript: `${brand.name} brings ${summary} together with ${differentiator} in a ${tone} voice.`,
    caption: `${topic} — ${summary}`,
    hashtags: [`#${tagBase}`, '#brandstory', '#creative', '#reels', '#craft'],
    musicMood: 'Warm ambient pulse, subtle cinematic bass',
    aspectRatio,
    scenes: templates.slice(0, safeCount),
    modelUsed: 'fallback-director',
  };
}

export async function generateWanBlueprint(
  req: WanBlueprintRequest
): Promise<WanReelBlueprint> {
  const brand = req.brand;
  const concept = req.concept ?? '';
  const sceneCount = Math.max(1, Math.min(5, Number(req.sceneCount) || 1));
  const aspectRatio: WanAspectRatio = req.aspectRatio || '9:16';

  const fallback = buildFallbackBlueprint(brand, concept, sceneCount, aspectRatio);
  const apiKey = process.env.GROQ_API_KEY?.trim();
  if (!apiKey) {
    return fallback;
  }

  const models = Array.from(
    new Set([
      process.env.GROQ_MODEL?.trim() || 'llama-3.3-70b-versatile',
      'openai/gpt-oss-120b',
      process.env.GROQ_FAST_MODEL?.trim() || 'llama-3.1-8b-instant',
    ])
  );

  const framing = frameDescription(aspectRatio);

  const systemPrompt = `You are a Commercial Director writing prompts specifically tuned for Wan 2.1 T2V-1.3B video generation.
Wan 2.1 performs best with concrete cinematography: subject, lighting, camera movement, textures, and depth in ${framing} — avoid asking for readable text inside video frames.

Return strictly valid JSON:
{
  "title": string,
  "hook": string (opening 3-second hook),
  "voiceoverScript": string (15-35 word spoken script),
  "caption": string (ready-to-post social caption),
  "hashtags": string[] (5 hashtags starting with #),
  "musicMood": string,
  "scenes": [
    {
      "index": number (1-based),
      "durationSec": number (4),
      "visualPrompt": string (25-45 word visual cinematography prompt in ${framing}),
      "negativePrompt": string,
      "onScreenText": string (2-6 word overlay headline),
      "cameraNote": string
    }
  ] (EXACTLY ${sceneCount} item(s))
}`;

  const userPrompt = `BRAND NAME: ${brand.name}
SUMMARY: ${brand.summary || 'N/A'}
TONE: ${brand.tone || 'Clean modern editorial'}
DIFFERENTIATOR: ${brand.differentiator || brand.summary || 'N/A'}
TARGET AUDIENCE: ${brand.audience || 'Core customers'}
PLATFORM: ${brand.platform || 'Instagram Reels'}
CONCEPT / GOAL: ${concept.trim() || `Hero showcase video for ${brand.name}`}`;

  for (const model of models) {
    try {
      const res = await fetch(GROQ_ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          temperature: 0.55,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        }),
      });

      if (!res.ok) continue;
      const payload = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const raw = payload.choices?.[0]?.message?.content;
      if (!raw) continue;

      const parsed = JSON.parse(raw) as Partial<WanReelBlueprint>;
      const scenes: WanReelScene[] =
        Array.isArray(parsed.scenes) && parsed.scenes.length > 0
          ? parsed.scenes.slice(0, sceneCount).map((sc, idx) => ({
              index: idx + 1,
              durationSec: Number(sc.durationSec) || 4,
              visualPrompt:
                sc.visualPrompt ||
                fallback.scenes[idx % fallback.scenes.length].visualPrompt,
              negativePrompt: sc.negativePrompt || DEFAULT_NEGATIVE,
              onScreenText: sc.onScreenText || '',
              cameraNote: sc.cameraNote || 'Smooth cinematic tracking',
            }))
          : fallback.scenes;

      return {
        title: parsed.title || fallback.title,
        hook: parsed.hook || fallback.hook,
        voiceoverScript: parsed.voiceoverScript || fallback.voiceoverScript,
        caption: parsed.caption || fallback.caption,
        hashtags:
          Array.isArray(parsed.hashtags) && parsed.hashtags.length > 0
            ? parsed.hashtags.slice(0, 6)
            : fallback.hashtags,
        musicMood: parsed.musicMood || fallback.musicMood,
        aspectRatio,
        scenes,
        modelUsed: model,
      };
    } catch {
      // Try next fallback model
    }
  }

  return fallback;
}
