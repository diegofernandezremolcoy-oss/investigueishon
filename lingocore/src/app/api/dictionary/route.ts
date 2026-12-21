import { NextResponse } from 'next/server';

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const word = (searchParams.get('word') ?? '').trim().toLowerCase().replace(/[^a-z'-]/g, '');

  if (!word) {
    return NextResponse.json({ error: 'Palabra requerida' }, { status: 400 });
  }

  try {
    const [dictRes, datamuseRes] = await Promise.allSettled([
      fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`, {
        signal: AbortSignal.timeout(5000),
      }),
      fetch(
        `https://api.datamuse.com/words?rel_jjb=${encodeURIComponent(word)}&max=5&md=f`,
        { signal: AbortSignal.timeout(5000) }
      ),
    ]);

    let ipa: string | undefined;
    let audioUrl: string | undefined;
    let partOfSpeech: string | undefined;
    let definitionEn = '';
    let example: string | undefined;

    if (dictRes.status === 'fulfilled' && dictRes.value.ok) {
      const entries = (await dictRes.value.json()) as Array<{
        phonetic?: string;
        phonetics?: Array<{ text?: string; audio?: string }>;
        meanings?: Array<{
          partOfSpeech?: string;
          definitions?: Array<{ definition?: string; example?: string }>;
        }>;
      }>;
      const first = entries[0];
      if (first) {
        ipa = first.phonetic || first.phonetics?.find((p) => p.text)?.text;
        audioUrl = first.phonetics?.find((p) => p.audio)?.audio;
        const firstMeaning = first.meanings?.[0];
        partOfSpeech = firstMeaning?.partOfSpeech;
        definitionEn = firstMeaning?.definitions?.[0]?.definition ?? '';
        example = firstMeaning?.definitions?.[0]?.example;
      }
    }

    let collocations: string[] = [];
    if (datamuseRes.status === 'fulfilled' && datamuseRes.value.ok) {
      const dm = (await datamuseRes.value.json()) as Array<{ word: string }>;
      collocations = dm.slice(0, 5).map((item) => `${item.word} ${word}`);
    }

    if (!definitionEn) {
      return NextResponse.json({
        word,
        ipa: ipa ?? '',
        definitionEn: 'Definición en vivo no encontrada; consulta el contexto o añade tu propia glosa en español.',
        collocations,
        source: 'fallback',
      });
    }

    return NextResponse.json({
      word,
      ipa,
      audioUrl,
      partOfSpeech,
      definitionEn,
      example,
      collocations,
      source: 'Free Dictionary API + Datamuse',
    });
  } catch {
    return NextResponse.json({
      word,
      definitionEn: 'Sin conexión a Free Dictionary API (modo offline).',
      collocations: [],
      source: 'offline',
    });
  }
}
