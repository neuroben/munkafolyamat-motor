import { describe, expect, it } from 'vitest'
import { collectStagedFiles, getValueAtPath, setValueAtPath } from './workflowFileState'

describe('workflowFileState', () => {
  it('updates nested array fields without changing sibling values', () => {
    const source = { title: 'Keep', rows: [{ files: [], note: 'Keep note' }] }
    const next = setValueAtPath(source, 'rows.0.files', [{ fileId: 'file-1', staged: true }])

    expect(getValueAtPath(next, 'rows.0.files')).toEqual([{ fileId: 'file-1', staged: true }])
    expect(next).toMatchObject({ title: 'Keep', rows: [{ note: 'Keep note' }] })
    expect(source.rows[0].files).toEqual([])
  })

  it('collects staged files with their concrete nested field paths', () => {
    expect(collectStagedFiles({
      rows: [{
        files: [{
          fileId: 'file-1',
          filenameDownload: 'a.pdf',
          assetUrl: '',
          mimeType: 'application/pdf',
          size: 1,
          uploadedAt: '',
          uploadedBy: 'user-1',
          staged: true,
        }],
      }],
    })).toEqual([expect.objectContaining({ fieldPath: 'rows.0.files', file: expect.objectContaining({ fileId: 'file-1' }) })])
  })
})
