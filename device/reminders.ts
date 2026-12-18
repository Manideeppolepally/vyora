import { local, scheduled, shift, type Data } from '../core/model'
export function calendar(data: Data) {
  const date = local(),
    time = data.prefs.reminder.replace(':', '') + '00'
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Vyora//Workout reminders//EN',
  ]
  for (let i = 0; i < 7; i++) {
    const day = shift(date, i),
      r = scheduled(data, day)
    if (!r?.ex.length || r.rest) continue
    lines.push(
      'BEGIN:VEVENT',
      'UID:vyora-' + day + '@vyora.local',
      'DTSTAMP:' +
        new Date().toISOString().replace(/[-:]/g, '').split('.')[0] +
        'Z',
      'DTSTART:' + day.replaceAll('-', '') + 'T' + time,
      'DURATION:PT1H',
      'SUMMARY:Vyora workout',
      ...(data.schedule[day] ? [] : ['RRULE:FREQ=WEEKLY']),
      'BEGIN:VALARM',
      'TRIGGER:PT0S',
      'ACTION:DISPLAY',
      'DESCRIPTION:Time to train',
      'END:VALARM',
      'END:VEVENT',
    )
  }
  if (lines.length === 3)
    throw Error('Schedule a workout for the next seven days first.')
  return [...lines, 'END:VCALENDAR', ''].join('\r\n')
}
export async function remind(data: Data, id: string) {
  const date = local(),
    r = scheduled(data, date)
  if (
    !data.notify ||
    !r?.ex.length ||
    r.rest ||
    data.live ||
    !('Notification' in window) ||
    Notification.permission !== 'granted' ||
    new Date().toTimeString().slice(0, 5) !== data.prefs.reminder
  )
    return
  const key = 'vyora.reminded.' + id
  async function once() {
    if (localStorage.getItem(key) === date) return
    const sw = await navigator.serviceWorker.ready
    await sw.showNotification('Time to train', {
      body: 'Open vyora for today’s workout.',
      tag: 'vyora-' + date,
      icon: '/icon-192.png',
    })
    localStorage.setItem(key, date)
  }
  return navigator.locks ? navigator.locks.request(key, once) : once()
}
