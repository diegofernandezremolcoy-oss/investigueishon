import { NextResponse } from 'next/server';

const USER_AGENT = 'LingoCorePersonalTrainer/1.0 (Local-First SLA App; contact: local@lingocore.app)';

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const edition = searchParams.get('lang') === 'en' ? 'en' : 'simple';

  try {
    const res = await fetch(
      `https://${edition}.wikipedia.org/api/rest_v1/page/random/summary`,
      {
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'application/json',
        },
        cache: 'no-store',
      }
    );

    if (!res.ok) {
      return NextResponse.json(
        { error: `Wikipedia API devolvió HTTP ${res.status}` },
        { status: 502 }
      );
    }

    const data = (await res.json()) as {
      title?: string;
      extract?: string;
      content_urls?: { desktop?: { page?: string } };
      thumbnail?: { source?: string };
    };

    return NextResponse.json({
      title: data.title ?? 'Wikipedia Article',
      extract: data.extract ?? '',
      url: data.content_urls?.desktop?.page ?? null,
      thumbnail: data.thumbnail?.source ?? null,
      edition,
      license: 'CC BY-SA 4.0 (Wikipedia)',
    });
  } catch {
    return NextResponse.json(
      { error: 'No se pudo conectar con Wikipedia REST API (modo offline activo).' },
      { status: 503 }
    );
  }
}
