import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { GUIDE, TRACKS, trackFromHash } from './guideContent'

const PUBLIC = resolve(__dirname, '../../../public/guide')

describe('guide content', () => {
  it.each(TRACKS)('%s steps point at screenshots that exist', (track) => {
    for (const step of GUIDE[track].steps) {
      if (step.image === 'whatsapp') continue
      expect(existsSync(resolve(PUBLIC, step.image)), step.image).toBe(true)
    }
  })

  it.each(TRACKS)('%s steps and questions are unique and described', (track) => {
    const { steps, faq } = GUIDE[track]
    expect(new Set(steps.map((s) => s.title)).size).toBe(steps.length)
    expect(new Set(faq.map((f) => f.q)).size).toBe(faq.length)
    for (const step of steps) expect(step.alt.length).toBeGreaterThan(10)
  })

  it('opens the broker track unless the link asks for the guest one', () => {
    expect(trackFromHash('')).toBe('broker')
    expect(trackFromHash('#broker')).toBe('broker')
    expect(trackFromHash('#guest')).toBe('guest')
    expect(trackFromHash('#nonsense')).toBe('broker')
  })
})
