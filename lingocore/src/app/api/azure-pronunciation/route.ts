import { NextResponse } from 'next/server';

/**
 * Conector BYOK opcional para Azure AI Speech Pronunciation Assessment (Nivel F0 gratis: 5h/mes).
 * Las claves AZURE_SPEECH_KEY y AZURE_SPEECH_REGION solo viven en el servidor (.env.local).
 */
export async function GET() {
  const configured = Boolean(process.env.AZURE_SPEECH_KEY && process.env.AZURE_SPEECH_REGION);
  const geminiConfigured = Boolean(process.env.GEMINI_API_KEY);
  return NextResponse.json({
    azureConfigured: configured,
    geminiConfigured,
    azureFreeTierLimit: 'F0: 5h/mes STT + 0.5M car./mes TTS (sin cargo automático)',
  });
}

export async function POST(request: Request) {
  const key = process.env.AZURE_SPEECH_KEY;
  const region = process.env.AZURE_SPEECH_REGION;

  if (!key || !region) {
    return NextResponse.json(
      {
        configured: false,
        message:
          'Azure AI Speech no está configurado en .env.local. Usa el modo local gratuito o añade AZURE_SPEECH_KEY y AZURE_SPEECH_REGION.',
      },
      { status: 501 }
    );
  }

  try {
    const formData = await request.formData();
    const audio = formData.get('audio');
    const referenceText = String(formData.get('referenceText') ?? '').trim();

    if (!(audio instanceof Blob) || !referenceText) {
      return NextResponse.json({ error: 'Se requiere audio y referenceText.' }, { status: 400 });
    }

    const pronParams = {
      ReferenceText: referenceText,
      GradingSystem: 'HundredMark',
      Granularity: 'Phoneme',
      Dimension: 'Comprehensive',
      EnableMiscue: true,
    };
    const pronHeader = Buffer.from(JSON.stringify(pronParams)).toString('base64');
    const audioBuffer = await audio.arrayBuffer();

    const endpoint = `https://${region}.stt.speech.microsoft.com/speech/recognition/conversation/cognitiveservices/v1?language=en-US&format=detailed`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Ocp-Apim-Subscription-Key': key,
        'Content-Type': 'audio/wav; codecs=audio/pcm; samplerate=16000',
        'Pronunciation-Assessment': pronHeader,
        Accept: 'application/json',
      },
      body: audioBuffer,
    });

    if (!res.ok) {
      return NextResponse.json(
        { error: `Azure Speech respondió HTTP ${res.status}` },
        { status: 502 }
      );
    }

    const data = await res.json();
    return NextResponse.json({ configured: true, result: data });
  } catch {
    return NextResponse.json(
      { error: 'Error al evaluar pronunciación en Azure Speech.' },
      { status: 500 }
    );
  }
}
