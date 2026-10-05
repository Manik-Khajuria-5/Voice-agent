const dateFormat = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" });

export function formatDate(value: Date) {
  return dateFormat.format(value);
}

export function formatDuration(seconds: number | null) {
  if (seconds === null) return "";
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return minutes > 0 ? `${minutes}m ${rest}s` : `${rest}s`;
}

export const channelLabel = {
  web: "Browser",
  phone_in: "Phone call",
  phone_out: "Call me",
} as const;
