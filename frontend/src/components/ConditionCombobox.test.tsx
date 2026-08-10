import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { ConditionCombobox } from './ConditionCombobox'

function setup(selected: string[] = []) {
  const onSelect = vi.fn()
  render(<ConditionCombobox selected={selected} onSelect={onSelect} />)
  const input = screen.getByRole('combobox', {
    name: /search for a medical condition/i,
  })
  return { onSelect, input }
}

describe('ConditionCombobox', () => {
  it('shows the required placeholder', () => {
    setup()
    expect(
      screen.getByPlaceholderText('Search for your condition...')
    ).toBeInTheDocument()
  })

  it('lists matching conditions as the user types', () => {
    const { input } = setup()
    fireEvent.change(input, { target: { value: 'lung' } })
    expect(screen.getByRole('listbox')).toBeInTheDocument()
    // The matched span is wrapped in <mark>, so match on the option's name.
    expect(
      screen.getByRole('option', { name: /^lung cancer$/i })
    ).toBeInTheDocument()
  })

  it('selects a match on click and reports it upstream', () => {
    const { input, onSelect } = setup()
    fireEvent.change(input, { target: { value: 'asthma' } })
    fireEvent.click(screen.getByRole('option', { name: /^asthma$/i }))
    expect(onSelect).toHaveBeenCalledWith('Asthma')
  })

  it('supports keyboard navigation (ArrowDown + Enter)', () => {
    const { input, onSelect } = setup()
    fireEvent.change(input, { target: { value: 'psoriasis' } })
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onSelect).toHaveBeenCalledWith('Psoriasis')
  })

  it('lets the user commit a custom, unknown condition', () => {
    const { input, onSelect } = setup()
    fireEvent.change(input, { target: { value: 'my rare condition' } })
    expect(screen.getByText(/custom condition/i)).toBeInTheDocument()
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onSelect).toHaveBeenCalledWith('my rare condition')
  })

  it('excludes already-selected conditions from suggestions', () => {
    const { input } = setup(['Asthma'])
    fireEvent.change(input, { target: { value: 'asthma' } })
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
  })
})
