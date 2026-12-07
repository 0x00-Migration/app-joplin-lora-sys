import { t } from '../i18n.js'

let openCount = 0

function element(tag, className, text) {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

function focusables(dialog) {
  return [...dialog.querySelectorAll('button, input, select, textarea, a[href]')].filter(
    (node) => !node.disabled && node.getClientRects().length > 0,
  )
}

function closeDialog(layer, dialog, previouslyFocused, resolve, value) {
  document.removeEventListener('keydown', onKeydown)
  layer.remove()
  openCount = Math.max(0, openCount - 1)
  if (!openCount) document.documentElement.classList.remove('dialog-open')
  if (previouslyFocused && typeof previouslyFocused.focus === 'function') {
    previouslyFocused.focus({ preventScroll: true })
  }
  resolve(value)
}

function onKeydown(event) {
  if (!event.key) return
  const dialog = document.querySelector('.dialog[role="dialog"]')
  if (!dialog) return
  if (event.key === 'Escape') {
    event.preventDefault()
    dialog.__cancel?.()
    return
  }
  if (event.key !== 'Tab') return
  const items = focusables(dialog)
  if (!items.length) return
  const first = items[0]
  const last = items[items.length - 1]
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault()
    first.focus()
  }
}

/**
 * Opens a modal form. Resolves with an object of values, or null when the
 * user cancels. Every dialog shares the same focus trap and restoration path.
 */
export function openDialog({
  title,
  body = '',
  fields = [],
  confirmText = t('common.save'),
  cancelText = t('common.cancel'),
  danger = false,
  validate = null,
}) {
  const previouslyFocused = document.activeElement
  const layer = element('div', 'dialog-layer')
  const backdrop = element('div', 'dialog-backdrop')
  backdrop.setAttribute('aria-hidden', 'true')

  const dialog = element('div', 'dialog')
  dialog.setAttribute('role', 'dialog')
  dialog.setAttribute('aria-modal', 'true')
  dialog.setAttribute('aria-labelledby', 'dialog-title')
  dialog.setAttribute('aria-describedby', body ? 'dialog-description' : 'dialog-title')
  dialog.dataset.testid = 'dialog'

  const form = element('form', 'dialog-form')
  form.noValidate = true

  const heading = element('h2', 'dialog-title', title)
  heading.id = 'dialog-title'
  form.append(heading)

  if (body) {
    const description = element('p', 'dialog-body', body)
    description.id = 'dialog-description'
    form.append(description)
  }

  const fieldNodes = []
  if (fields.length) {
    const fieldset = element('div', 'dialog-fields')
    for (const field of fields) {
      const wrapper = element('div', 'field')
      const label = element('label', 'field-label', field.label)
      label.htmlFor = `dialog-field-${field.name}`
      const input = element('input', 'text-input')
      input.id = `dialog-field-${field.name}`
      input.name = field.name
      input.type = field.type || 'text'
      input.value = field.value ?? ''
      input.autocomplete = 'off'
      if (field.placeholder) input.placeholder = field.placeholder
      if (field.maxLength) input.maxLength = field.maxLength
      input.dataset.testid = fieldNodes.length === 0 ? 'dialog-input' : `dialog-input-${field.name}`
      wrapper.append(label, input)
      fieldset.append(wrapper)
      fieldNodes.push({ field, input })
    }
    form.append(fieldset)
  }

  const error = element('p', 'dialog-error')
  error.setAttribute('role', 'alert')
  error.hidden = true
  form.append(error)

  const actions = element('div', 'dialog-actions')
  const cancel = element('button', 'button', cancelText)
  cancel.type = 'button'
  cancel.dataset.testid = 'dialog-cancel'
  const confirm = element('button', `button ${danger ? 'danger-solid' : 'primary'}`, confirmText)
  confirm.type = 'submit'
  confirm.dataset.testid = 'dialog-confirm'
  actions.append(cancel, confirm)
  form.append(actions)

  dialog.append(form)
  layer.append(backdrop, dialog)
  document.body.append(layer)
  openCount += 1
  document.documentElement.classList.add('dialog-open')
  document.addEventListener('keydown', onKeydown)

  return new Promise((resolve) => {
    const finish = (value) => closeDialog(layer, dialog, previouslyFocused, resolve, value)
    dialog.__cancel = () => finish(null)

    cancel.addEventListener('click', () => finish(null))
    backdrop.addEventListener('click', () => finish(null))

    form.addEventListener('submit', (event) => {
      event.preventDefault()
      const values = {}
      for (const { field, input } of fieldNodes) {
        const value = input.value
        if (field.required && !value.trim()) {
          error.textContent = t('dialog.required')
          error.hidden = false
          input.focus()
          return
        }
        if (field.maxLength && value.length > field.maxLength) {
          error.textContent = t('dialog.tooLong', { max: field.maxLength })
          error.hidden = false
          input.focus()
          return
        }
        values[field.name] = value
      }
      const problem = validate ? validate(values) : null
      if (problem) {
        error.textContent = problem
        error.hidden = false
        return
      }
      finish(values)
    })

    const first = fieldNodes[0]?.input || confirm
    first.focus()
    if (first.select && first.value) first.select()
  })
}

export async function promptText(options) {
  const values = await openDialog({
    ...options,
    fields: [
      {
        name: 'value',
        label: options.label,
        value: options.value ?? '',
        placeholder: options.placeholder ?? '',
        maxLength: options.maxLength ?? 512,
        required: true,
      },
    ],
  })
  if (!values) return null
  return values.value.trim()
}

export async function confirmAction({ title, body, confirmText, danger = true }) {
  const values = await openDialog({ title, body, confirmText, danger, fields: [] })
  return Boolean(values)
}
