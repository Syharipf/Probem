// Date inputs are calendar dates, so use the user's local day for deadlines.
export function overdue(dueDate?: string, now = new Date()) {
  if (!dueDate) return false;
  const today = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0"),
  ].join("-");
  return dueDate < today;
}

export function ageDays(createdAt?: string, now = Date.now()) {
  if (!createdAt) return undefined;
  const created = Date.parse(createdAt);
  return Number.isFinite(created) ? Math.max(0, Math.floor((now - created) / 86_400_000)) : undefined;
}
