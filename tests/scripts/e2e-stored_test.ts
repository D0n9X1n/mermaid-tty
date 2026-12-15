import test from 'node:test'
import assert from 'node:assert/strict'
import {
  findReply,
  fenceBody,
  clipboardStubs,
  COPY_PICKER_HEADER,
  copyPickerSelection,
} from '../../scripts/e2e/stored.ts'
import { REPLY } from '../../scripts/e2e/reply.ts'
const line = (text: string) =>
  JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text }] } })
test('A9.stored: the transcript holds the reply byte for byte; /copy gets the exact fence body', () => {
  assert.equal(findReply([line('hi'), line(REPLY)].join('\n'), REPLY), true)
  assert.equal(findReply(line(REPLY.replace('读取', '读')), REPLY), false)
  assert.equal(fenceBody(REPLY), 'flowchart LR\nA[读取配置文件] -->|成功| B{完成?}\nB --> C([结束])')
  assert.deepEqual(Object.keys(clipboardStubs('linux', '/t/c.txt')).sort(), ['wl-copy', 'xclip', 'xsel'])
  assert.deepEqual(
    [Object.keys(clipboardStubs('darwin', '/t/c.txt')), Object.keys(clipboardStubs('win32', 'C:\\t\\c.txt'))],
    [['pbcopy'], ['clip.cmd']],
  )
})

for (const header of ['Select content to copy', 'Copy response']) {
  test(`A9.stored: recognizes ${header} repeatedly without regex state`, () => {
    assert.ok(COPY_PICKER_HEADER instanceof RegExp)
    assert.equal(COPY_PICKER_HEADER.test(header), true)
    assert.equal(COPY_PICKER_HEADER.test(header), true)
    assert.equal(COPY_PICKER_HEADER.test('Copied'), false)
    assert.equal(COPY_PICKER_HEADER.lastIndex, 0)
  })

  test(`A9.stored: reads the selection below ${header}`, () => {
    const screen = `${header}\n  Full response\n❯ flowchart LR   \n  sequenceDiagram`

    assert.equal(copyPickerSelection(screen), 'flowchart LR')
  })

  test(`A9.stored: ignores transcript selections before ${header}`, () => {
    const screen = `❯ Show the diagrams\n❯ /copy\n${header}\n❯ Full response`

    assert.equal(copyPickerSelection(screen), 'Full response')
    assert.equal(copyPickerSelection(`❯ /copy\n${header}`), undefined)
  })

  test(`A9.stored: the last mixed header wins when it is ${header}`, () => {
    const earlier = header === 'Copy response' ? 'Select content to copy' : 'Copy response'
    const screen = `${earlier}\n❯ Full response\n${header}\n❯ flowchart LR`

    assert.equal(copyPickerSelection(screen), 'flowchart LR')
    assert.equal(copyPickerSelection(`${earlier}\n❯ Full response\n${header}`), undefined)
  })

  test(`A9.stored: returns undefined without a selection below ${header}`, () => {
    assert.equal(copyPickerSelection(header), undefined)
    assert.equal(copyPickerSelection(`${header}\n  Full response\n  flowchart LR`), undefined)
  })
}

test('A9.stored: returns undefined without a copy picker header', () => {
  assert.equal(copyPickerSelection(''), undefined)
  assert.equal(copyPickerSelection('❯ /copy\nCopied'), undefined)
})
