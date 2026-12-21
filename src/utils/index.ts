import crypto from 'node:crypto'

export function generateUUID() {
    const uuid = crypto.randomBytes(16);
    uuid[6] = (uuid[6] & 0x0f) | 0x40;  // versão 4
    uuid[8] = (uuid[8] & 0x3f) | 0x80;  // variant RFC 4122
    return uuid.toString('hex').match(/(.{8})(.{4})(.{4})(.{4})(.{12})/).slice(1).join('-');
}

export function stringToDate(value: string | Date | undefined): Date {
  if (value instanceof Date) {
    return value
  }

  if (typeof value === 'string') {
    return new Date(value)
  }

  return new Date()
}

export function getDifferenceBetweenDates(date1, date2, unit = 'days') {
    const diffInMilliseconds = Math.abs(date2.getTime() - date1.getTime());

    if (unit === 'days') {
        const diffInDays = Math.floor(diffInMilliseconds / (1000 * 60 * 60 * 24));
        return diffInDays;
    } else if (unit === 'hours') {
        const diffInHours = Math.floor(diffInMilliseconds / (1000 * 60 * 60));
        return diffInHours;
    } else if (unit === 'minutes') {
        const diffInMinutes = Math.floor(diffInMilliseconds / (1000 * 60));
        return diffInMinutes;
    } else if (unit === 'seconds') {
        const diffInSeconds = Math.floor(diffInMilliseconds / 1000);
        return diffInSeconds;
    } else {
        return null; // Unrecognized unit
    }
}

export interface CalendarMonth {
    year: number
    month: number
}

export function getCalendarMonth(date: Date, timeZone = 'America/Sao_Paulo'): CalendarMonth {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone,
        year: 'numeric',
        month: '2-digit'
    }).formatToParts(date)

    return {
        year: Number(parts.find(part => part.type === 'year').value),
        month: Number(parts.find(part => part.type === 'month').value)
    }
}

export function getCalendarDayNumber(date: Date, timeZone = 'America/Sao_Paulo'): number {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    }).formatToParts(date)

    const year = Number(parts.find(part => part.type === 'year').value)
    const month = Number(parts.find(part => part.type === 'month').value)
    const day = Number(parts.find(part => part.type === 'day').value)

    return Math.floor(Date.UTC(year, month - 1, day) / (24 * 60 * 60 * 1000))
}

export function roundToCents(value: number): number {
    return Math.round((value + Number.EPSILON) * 100) / 100
}
