'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

type GeneratedSlide = {
  id: string;
  text: string;
  mode: 'TEXT' | 'SPLIT' | 'VISUAL';
  duration: number;
};

const REVIEW_SLIDES_STORAGE_KEY = 'vsl123:review-slides:generated';

function splitIntoSentences(script: string) {
  return script
    .replace(/\r/g, '')
    .split(/(?<=[.!?])\s+|\n+/)
    .map((part) => part.trim())
    .filter(Boolean);
}

function shouldPairSentences(current: string, next: string) {
  const currentWords = current.split(/\s+/).length;
  const nextWords = next.split(/\s+/).length;

  return currentWords < 9 && nextWords < 14 && current.length + next.length < 180;
}

function pickMode(text: string): GeneratedSlide['mode'] {
  const lower = text.toLowerCase();
  const wordCount = text.split(/\s+/).length;

  if (
    /(retina|macula|blood vessel|cell|cells|inflammation|process|pathway|anatomy|vision field|damage|leak|flow|protein|nerve|drusen)/.test(lower)
  ) {
    return 'VISUAL';
  }

  if (wordCount <= 10 || /[?]$/.test(text) || /^(imagine|what if|but|now|why|this is|here's)/i.test(text)) {
    return 'TEXT';
  }

  return 'SPLIT';
}

function estimateDuration(text: string) {
  const words = text.split(/\s+/).filter(Boolean).length;
  return Math.max(3, Math.min(10, Math.ceil(words / 3)));
}

function generateSlides(script: string): GeneratedSlide[] {
  const sentences = splitIntoSentences(script);
  const slides: string[] = [];

  for (let i = 0; i < sentences.length; i += 1) {
    const current = sentences[i];
    const next = sentences[i + 1];

    if (next && shouldPairSentences(current, next)) {
      slides.push(`${current} ${next}`);
      i += 1;
    } else {
      slides.push(current);
    }
  }

  return slides.map((text, index) => ({
    id: `script-slide-${index + 1}`,
    text,
    mode: pickMode(text),
    duration: estimateDuration(text),
  }));
}

export default function ScriptInputPage() {
  const router = useRouter();
  const [script, setScript] = useState('');
  const [error, setError] = useState<string | null>(null);

  const handleGenerate = () => {
    const slides = generateSlides(script);

    if (slides.length === 0) {
      setError('Paste a script first.');
      return;
    }

    localStorage.setItem(
      REVIEW_SLIDES_STORAGE_KEY,
      JSON.stringify({
        createdAt: Date.now(),
        slides,
      })
    );
    router.push('/review-slides?source=script-input');
  };

  return (
    <main className="min-h-screen bg-white text-gray-950">
      <div className="mx-auto flex min-h-screen w-full max-w-5xl flex-col px-6 py-8">
        <div className="mb-5 flex items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">VSL Script Input</h1>
            <p className="mt-1 text-sm text-gray-500">Paste a full script and generate review slides.</p>
          </div>
          <button
            type="button"
            onClick={handleGenerate}
            className="rounded-lg bg-black px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-gray-800"
          >
            Generate Slides
          </button>
        </div>

        <textarea
          value={script}
          onChange={(event) => {
            setScript(event.target.value);
            setError(null);
          }}
          placeholder="Paste your full VSL script here..."
          className="min-h-[65vh] w-full flex-1 resize-none rounded-lg border border-gray-200 p-4 text-base leading-7 outline-none transition-shadow focus:ring-2 focus:ring-black/10"
        />

        <div className="mt-3 flex items-center justify-between text-sm text-gray-500">
          <span>{script.trim() ? `${generateSlides(script).length} estimated slides` : 'No script pasted yet'}</span>
          {error && <span className="text-red-600">{error}</span>}
        </div>
      </div>
    </main>
  );
}
