import en from './locales/en.js'
import zh from './locales/zh.js'

const catalogs = { en, zh }
const STORAGE_KEY = 'joplin.locale'

function pick(tag) {
  const value = String(tag || '').toLowerCase()
  if (value in catalogs) return value
  const base = value.split('-')[0]
  return base in catalogs ? base : 'en'
}

function storedLocale() {
  try {
    return localStorage.getItem(STORAGE_KEY)
  } catch {
    return null
  }
}

let current = pick(storedLocale() || navigator.language)

export function getLocale() {
  return current
}

export function localeTag() {
  return current === 'zh' ? 'zh-CN' : 'en'
}

export function setLocale(next) {
  if (!(next in catalogs) || next === current) return false
  current = next
  try {
    localStorage.setItem(STORAGE_KEY, next)
  } catch {
    // Storage can be unavailable; the switch still applies for this session.
  }
  translate()
  return true
}

export function t(key, values = {}) {
  const table = catalogs[current] || en
  const text = table[key] ?? en[key] ?? key
  return text.replace(/\{(\w+)\}/g, (all, name) => (name in values ? String(values[name]) : all))
}

function apply(root) {
  for (const element of root.querySelectorAll('[data-i18n]')) {
    element.textContent = t(element.dataset.i18n)
  }
  for (const element of root.querySelectorAll('[data-i18n-placeholder]')) {
    element.placeholder = t(element.dataset.i18nPlaceholder)
  }
  for (const element of root.querySelectorAll('[data-i18n-aria-label]')) {
    element.setAttribute('aria-label', t(element.dataset.i18nAriaLabel))
  }
  for (const element of root.querySelectorAll('[data-i18n-title]')) {
    element.title = t(element.dataset.i18nTitle)
  }
}

export function translate(root = document) {
  document.documentElement.lang = localeTag()
  apply(root)
}

export function plural(oneKey, manyKey, count) {
  return t(count === 1 ? oneKey : manyKey, { count })
}

export function formatDateTime(value) {
  const date = toDate(value)
  if (!date) return ''
  return new Intl.DateTimeFormat(localeTag(), { dateStyle: 'medium', timeStyle: 'short' }).format(date)
}

export function formatListTime(value) {
  const date = toDate(value)
  if (!date) return ''
  const now = new Date()
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  if (sameDay) {
    return new Intl.DateTimeFormat(localeTag(), { hour: '2-digit', minute: '2-digit' }).format(date)
  }
  const sameYear = date.getFullYear() === now.getFullYear()
  return new Intl.DateTimeFormat(
    localeTag(),
    sameYear ? { month: 'short', day: 'numeric' } : { year: 'numeric', month: 'short', day: 'numeric' },
  ).format(date)
}

export function formatBytes(bytes) {
  const value = Number(bytes)
  if (!Number.isFinite(value) || value < 0) return ''
  if (value < 1024) return `${value} B`
  const units = ['KB', 'MB', 'GB']
  let size = value / 1024
  let unit = 0
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024
    unit += 1
  }
  const number = new Intl.NumberFormat(localeTag(), { maximumFractionDigits: 1 }).format(size)
  return `${number} ${units[unit]}`
}

function toDate(value) {
  const ms = Number(value)
  if (!Number.isFinite(ms) || ms <= 0) return null
  return new Date(ms)
}
