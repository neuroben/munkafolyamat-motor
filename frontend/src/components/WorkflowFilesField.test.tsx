// @vitest-environment jsdom
import { screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { renderWithRouter } from '../test/renderWithRouter'
import WorkflowFilesField from './WorkflowFilesField'

it('shows which file is asked for', () => {
  renderWithRouter([{
    path: '/',
    element: <WorkflowFilesField
      name="arajanlat"
      required
      schema={{ title: 'Árajánlat', description: 'Aláírt példány' }}
      formContext={{ instanceId: 'instance-1', onUploadFiles: async () => undefined }}
    />,
  }])

  expect(screen.getByLabelText('Árajánlat*')).toHaveAttribute('type', 'file')
  expect(screen.getByText('Aláírt példány')).toBeInTheDocument()
})
