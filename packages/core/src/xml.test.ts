import { describe, expect, it } from 'vitest'
import { attr, children, descendants, escapeXml, firstChild, parseXml, textOf } from './xml.js'

describe('parseXml', () => {
  it('parses nested elements with attributes', () => {
    const root = parseXml('<root id="1"><child name="a">text</child></root>')
    expect(root.tag).toBe('root')
    expect(attr(root, 'id')).toBe('1')
    const child = firstChild(root, 'child')
    expect(child?.tag).toBe('child')
    expect(attr(child, 'name')).toBe('a')
    expect(textOf(child)).toBe('text')
  })

  it('handles self-closing tags', () => {
    const root = parseXml('<a><b/><c x="y"/></a>')
    expect(children(root, 'b')).toHaveLength(1)
    expect(children(root, 'c')).toHaveLength(1)
    expect(textOf(root)).toBe('')
  })

  it('skips comments, processing instructions and doctype', () => {
    const source = '<?xml version="1.0"?><!-- note --><!DOCTYPE r><r>hi<!-- c2 --><?pi data?></r>'
    const root = parseXml(source)
    expect(root.tag).toBe('r')
    expect(textOf(root)).toBe('hi')
  })

  it('captures CDATA content as text', () => {
    const root = parseXml('<r><![CDATA[ <not> & "parsed" ]]></r>')
    expect(textOf(root)).toBe(' <not> & "parsed" ')
  })

  it('decodes named and numeric entities', () => {
    const root = parseXml('<r a="&quot;q&quot;">&amp;&lt;&gt;&#65;&#x42;</r>')
    expect(textOf(root)).toBe('&<>AB')
    expect(attr(root, 'a')).toBe('"q"')
  })

  it('keeps namespace prefixes literal', () => {
    const root = parseXml(
      '<w:document xmlns:w="urn:x"><w:body><w:p><w:t>Hi</w:t></w:p></w:body></w:document>',
    )
    const body = firstChild(root, 'w:body')
    const p = firstChild(body, 'w:p')
    const t = firstChild(p, 'w:t')
    expect(textOf(t)).toBe('Hi')
  })

  it('preserves whitespace inside text nodes', () => {
    const root = parseXml('<w:t xml:space="preserve">  keep  me </w:t>')
    expect(textOf(root)).toBe('  keep  me ')
  })

  it('collects deep descendants in document order', () => {
    const root = parseXml('<a><t>1</t><b><c><t>2</t></c></b><t>3</t></a>')
    expect(descendants(root, 't').map((node) => textOf(node))).toEqual(['1', '2', '3'])
  })

  it('throws on mismatched closing tags', () => {
    expect(() => parseXml('<a><b></a></b>')).toThrow('mismatched closing tag')
  })

  it('throws on unknown entities', () => {
    expect(() => parseXml('<r>&nope;</r>')).toThrow('unknown entity')
  })
})

describe('escapeXml', () => {
  it('escapes special characters', () => {
    expect(escapeXml(`<a & "b"> 'c'`)).toBe('&lt;a &amp; &quot;b&quot;&gt; &apos;c&apos;')
  })

  it('roundtrips through the parser', () => {
    const original = `5 < 6 & "7" > '8'`
    const root = parseXml(`<r v="${escapeXml(original)}">${escapeXml(original)}</r>`)
    expect(attr(root, 'v')).toBe(original)
    expect(textOf(root)).toBe(original)
  })
})
