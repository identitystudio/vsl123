import { NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import matter from 'gray-matter';

export const dynamic = 'force-dynamic';

export interface BrollClip {
  filename: string;
  publicPath: string;
  metadataPath: string | null;
  hasMetadata: boolean;
  mediaExists: boolean;
  duration: number;
  shotCategory: string;
  primarySubject: string;
  embeddingDescription: string;
  scriptKeywords: string[];
  narrativeBeats: string[];
  semanticSynonyms: string[];
  matchStrengthTerms: string[];
  worksAfter: string[];
  worksBefore: string[];
}

export async function GET() {
  try {
    const brollDir = path.join(process.cwd(), 'public', 'broll');

    if (!fs.existsSync(brollDir)) {
      return NextResponse.json({ clips: [] }, { headers: { 'Cache-Control': 'no-store' } });
    }

    const allFiles = fs.readdirSync(brollDir);
    const mediaFiles = new Set(allFiles.filter(f => f.endsWith('.mp4')));
    const metaFiles = allFiles.filter(f => f.endsWith('.md') || f.endsWith('.yml') || f.endsWith('.yaml'));

    // Track which media files are claimed by metadata
    const claimedMedia = new Set<string>();
    const clips: BrollClip[] = [];

    // ── Process metadata files ─────────────────────────────────────────────
    for (const metaFile of metaFiles) {
      const filePath = path.join(brollDir, metaFile);
      let data: Record<string, unknown>;

      try {
        const raw = fs.readFileSync(filePath, 'utf-8');
        data = matter(raw).data;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.warn(`[broll-library] using loose parser for metadata: "${metaFile}" — ${message}`);
        const raw = fs.readFileSync(filePath, 'utf-8');
        data = parseLooseMetadata(raw);
      }

      if (!data.filename) continue;

      const filename = String(data.filename);
      const mediaExists = mediaFiles.has(filename);

      if (!mediaExists) {
        console.warn(`[broll-library] broken metadata: "${metaFile}" references "${filename}" — file not found`);
        // Still include but flagged; excluded from usable clips below
      }

      claimedMedia.add(filename);

      clips.push({
        filename,
        publicPath: `/broll/${encodeURIComponent(filename)}`,
        metadataPath: `/broll/${encodeURIComponent(metaFile)}`,
        hasMetadata: true,
        mediaExists,
        duration: Number(data.duration) || 6,
        shotCategory: String(data.category ?? 'unknown'),
        primarySubject: String(data.primary_subject ?? ''),
        embeddingDescription: String(data.embedding_description ?? ''),
        scriptKeywords: normalizeStringArray(data.script_keywords),
        narrativeBeats: normalizeStringArray(data.narrative_beats),
        semanticSynonyms: normalizeStringArray(data.semantic_synonyms),
        matchStrengthTerms: normalizeStringArray(data.match_strength_terms),
        worksAfter: normalizeStringArray(data.works_after),
        worksBefore: normalizeStringArray(data.works_before),
      });
    }

    // ── Orphan media (mp4 with no matching metadata) ───────────────────────
    for (const mediaFile of mediaFiles) {
      if (claimedMedia.has(mediaFile)) continue;

      console.warn(`[broll-library] orphan media: "${mediaFile}" has no metadata file`);

      clips.push({
        filename: mediaFile,
        publicPath: `/broll/${encodeURIComponent(mediaFile)}`,
        metadataPath: null,
        hasMetadata: false,
        mediaExists: true,
        duration: 6,
        shotCategory: 'uncategorized',
        primarySubject: mediaFile.replace('.mp4', '').replace(/-/g, ' '),
        embeddingDescription: '',
        scriptKeywords: [],
        narrativeBeats: [],
        semanticSynonyms: [],
        matchStrengthTerms: [],
        worksAfter: [],
        worksBefore: [],
      });
    }

    // ── Stats ──────────────────────────────────────────────────────────────
    const totalMedia = mediaFiles.size;
    const totalMeta = metaFiles.length;
    const matched = clips.filter(c => c.hasMetadata && c.mediaExists).length;
    const orphanMedia = clips.filter(c => !c.hasMetadata).length;
    const brokenMeta = clips.filter(c => c.hasMetadata && !c.mediaExists).length;

    console.log(
      `[broll-library] media=${totalMedia} metadata=${totalMeta} matched=${matched} orphan-media=${orphanMedia} broken-metadata=${brokenMeta}`
    );

    // Only return usable clips (media must exist)
    const usable = clips.filter(c => c.mediaExists);

    return NextResponse.json(
      {
        clips: usable,
        _stats: { totalMedia, totalMeta, matched, orphanMedia, brokenMeta },
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    console.error('[broll-library] error:', error);
    return NextResponse.json(
      { error: 'Failed to load B-roll library' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}

function normalizeStringArray(value: unknown): string[] {
  if (!value) return [];
  if (Array.isArray(value)) return value.map(String);
  if (typeof value === 'string') return [value];
  return [];
}

function parseLooseMetadata(raw: string): Record<string, unknown> {
  const data: Record<string, unknown> = {};
  let currentKey: string | null = null;
  let currentList: string[] | null = null;
  let currentText: string[] = [];

  const flush = () => {
    if (!currentKey) return;

    data[currentKey] = currentList ?? currentText.join(' ').trim();
    currentKey = null;
    currentList = null;
    currentText = [];
  };

  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    const keyMatch = trimmed.match(/^([A-Za-z0-9_]+):(?:\s*(.*))?$/);
    if (keyMatch) {
      flush();
      const [, key, value] = keyMatch;

      if (value) {
        data[key] = value;
      } else {
        currentKey = key;
      }
      continue;
    }

    if (!currentKey) continue;

    if (trimmed.startsWith('- ')) {
      currentList ??= [];
      currentList.push(trimmed.slice(2).trim());
    } else {
      currentText.push(trimmed);
    }
  }

  flush();
  return data;
}
