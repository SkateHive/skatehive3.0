import { parseHiveDate } from "./hiveDate";

export function getPostDate(date: string | Date): string {
    if (date === "just now") {
        return "just now";
    }
    const today = new Date();
    const created = new Date(date);

    const offset = today.getTimezoneOffset();
    const adjustedToday = new Date(today.getTime() + offset * 60000);
    const diffMs = adjustedToday.getTime() - created.getTime();
    const diffDays = Math.floor(diffMs / 86400000);
    const diffHrs = Math.floor(diffMs / 3600000);
    const diffMins = Math.floor(diffMs / 60000);

    if (diffMins < 1) {
        return "just now";
    } else if (diffMins < 60) {
        return `${diffMins}m`;
    } else if (diffHrs < 24) {
        return `${diffHrs}h`;
    } else if (diffDays < 31) {
        return `${diffDays}d`;
    } else {
        return `${created.getDate()}/${created.getMonth() + 1}/${created.getFullYear()}`;
    }
}

/**
 * Hydration-safe post date. Hive timestamps are UTC without a "Z". `now` is
 * null until mount: the server HTML (ISR, minutes old) and the first client
 * render both show the absolute UTC date, and the relative one comes after.
 */
export function formatSnapDate(date: string, now: number | null): string {
    const created = parseHiveDate(date);
    if (Number.isNaN(created.getTime())) return date;
    const absolute = `${created.getUTCDate()}/${created.getUTCMonth() + 1}/${created.getUTCFullYear()}`;
    if (now === null) return absolute;
    const diffMins = Math.floor((now - created.getTime()) / 60000);
    if (diffMins < 1) return "just now";
    if (diffMins < 60) return `${diffMins}m`;
    if (diffMins < 24 * 60) return `${Math.floor(diffMins / 60)}h`;
    if (diffMins < 31 * 24 * 60) return `${Math.floor(diffMins / 1440)}d`;
    return absolute;
}
