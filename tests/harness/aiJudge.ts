import { GoogleGenAI, Type } from '@google/genai';
import { WatercolorModeId } from '../../src/types/studio';

export interface AiCritiqueResult {
  overallScore: number;
  blueCastRisk: 'low' | 'medium' | 'high';
  darkLiftRisk: 'low' | 'medium' | 'high';
  brushworkNaturalness: number;
  summaryKo: string;
  suggestedAdjustmentKo: string;
}

/**
 * CLI-only optional 2nd-stage visual critic using Gemini Vision (gemini-4-hydrogen).
 * Strictly reads process.env.GEMINI_API_KEY and never ships in browser client code.
 */
export async function evaluateCompositeWithGemini(params: {
  compositePngBuffer: Buffer;
  modeId: WatercolorModeId;
  hasGoldenReference: boolean;
}): Promise<AiCritiqueResult | null> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return null;
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const panelDesc = params.hasGoldenReference
    ? '[1: Original Input | 2: AI Golden Reference | 3: Current WebGL2 Engine Output | 4: Error Heatmap]'
    : '[1: Original Input | 2: Pre-Adjusted Baseline | 3: Current WebGL2 Engine Output | 4: Difference Heatmap]';

  const prompt = [
    `You are a watercolor master artist and computer graphics engineer reviewing mode="${params.modeId}".`,
    `The attached image is a 4-panel side-by-side strip: ${panelDesc}.`,
    'Critically evaluate Panel 3 (Current WebGL2 Engine Output) against natural hand-painted watercolor aesthetics:',
    '1. Color warmth/coolness & color cast (check specifically for unnatural cold blue/green/cyan cast).',
    '2. Shadow richness vs muddy grey/foggy black lift.',
    '3. Directional brush stroke flattening, wet-edge pooling, and paper highlight cleanliness.',
    'Respond concisely in Korean for summaryKo and suggestedAdjustmentKo.',
  ].join('\n');

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: [
        {
          inlineData: {
            mimeType: 'image/png',
            data: params.compositePngBuffer.toString('base64'),
          },
        },
        prompt,
      ],
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            overallScore: { type: Type.NUMBER },
            blueCastRisk: { type: Type.STRING, enum: ['low', 'medium', 'high'] },
            darkLiftRisk: { type: Type.STRING, enum: ['low', 'medium', 'high'] },
            brushworkNaturalness: { type: Type.NUMBER },
            summaryKo: { type: Type.STRING },
            suggestedAdjustmentKo: { type: Type.STRING },
          },
          required: [
            'overallScore',
            'blueCastRisk',
            'darkLiftRisk',
            'brushworkNaturalness',
            'summaryKo',
            'suggestedAdjustmentKo',
          ],
        },
      },
    });

    const text = response.text;
    if (!text) return null;
    return JSON.parse(text) as AiCritiqueResult;
  } catch (err) {
    console.warn('[aiJudge] Gemini visual evaluation failed:', err instanceof Error ? err.message : err);
    return null;
  }
}
