import { NextRequest, NextResponse } from 'next/server';
import { generateText } from '@/lib/ai-provider';
import type { BrollClip } from '../broll-library/route';

interface SlideInput {
  id: string;
  text: string;
  emotion?: string;
  sceneTitle?: string;
}

interface BrollMatch {
  slideId: string;
  filename: string | null;
  matchReason: string;
  suggestedGrokPrompt: string;
}

export async function POST(req: NextRequest) {
  try {
    const { slides, clips }: { slides: SlideInput[]; clips: BrollClip[] } = await req.json();

    if (!slides?.length || !clips?.length) {
      return NextResponse.json({ matches: [] });
    }

    // Build compact clip index for the prompt (only fields needed for matching)
    const clipIndex = clips.map(c => ({
      filename: c.filename,
      subject: c.primarySubject,
      description: c.embeddingDescription,
      keywords: c.scriptKeywords.join(', '),
      beats: c.narrativeBeats.join(', '),
      synonyms: c.semanticSynonyms.join(', '),
    }));

    const slideSummaries = slides.map(s => ({
      id: s.id,
      text: s.text,
      emotion: s.emotion || 'neutral',
      scene: s.sceneTitle || '',
    }));

    const system = `You are a video editor matching B-roll clips to VSL script lines.

For each slide, choose the BEST matching clip from the library, or return null if none fit well (e.g. pure headshot/bio slides, legal disclaimers).

Also generate a short Grok video generation prompt for each slide — a precise, cinematic description the user can paste into Grok to generate a custom B-roll clip if the matched one isn't perfect.

Rules:
- Match on emotional tone + subject matter + narrative beat
- Vary clip selection — don't reuse the same clip more than 2-3 times in a row
- For null matches: still generate a suggestedGrokPrompt
- Grok prompt format: "6-second cinematic B-roll, [specific visual], [lighting/mood], no text, no people talking to camera, [style keywords]"

Return ONLY valid JSON in this exact shape:
{
  "matches": [
    {
      "slideId": "...",
      "filename": "exact-filename.mp4 or null",
      "matchReason": "short reason",
      "suggestedGrokPrompt": "6-second cinematic B-roll, ..."
    }
  ]
}`;

    const userMsg = `CLIP LIBRARY (${clipIndex.length} clips):
${JSON.stringify(clipIndex, null, 2)}

SLIDES TO MATCH (${slideSummaries.length} slides):
${JSON.stringify(slideSummaries, null, 2)}

Match each slide to the best clip and generate a Grok prompt for each.`;

    const raw = await generateText({
      model: 'claude-3-5-sonnet-latest',
      system,
      messages: [{ role: 'user', content: userMsg }],
      max_tokens: 8000,
    });

    // Extract JSON from response
    const jsonMatch = raw.match(/\{[\s\S]*"matches"[\s\S]*\}/);
    if (!jsonMatch) {
      throw new Error('No JSON in AI response');
    }

    const parsed = JSON.parse(jsonMatch[0]) as { matches: BrollMatch[] };

    return NextResponse.json({ matches: parsed.matches });
  } catch (error) {
    console.error('match-broll error:', error);
    return NextResponse.json({ error: 'Failed to match B-roll' }, { status: 500 });
  }
}
