import { NextRequest, NextResponse } from 'next/server'
import Anthropic from '@anthropic-ai/sdk'
import { SONNET_MODEL } from '@/lib/claude'
import type { TranscriptSegment, SceneAnalysis } from '@/lib/video/types'
import { createClient } from '@/lib/supabase/server'
import { chargeCredits, hasActionAccess, refundCredits } from '@/lib/monetization'

export async function POST(req: NextRequest) {
  // Auth + Subscription-Gate
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!(await hasActionAccess(supabase, user.id))) {
    return NextResponse.json(
      { error: 'Kein aktives Abo. Bitte Plan abschließen.' },
      { status: 402 }
    )
  }

  // Credit-Charge vor dem teuren Claude-Call
  const feature = 'video_editor_cut'
  const chargeResult = await chargeCredits({
    userId: user.id,
    feature,
    units: 1,
    note: 'Video-Editor Analyse',
  })
  if (!chargeResult.ok) {
    return NextResponse.json(
      {
        error: 'Nicht genug Credits',
        needed: chargeResult.needed,
        available: chargeResult.available,
      },
      { status: 402 }
    )
  }

  try {
    const { segments, videoTitle } = await req.json() as {
      segments: TranscriptSegment[]
      videoTitle?: string
    }

    if (!segments?.length) {
      return NextResponse.json({ error: 'Keine Transkript-Segmente' }, { status: 400 })
    }

    const anthropic = new Anthropic({
      apiKey: process.env.ANTHROPIC_API_KEY,
    })

    const transcriptText = segments
      .map((s) => `[${s.start.toFixed(1)}s - ${s.end.toFixed(1)}s] ${s.text}`)
      .join('\n')

    const response = await anthropic.messages.create({
      model: SONNET_MODEL,
      // Sonnet 5.5 zählt ~30 % mehr Tokens als 4.5 → 5400 statt 4096.
      max_tokens: 5400,
      // Kein Vorab-Denken wie bisher auf 4.5. SDK 0.90 kennt 'between_tools' noch
      // nicht im Typ, die API nimmt es an ('disabled' wäre auf 5.5 ein 400er).
      thinking: { type: 'between_tools' } as unknown as Anthropic.ThinkingConfigParam,
      output_config: { effort: 'high' },
      messages: [
        {
          role: 'user',
          content: `Du bist ein präziser Video-Editor für Social Media. Du bekommst ein Transkript mit Zeitstempeln.

${videoTitle ? `VIDEO: "${videoTitle}"` : ''}

TRANSKRIPT:
${transcriptText}

AUFGABE: Analysiere jedes Segment. Entscheide: BEHALTEN oder SCHNEIDEN.

SCHNEIDEN wenn: Doppelter Take, Stottern, Füllwörter, Neustart, schwacher Anfang, unvollständige Sätze.
BEHALTEN wenn: Klare Aussage, Hook, Call-to-Action, einzigartige Info, letzter/bester Take.

Gib ein highlightScore (1-10) für jedes Segment: 10 = absoluter Hook, 1 = filler.

Antworte als JSON-Array:
[
  {
    "sceneId": "scene_1",
    "startTime": 0.0,
    "endTime": 3.5,
    "description": "Kurzbeschreibung",
    "suggestedCut": false,
    "cutReason": "nur wenn suggestedCut=true",
    "highlightScore": 7
  }
]

NUR das JSON-Array, kein Markdown, kein Text drumherum.`,
        },
      ],
    })

    // Sonnet 5.5 kann thinking-Blöcke vor den Text stellen — Text nach Typ lesen.
    const text = response.content
      .map((block) => (block.type === 'text' ? block.text : ''))
      .join('')

    // Parse JSON from response
    let scenes: SceneAnalysis[] = []
    try {
      const jsonMatch = text.match(/\[[\s\S]*\]/)
      if (jsonMatch) {
        scenes = JSON.parse(jsonMatch[0])
      }
    } catch {
      console.error('JSON parse error:', text.substring(0, 200))
      await refundCredits({
        userId: user.id,
        amount: chargeResult.charged,
        feature,
        note: 'JSON-Parse-Error',
      })
      return NextResponse.json({ error: 'KI-Antwort konnte nicht geparst werden' }, { status: 500 })
    }

    return NextResponse.json({ scenes })
  } catch (error) {
    console.error('Analyse-Fehler:', error)
    await refundCredits({
      userId: user.id,
      amount: chargeResult.charged,
      feature,
      note: error instanceof Error ? error.message : 'Analyse fehlgeschlagen',
    })
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Analyse fehlgeschlagen' },
      { status: 500 }
    )
  }
}
