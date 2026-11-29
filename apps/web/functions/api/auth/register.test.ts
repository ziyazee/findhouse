import { describe, expect, it } from 'vitest'
import { parseRegistration, welcomeMessage } from './register'

const ok = { phone: '+91 98765 43210', name: ' Rubbing ', password: 'long-enough-pass' }

describe('parseRegistration', () => {
  it('normalizes the number and trims the name', () => {
    expect(parseRegistration(ok)).toEqual({ phone: '919876543210', name: 'Rubbing', password: 'long-enough-pass' })
  })

  it.each([
    [{ ...ok, phone: '12345' }, 'invalid_phone'],
    [{ ...ok, password: 'short' }, 'weak_password'],
    [{ ...ok, name: '' }, 'invalid_name'],
    [{ ...ok, name: 'ab' }, 'invalid_name'],
    [{ ...ok, name: '!!!' }, 'invalid_name'],
    [{ ...ok, name: 'x'.repeat(81) }, 'invalid_name'],
    [{ ...ok, name: 'Admin' }, 'name_reserved'],
    [{ ...ok, name: 'WWW' }, 'name_reserved'],
    [null, 'invalid_phone'],
  ])('refuses %j', (body, code) => {
    expect(parseRegistration(body)).toEqual({ code })
  })
})

describe('welcomeMessage', () => {
  it('fills the approved template with the broker name and public page', () => {
    const message = welcomeMessage('919876543210', 'Ravi Homes', 'https://ravi-homes.findhouse.in')
    expect(message.to).toBe('919876543210')
    expect(message.template.name).toBe('findhouse_welcome_message')
    expect(message.template.components[0].parameters).toEqual([
      { type: 'text', parameter_name: 'name', text: 'Ravi Homes' },
      { type: 'text', parameter_name: 'public_url', text: 'https://ravi-homes.findhouse.in' },
    ])
  })
})
